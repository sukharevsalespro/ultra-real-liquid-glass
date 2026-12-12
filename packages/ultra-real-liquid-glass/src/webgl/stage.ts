import type { GlassSourceElement } from '../core/webgl-seam';
import type { Box } from './gl';
import { GridCanvas, clearCanvas, createContext, releaseContext, sameBox } from './gl';
import { Sentry, watchVisibility } from './schedule';
import { SourceTexture, crossOrigin, isPlaying, watchPicture } from './source';

/**
 * A canvas source is read again before a draw that follows this long a pause in drawing. A canvas
 * announces no change of its pixels, and reading a large one on every frame of a move would cost
 * more than the draw (in the CI container, 2 ms a glass); so it is read once per burst of
 * movement, at its start.
 */
const CANVAS_REREAD_MS = 500;

export interface StageClient {
  /** Reads where things are; true when that differs from what was last drawn. */
  measure(): boolean;
  draw(picture: Box): void;
  /** Called after every look, with whether it drew. */
  settle?(drew: boolean): void;
}

/**
 * What a lens and a group share: a WebGL2 context on their canvas, its bitmap on the device's
 * pixel grid, the backdrop as a texture, and the watch that redraws when anything moves and idles
 * otherwise. A lost context or a source the browser refuses to read releases everything and
 * reports `lost`.
 */
export class Stage {
  readonly gl: WebGL2RenderingContext;
  readonly grid: GridCanvas;
  readonly backdrop: SourceTexture;
  readonly vertexArray: WebGLVertexArrayObject | null;
  readonly sentry: Sentry;
  /** Draw on the next look whatever the rectangles say. */
  stale = true;
  /** Draw on the next look, from the backdrop as uploaded (see redraw). */
  private repaint = false;
  private fresh = true;
  private visible = true;
  private released = false;
  /** When the texture was last read or drawn from: during a burst of movement, the picture counts as current. */
  private currentAt = -Infinity;
  private lastPicture: Box | undefined;
  private client: StageClient | undefined;
  private readonly lost: (() => void) | undefined;
  private readonly canvas: HTMLCanvasElement;
  private readonly cleanups: (() => void)[] = [];
  private readonly mutations: MutationObserver;
  private readonly sizes: ResizeObserver;

  private constructor(gl: WebGL2RenderingContext, canvas: HTMLCanvasElement, source: GlassSourceElement, lost: (() => void) | undefined) {
    this.gl = gl;
    this.canvas = canvas;
    this.grid = new GridCanvas(gl, canvas);
    this.lost = lost;
    this.backdrop = new SourceTexture(gl, source);
    // The one vertex array of the context, bound for good: the triangle needs no attributes.
    this.vertexArray = gl.createVertexArray();
    gl.bindVertexArray(this.vertexArray);
    this.sentry = new Sentry(() => this.refresh());
    const wake = () => this.sentry.wake();
    this.mutations = new MutationObserver(wake);
    this.sizes = new ResizeObserver(() => {
      this.backdrop.restyle();
      this.stale = true;
      wake();
    });
    canvas.addEventListener('webglcontextlost', this.onLost);
  }

  /**
   * A stage on the canvas, or null when there is no WebGL2 here or the source is from another
   * origin without CORS (WebGL may not read it).
   */
  static create(canvas: HTMLCanvasElement, source: GlassSourceElement, lost?: () => void): Stage | null {
    if (crossOrigin(source, document.baseURI)) return null;
    const gl = createContext(canvas);
    return gl ? new Stage(gl, canvas, source, lost) : null;
  }

  /**
   * Starts watching. False when the source is already known to be unreadable: the stage is then
   * released, `lost` is reported (so that the core gives up WebGL for this source and takes the
   * canvas away) and the caller returns null.
   */
  start(client: StageClient, watched: readonly Element[]): boolean {
    this.client = client;
    if (this.backdrop.upload() === 'tainted') {
      this.fail();
      return false;
    }
    this.fresh = false;
    this.currentAt = performance.now();
    const source = this.backdrop.element;
    this.cleanups.push(
      watchPicture(source, () => {
        this.fresh = true;
        this.sentry.wake();
      }),
      watchVisibility(this.canvas, (visible) => {
        this.visible = visible;
        if (!visible) return;
        // The picture may have changed while nothing was read or drawn.
        this.fresh = true;
        this.stale = true;
        this.sentry.wake();
      }),
    );
    this.watch(watched);
    this.sentry.start();
    return true;
  }

  /** Elements whose style, class or size can move or reshape what is drawn. */
  watch(elements: readonly Element[]): void {
    this.mutations.disconnect();
    this.sizes.disconnect();
    this.sizes.observe(this.backdrop.element);
    for (const element of elements) {
      this.mutations.observe(element, { attributes: true, attributeFilter: ['style', 'class'] });
      this.sizes.observe(element);
    }
  }

  /** Something the client draws changed: draw it on the next look, reading a canvas source again. */
  invalidate(): void {
    this.stale = true;
    this.fresh = this.fresh || this.backdrop.element instanceof HTMLCanvasElement;
    this.sentry.wake();
  }

  /**
   * Draw again on the next look from the backdrop as uploaded: what changed is the light, not
   * where the glass is, so a canvas source is not read again for it.
   */
  redraw(): void {
    this.repaint = true;
    this.sentry.wake();
  }

  private refresh(): boolean {
    const client = this.client;
    if (this.released || !this.visible || !client) return false;
    const now = performance.now();
    const moved = client.measure();
    let changed = this.stale || moved;
    const source = this.backdrop.element;
    const reread = changed && source instanceof HTMLCanvasElement && now - this.currentAt > CANVAS_REREAD_MS;
    changed ||= this.repaint;
    if (this.fresh || reread) {
      const result = this.backdrop.upload();
      if (result === 'tainted') {
        this.fail();
        return false;
      }
      this.fresh = false;
      this.currentAt = now;
      changed ||= result === 'done';
    }
    if (this.backdrop.width === 0) return false;
    const box = this.backdrop.picture();
    if (!sameBox(this.lastPicture, box)) {
      this.lastPicture = box;
      changed = true;
    }
    // At rest, the bitmap takes the size it is shown at (GridCanvas): one draw more.
    if (!changed) changed = this.grid.fit();
    if (changed) {
      client.draw(box);
      this.stale = false;
      this.repaint = false;
      this.currentAt = now;
    }
    client.settle?.(changed);
    // A video without frame callbacks is read on every frame while it plays.
    if (isPlaying(source) && !('requestVideoFrameCallback' in source)) {
      this.fresh = true;
      return true;
    }
    return changed;
  }

  private readonly onLost = () => {
    this.fail();
  };

  /** The context is gone or the source cannot be read: let go of everything and say so. */
  private fail(): void {
    if (this.released) return;
    this.release(true);
    this.lost?.();
  }

  /**
   * Stops watching, frees the GPU objects and lets go of the context (releaseContext); on a lost
   * context GL calls would only log warnings. `final`: the context is of no further use.
   */
  release(final = false): void {
    if (this.released) return;
    this.released = true;
    this.sentry.stop();
    this.mutations.disconnect();
    this.sizes.disconnect();
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    if (this.gl.isContextLost()) return;
    this.backdrop.dispose();
    this.gl.deleteVertexArray(this.vertexArray);
    clearCanvas(this.gl);
    releaseContext(this.canvas, this.gl, final);
  }

  get isReleased(): boolean {
    return this.released;
  }
}
