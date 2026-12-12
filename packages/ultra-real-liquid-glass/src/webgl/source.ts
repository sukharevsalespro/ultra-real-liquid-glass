import type { GlassSourceElement } from '../core/webgl-seam';
import type { Box } from './gl';

/** Size of what the element shows, in its own pixels; 0 × 0 while it has nothing to show. */
export function intrinsicSize(element: GlassSourceElement): [width: number, height: number] {
  if (element instanceof HTMLImageElement) {
    return element.complete ? [element.naturalWidth, element.naturalHeight] : [0, 0];
  }
  if (element instanceof HTMLVideoElement) {
    // HAVE_CURRENT_DATA: a frame is there to upload.
    return element.readyState >= 2 ? [element.videoWidth, element.videoHeight] : [0, 0];
  }
  return [element.width, element.height];
}

/**
 * Whether reading the element would taint WebGL: a picture from another origin that was not
 * requested with CORS. Known from the address before it loads; a redirect to another origin is
 * caught when the upload throws.
 */
export function crossOrigin(element: GlassSourceElement, base: string): boolean {
  if (element instanceof HTMLCanvasElement || element.crossOrigin !== null) return false;
  const address = element.currentSrc || element.getAttribute('src');
  if (!address) return false;
  const url = new URL(address, base);
  if (url.protocol === 'data:' || url.protocol === 'blob:') return false;
  return url.origin !== new URL(base).origin;
}

/** Offset along one axis from a computed `object-position` component, as CSS resolves it. */
function positionOffset(component: string | undefined, free: number): number {
  if (component?.endsWith('%')) return (parseFloat(component) / 100) * free;
  if (component?.endsWith('px')) return parseFloat(component);
  return free / 2;
}

/**
 * Where the picture of a replaced element lies inside its content box, by `object-fit` and
 * `object-position`. `natural` is the intrinsic size in CSS px: image pixels, video pixels and
 * canvas pixels all count as one CSS px each for object-fit.
 */
export function pictureBox(
  content: Box,
  natural: [width: number, height: number],
  fit: string,
  position: string,
): Box {
  const [width, height] = natural;
  if (fit === 'fill' || !(width > 0 && height > 0)) return content;
  const contain = Math.min(content.width / width, content.height / height);
  const scale =
    fit === 'contain'
      ? contain
      : fit === 'cover'
        ? Math.max(content.width / width, content.height / height)
        : fit === 'scale-down'
          ? Math.min(1, contain)
          : 1;
  const [x, y] = position.split(/\s+/);
  const shownWidth = width * scale;
  const shownHeight = height * scale;
  return {
    x: content.x + positionOffset(x, content.width - shownWidth),
    y: content.y + positionOffset(y, content.height - shownHeight),
    width: shownWidth,
    height: shownHeight,
  };
}

interface Placement {
  rect: DOMRect;
  width: number;
  height: number;
}

const placements = /* @__PURE__ */ new Map<Element, Placement>();

/**
 * The rectangle and layout size of a source, read once per task: the lenses over one backdrop
 * draw one after another in the same frame, and each would read the same element again.
 */
function placement(element: HTMLElement): Placement {
  let found = placements.get(element);
  if (!found) {
    if (placements.size === 0) setTimeout(() => placements.clear(), 0);
    found = { rect: element.getBoundingClientRect(), width: element.offsetWidth, height: element.offsetHeight };
    placements.set(element, found);
  }
  return found;
}

interface Layout {
  /** Border and padding of the element in CSS px: top, right, bottom, left. */
  inset: [number, number, number, number];
  fit: string;
  position: string;
}

/**
 * The backdrop as a texture: uploads what the element shows and tells where its picture is on
 * screen. Uploads replace the pixels of one immutable texture; it is made again only when the
 * picture changes size.
 *
 * A picture larger than the GPU's largest texture (a camera's photograph against the 4096 px of
 * many phones) is drawn smaller into a canvas first and uploaded from there: refused, it left
 * the glass saying `webgl` with nothing drawn (review).
 */
