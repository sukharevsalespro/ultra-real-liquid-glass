import type { Box, Program } from './gl';
import { createProgram } from './gl';
import { BLUR_FRAGMENT } from './glsl';

const UNIFORMS = ['u_size', 'u_input', 'u_region', 'u_step', 'u_lod', 'u_sigma', 'u_taps'] as const;

/** Most taps a pass takes either side of the centre; the deviation is kept at 4–8 taps, 3σ needs 24. */
const MAX_TAPS = 48;

/**
 * Frost: the backdrop under the glass blurred by a Gaussian, in two separable passes into small
 * framebuffers, which the lens shader then reads (backdrop() in glsl.ts).
 *
 * The passes read the source from the mip level whose texels are about a quarter of the
 * deviation, one tap per texel. Taps far apart on a coarser level, as a single shader pass would
 * have to take them, read a pyramid built by 2 × 2 box filters, which folds fine periodic detail
 * into bands: frosted glass over 4 px stripes showed vertical bands with a deviation of 4.7 levels
 * at DPR 3 (16 taps of a spiral over two deviations); this way it is flat
 * (e2e/tests/webgl-refraction.spec.ts).
 *
 * After `render` the frosted texture is bound to unit 2 and the default framebuffer to the canvas;
 * the caller restores its program.
 */
export class Frost {
  private readonly gl: WebGL2RenderingContext;
  private readonly blur: Program<(typeof UNIFORMS)[number]> | null;
  private readonly textures: (WebGLTexture | null)[];
  private readonly buffers: (WebGLFramebuffer | null)[];
  private size: [number, number] = [0, 0];

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.blur = createProgram(gl, BLUR_FRAGMENT, UNIFORMS);
    this.textures = [gl.createTexture(), gl.createTexture(), gl.createTexture()];
    this.buffers = [gl.createFramebuffer(), gl.createFramebuffer()];
    // Unit 2 always holds a texture, a pixel of nothing while there is no frost.
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.textures[2]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  }

  get ready(): boolean {
    return this.blur !== null;
  }

  /**
   * Blurs the source by `sigma` viewport px over `area` (viewport px) and returns the rectangle of
   * the source's uv the frosted texture covers.
   */
  render(source: WebGLTexture | null, texels: [number, number], picture: Box, area: Box, sigma: number): Box {
    const gl = this.gl;
    const blur = this.blur;
    const region = {
      x: (area.x - picture.x) / picture.width,
      y: (area.y - picture.y) / picture.height,
      width: area.width / picture.width,
      height: area.height / picture.height,
    };
    if (!blur || !(region.width > 0 && region.height > 0)) return region;
    // The deviation in source texels, the mip level a quarter of it, and the deviation there.
    const deviation = Math.max((sigma * texels[0]) / picture.width, (sigma * texels[1]) / picture.height);
    const level = Math.max(0, Math.floor(Math.log2(deviation / 4)));
    const step = 2 ** level;
    const spread = deviation / step;
    const taps = Math.min(MAX_TAPS, Math.ceil(3 * spread));
    const width = Math.max(1, Math.ceil((region.width * texels[0]) / step));
    const height = Math.max(1, Math.ceil((region.height * texels[1]) / step));
    if (width !== this.size[0] || height !== this.size[1]) {
      this.size = [width, height];
      for (let i = 0; i < 2; i++) {
        gl.activeTexture(i ? gl.TEXTURE2 : gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, this.textures[i]);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.buffers[i]);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.textures[i], 0);
      }
    }
    const u = blur.uniforms;
    gl.useProgram(blur.program);
    gl.viewport(0, 0, width, height);
    gl.uniform2f(u.u_size, width, height);
    gl.uniform1f(u.u_sigma, spread);
    gl.uniform1i(u.u_taps, taps);

    // Across, from the source's mip level into the first buffer.
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, source);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.buffers[0]);
    gl.uniform1i(u.u_input, 3);
    gl.uniform4f(u.u_region, region.x, region.y, region.width, region.height);
    gl.uniform2f(u.u_step, step / texels[0], 0);
    gl.uniform1f(u.u_lod, level);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Down, from the first buffer into the second, which the lens reads on unit 2.
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.textures[0]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.buffers[1]);
    gl.uniform1i(u.u_input, 3);
    gl.uniform4f(u.u_region, 0, 0, 1, 1);
    gl.uniform2f(u.u_step, 0, 1 / height);
    gl.uniform1f(u.u_lod, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.textures[1]);
    return region;
  }

  dispose(): void {
    const gl = this.gl;
    if (this.blur) gl.deleteProgram(this.blur.program);
    for (const texture of this.textures) gl.deleteTexture(texture);
    for (const buffer of this.buffers) gl.deleteFramebuffer(buffer);
  }
}
