import { auxLuts, displacementLut } from '../core/maps/lut';
import { warnOnce } from '../core/maps/plan';
import type { GlassProfile } from '../core/math/profiles';
import { profileSlope } from '../core/math/profiles';
import { TABLE_SIZE, VERTEX } from './glsl';

/** Device pixels per CSS px the canvas is drawn at: the device's, up to 3 (owner's conclusion 6). */
const MAX_DPR = 3;

/**
 * Contexts let go of while their canvas stayed in the document (see releaseContext), by canvas.
 */
const parked = /* @__PURE__ */ new Map<HTMLCanvasElement, WebGL2RenderingContext>();

/** Gives the context back to the browser now rather than at garbage collection, and the bitmap with it. */
function lose(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext): void {
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  canvas.width = 0;
  canvas.height = 0;
}

/**
 * A WebGL2 context for the canvas, or null where there is none (no WebGL2, a blocklisted driver,
 * a canvas that already has another kind of context, or one that has been lost). A context let
 * go of on this canvas and not yet lost is handed back as it is.
 */
export function createContext(canvas: HTMLCanvasElement): WebGL2RenderingContext | null {
  parked.delete(canvas);
  // Contexts whose canvases have left the document since they were let go are lost before a new
  // one is made: the browser counts them until they are collected, and at its limit it takes
  // the context of the oldest live glass instead.
  for (const [other, gl] of parked) {
    if (other.isConnected) continue;
    parked.delete(other);
    lose(other, gl);
  }
  try {
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
    });
    return gl && !gl.isContextLost() ? gl : null;
  } catch {
    return null;
  }
}

/**
 * Lets go of the context of a canvas nothing draws on any more. Chromium, Firefox and WebKit keep
 * 16 contexts alive and, for the 17th, lose the oldest, which is a glass still on screen; a
 * context left to the garbage collector counts until it is collected (review: a glass mounted
 * and unmounted beside another took the other's context the 15th time). So the context is lost
 * at once when the canvas has left the document, or when it is of no further use (`final`: the
 * source can never be read). A canvas still in the document may get a renderer again (a new
 * source, a glass hidden and shown, React's strict mode running an effect twice), and
 * getContext would hand it the same context, lost for good: it keeps its context, emptied, until
 * the canvas leaves the document (createContext loses it then).
 */
export function releaseContext(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, final: boolean): void {
  if (gl.isContextLost()) return;
  if (final || !canvas.isConnected) {
    parked.delete(canvas);
    lose(canvas, gl);
    return;
  }
  canvas.width = 0;
  canvas.height = 0;
  parked.set(canvas, gl);
}

export type Uniforms<Name extends string> = Record<Name, WebGLUniformLocation | null>;

export interface Program<Name extends string> {
  program: WebGLProgram;
  uniforms: Uniforms<Name>;
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return shader;
}

/** Links the full-canvas vertex shader with a fragment shader; null, with a warning in development, when it fails. */
export function createProgram<Name extends string>(
  gl: WebGL2RenderingContext,
  fragment: string,
  names: readonly Name[],
): Program<Name> | null {
  const program = gl.createProgram();
  const vertexShader = compile(gl, gl.VERTEX_SHADER, VERTEX);
  const fragmentShader = compile(gl, gl.FRAGMENT_SHADER, fragment);
  if (!program || !vertexShader || !fragmentShader) return null;
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  const linked = gl.getProgramParameter(program, gl.LINK_STATUS) === true;
  if (!linked && !gl.isContextLost()) {
    warnOnce(
      `ultra-real-liquid-glass: the WebGL renderer could not build its shader, the glass stays on ` +
        `another renderer: ${gl.getShaderInfoLog(fragmentShader) || gl.getProgramInfoLog(program)}`,
    );
  }
  gl.deleteShader(vertexShader);
  gl.deleteShader(fragmentShader);
  if (!linked) {
    gl.deleteProgram(program);
    return null;
  }
  const uniforms = {} as Uniforms<Name>;
  for (const name of names) uniforms[name] = gl.getUniformLocation(program, name);
  return { program, uniforms };
}

/** What the shader reads across the bezel of one glass, from the outline (0) to the flat middle (1). */
export interface RimOptics {
  profile: GlassProfile;
  ior: number;
  thickness: number;
  bezel: number;
}

/**
 * Two tables of 256 entries, sampled as the core samples its own: the slope of the profile, and
 * the weight with which the colour channels may part (auxLuts of the core: not in the squeezed
 * band at the outline, and not at the fold of the image, where a 1 % spread of the shift turns
 * into a wide band of single colours because the backdrop there is magnified without bound).
 */
export function rimTables({ profile, ior, thickness, bezel }: RimOptics): [slope: Float32Array, fringe: Float32Array] {
  const slope = new Float32Array(TABLE_SIZE);
  for (let i = 0; i < TABLE_SIZE; i++) slope[i] = profileSlope(profile, i / (TABLE_SIZE - 1));
  return [slope, auxLuts(displacementLut(profile, ior, thickness), bezel).dispersion];
}

export const rimKey = ({ profile, ior, thickness, bezel }: RimOptics): string => `${profile}:${ior}:${thickness}:${bezel}`;