export class SourceTexture {
  texture: WebGLTexture | null;
  /** Size of the picture the element shows, in its own pixels; 0 × 0 until it is uploaded. */
  width = 0;
  height = 0;
  /** Size of the texture: the picture's, or less where the GPU takes no texture that large. */
  texels: [number, number] = [0, 0];
  private largest = 0;
  private reduced: CanvasRenderingContext2D | null | undefined;
  private layout: Layout | undefined;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    readonly element: GlassSourceElement,
  ) {
    this.texture = gl.createTexture();
  }

  /** Border, padding and object-fit are read again on the next {@link picture}. */
  restyle(): void {
    this.layout = undefined;
  }

  /** Viewport rectangle of the picture, as the element shows it now. */
  picture(): Box {
    const element = this.element;
    if (!this.layout) {
      const style = getComputedStyle(element);
      const px = (value: string) => parseFloat(value) || 0;
      this.layout = {
        inset: [
          px(style.borderTopWidth) + px(style.paddingTop),
          px(style.borderRightWidth) + px(style.paddingRight),
          px(style.borderBottomWidth) + px(style.paddingBottom),
          px(style.borderLeftWidth) + px(style.paddingLeft),
        ],
        fit: style.objectFit,
        position: style.objectPosition,
      };
    }
    const { rect, width, height } = placement(element);
    // A transform on the element scales its border box on screen, and everything inside it.
    const scaleX = width > 0 ? rect.width / width : 1;
    const scaleY = height > 0 ? rect.height / height : 1;
    const [top, right, bottom, left] = this.layout.inset;
    const content = {
      x: rect.x + left * scaleX,
      y: rect.y + top * scaleY,
      width: rect.width - (left + right) * scaleX,
      height: rect.height - (top + bottom) * scaleY,
    };
    return pictureBox(content, intrinsicSize(element), this.layout.fit, this.layout.position);
  }

  /**
   * Uploads the current picture of the element. `empty` while it has none yet, `tainted` when the
   * browser refuses to hand its pixels to WebGL (another origin without CORS).
   */
  upload(): 'done' | 'empty' | 'tainted' {
    const gl = this.gl;
    const [width, height] = intrinsicSize(this.element);
    if (!(width > 0 && height > 0) || !this.texture) return 'empty';
    this.largest ||= gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    const scale = Math.min(1, this.largest / width, this.largest / height);
    const columns = Math.max(1, Math.floor(width * scale));
    const rows = Math.max(1, Math.floor(height * scale));
    let pixels: TexImageSource = this.element;
    if (scale < 1) {
      if (this.reduced === undefined) {
        this.reduced = document.createElement('canvas').getContext('2d');
      }
      const reduced = this.reduced;
      if (!reduced) return 'empty';
      if (reduced.canvas.width !== columns || reduced.canvas.height !== rows) {
        reduced.canvas.width = columns;
        reduced.canvas.height = rows;
      }
      reduced.clearRect(0, 0, columns, rows);
      reduced.drawImage(this.element, 0, 0, columns, rows);
      pixels = reduced.canvas;
    }
    if (columns !== this.texels[0] || rows !== this.texels[1]) {
      if (this.texels[0] > 0) {
        // An immutable texture cannot change its size: the picture did, so a new one replaces it.
        gl.deleteTexture(this.texture);
        this.texture = gl.createTexture();
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(columns, rows))) + 1, gl.RGBA8, columns, rows);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const anisotropic = gl.getExtension('EXT_texture_filter_anisotropic');
      if (anisotropic) {
        // The rim squeezes the backdrop along the normal only: an anisotropic footprint keeps it
        // sharp along the outline where a mip level alone would blur both ways.
        const most = gl.getParameter(anisotropic.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number;
        gl.texParameterf(gl.TEXTURE_2D, anisotropic.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, most));
      }
      this.texels = [columns, rows];
    }
    this.width = width;
    this.height = height;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    try {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'SecurityError') return 'tainted';
      throw error;
    }
    gl.generateMipmap(gl.TEXTURE_2D);
    return 'done';
  }

  dispose(): void {
    this.gl.deleteTexture(this.texture);
    if (this.reduced) {
      this.reduced.canvas.width = 0;
      this.reduced.canvas.height = 0;
    }
  }
}

/**
 * Calls `changed` whenever the element may show a new picture: each presented frame of a video
 * (requestVideoFrameCallback, or `timeupdate` and `seeked` where it is missing), the load of an
 * image, the first data of a video. Returns the function that stops it.
 */
export function watchPicture(element: GlassSourceElement, changed: () => void): () => void {
  const events = element instanceof HTMLVideoElement ? ['loadeddata', 'seeked', 'play', 'resize'] : ['load'];
  for (const type of events) element.addEventListener(type, changed);
  let frame = 0;
  if (element instanceof HTMLVideoElement && 'requestVideoFrameCallback' in element) {
    const next = () => {
      changed();
      frame = element.requestVideoFrameCallback(next);
    };
    frame = element.requestVideoFrameCallback(next);
  } else if (element instanceof HTMLVideoElement) {
    element.addEventListener('timeupdate', changed);
  }
  return () => {
    for (const type of events) element.removeEventListener(type, changed);
    if (element instanceof HTMLVideoElement) {
      if (frame && 'cancelVideoFrameCallback' in element) element.cancelVideoFrameCallback(frame);
      element.removeEventListener('timeupdate', changed);
    }
  };
}

/** Whether a video is playing, so that frames keep coming without an event for each. */
export const isPlaying = (element: GlassSourceElement): boolean =>
  element instanceof HTMLVideoElement && !element.paused && !element.ended && element.readyState >= 2;