/**
 * Writes the tables of each glass into a 32-bit float texture read with texelFetch: slopes in
 * rows 0..height − 1, fringe weights in rows height..2·height − 1.
 */
export function uploadTables(
  gl: WebGL2RenderingContext,
  texture: WebGLTexture,
  rims: readonly RimOptics[],
  height: number,
): void {
  const data = new Float32Array(TABLE_SIZE * 2 * height);
  rims.forEach((rim, row) => {
    const [slope, fringe] = rimTables(rim);
    data.set(slope, row * TABLE_SIZE);
    data.set(fringe, (height + row) * TABLE_SIZE);
  });
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, TABLE_SIZE, 2 * height, 0, gl.RED, gl.FLOAT, data);
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const sameBox = (a: Box | undefined, b: Box): boolean =>
  a !== undefined && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/** The device pixel a layout position is shown at in Chromium and Firefox: the nearest, half up. */
const devicePixel = (value: number, ratio: number) => Math.floor(value * ratio + 0.5);

/**
 * The bitmap of a renderer's canvas, sized for the GPU and drawn for where the browser shows it.
 *
 * Chromium and Firefox show a canvas on whole device pixels: each corner goes to the nearest
 * device pixel, half up, and the bitmap is stretched over the pixels between them (probe in the
 * CI container, WebGL and 2D alike: at a ratio of 2.625 a corner at 157.5 device px is shown at
 * 158, one at 157.375 at 157). The renderer drew for the corner where layout put it: at 2.625, a
 * common Android phone, the glass at 60 CSS px stands at 157.5 device px, and its flat middle came
 * out half a pixel off and soft, every texel read halfway between two (review: up to 111 levels
 * against the page; owner's conclusion 1 wants it sharp and true). So it draws for the rounded
 * rectangle (`place`), and once the glass rests the bitmap takes that rectangle's size in device
 * pixels (`fit`), so that it is shown one to one also where the box has a fraction of a device
 * pixel in it (52 CSS px are 136.5 at 2.625). WebKit in the container rounds a canvas to whole
 * CSS px instead; there, where layout puts the glass between CSS px, its middle stays up to a
 * device pixel off, as it was before.
 *
 * The bitmap is also kept within what the GPU draws: a larger canvas silently gets a smaller
 * drawing buffer stretched over it (review: 9000 columns, 8192 drawn), so the density is lowered
 * instead, and such a bitmap, like one at a ratio above 3, is stretched over the box.
 */
export class GridCanvas {
  /** Device pixels per CSS px of the bitmap. */
  density = 1;
  private layout: [number, number] = [0, 0];
  private ratio = 0;
  private largest = 0;
  /** The size of the bitmap as shown, in device pixels, where it can take it (see `place`). */
  private shown: [number, number] | undefined;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    readonly canvas: HTMLCanvasElement,
  ) {}

  /** Sizes the bitmap for a box of `width` × `height` CSS px (its layout size) at the device's ratio. */
  size(width: number, height: number, dpr: number): void {
    if (width === this.layout[0] && height === this.layout[1] && dpr === this.ratio) return;
    const gl = this.gl;
    if (!this.largest) {
      const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
      this.largest = Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number, viewport[0], viewport[1]);
    }
    this.density = Math.min(Math.max(dpr, 1), MAX_DPR, this.largest / Math.max(width, 1), this.largest / Math.max(height, 1));
    this.layout = [width, height];
    this.ratio = dpr;
    this.resize(Math.round(width * this.density), Math.round(height * this.density));
  }

  /**
   * Where the box of the canvas is on screen (with the transforms of its ancestors, such as a
   * spring's) and where its bitmap is shown, viewport px.
   */
  place(): { box: Box; bitmap: Box } {
    const { x, y, width, height } = this.canvas.getBoundingClientRect();
    const box = { x, y, width, height };
    this.shown = undefined;
    // Stretched over the box by the browser: not on the device's grid.
    const ratio = this.density;
    if (ratio !== this.ratio) return { box, bitmap: box };
    const left = devicePixel(x, ratio);
    const top = devicePixel(y, ratio);
    const columns = devicePixel(x + width, ratio) - left;
    const rows = devicePixel(y + height, ratio) - top;
    // A spring that scales the glass changes the size on every frame; the bitmap keeps its own.
    if (Math.abs(width - this.layout[0]) < 1e-3 && Math.abs(height - this.layout[1]) < 1e-3) this.shown = [columns, rows];
    return { box, bitmap: { x: left / ratio, y: top / ratio, width: columns / ratio, height: rows / ratio } };
  }

  /** Gives the bitmap the size it is shown at, for a glass at rest; true when it changed. */
  fit(): boolean {
    const shown = this.shown;
    if (!shown || (shown[0] === this.canvas.width && shown[1] === this.canvas.height)) return false;
    return this.resize(shown[0], shown[1]);
  }

  private resize(columns: number, rows: number): boolean {
    const canvas = this.canvas;
    const width = Math.min(Math.max(columns, 1), this.largest);
    const height = Math.min(Math.max(rows, 1), this.largest);
    if (canvas.width === width && canvas.height === height) return false;
    canvas.width = width;
    canvas.height = height;
    return true;
  }
}

/** Clears what the canvas shows, so a disposed renderer leaves no stale picture behind. */
export function clearCanvas(gl: WebGL2RenderingContext): void {
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
}
