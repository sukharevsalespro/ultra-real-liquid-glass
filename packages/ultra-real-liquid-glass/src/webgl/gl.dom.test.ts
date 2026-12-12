import { afterEach, describe, expect, it, vi } from 'vitest';
import { GridCanvas, createContext, releaseContext } from './gl';

/** What GridCanvas and the context helpers read of a WebGL2 context; the drawing buffer is capped at `largest`. */
function fakeContext(canvas: HTMLCanvasElement, largest = 8192) {
  const loseContext = vi.fn(() => {
    lost = true;
  });
  let lost = false;
  const gl = {
    MAX_VIEWPORT_DIMS: 1,
    MAX_RENDERBUFFER_SIZE: 2,
    getParameter: (name: number) => (name === 1 ? new Int32Array([largest, largest]) : largest),
    get drawingBufferWidth() {
      return Math.min(canvas.width, largest);
    },
    get drawingBufferHeight() {
      return Math.min(canvas.height, largest);
    },
    isContextLost: () => lost,
    getExtension: (name: string) => (name === 'WEBGL_lose_context' && !lost ? { loseContext } : null),
  };
  return { gl: gl as unknown as WebGL2RenderingContext, loseContext };
}

/** A canvas whose box is on screen at `x`, `y` with the size given. */
function laidOut(x: number, y: number, width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.getBoundingClientRect = () => new DOMRect(x, y, width, height);
  return canvas;
}

describe('the bitmap of a canvas on the device pixel grid', () => {
  it('is drawn for the device pixels the browser rounds the canvas to, half up', () => {
    // 60 CSS px at a ratio of 2.625 are 157.5 device px: Chromium and Firefox show the canvas from 158.
    const canvas = laidOut(60, 60, 240, 160);
    const grid = new GridCanvas(fakeContext(canvas).gl, canvas);
    grid.size(240, 160, 2.625);
    expect([canvas.width, canvas.height]).toEqual([630, 420]);
    const { box, bitmap } = grid.place();
    expect(box).toEqual({ x: 60, y: 60, width: 240, height: 160 });
    expect(bitmap.x * 2.625).toBeCloseTo(158, 9);
    expect(bitmap.y * 2.625).toBeCloseTo(158, 9);
    expect(bitmap.width * 2.625).toBeCloseTo(630, 9);
    expect(bitmap.height * 2.625).toBeCloseTo(420, 9);
    // Already shown one to one.
    expect(grid.fit()).toBe(false);
  });

  it('takes, at rest, the size in device pixels it is shown at where the box has a fraction of one', () => {
    // 52 CSS px are 136.5 device px; from 157.5 they are shown over 158..294, 136 of them.
    const canvas = laidOut(60, 60, 52, 52);
    const grid = new GridCanvas(fakeContext(canvas).gl, canvas);
    grid.size(52, 52, 2.625);
    expect(canvas.width).toBe(137);
    const { bitmap } = grid.place();
    expect(bitmap.width * 2.625).toBeCloseTo(136, 9);
    expect(grid.fit()).toBe(true);
    expect([canvas.width, canvas.height]).toEqual([136, 136]);
    expect(grid.fit()).toBe(false);
    // The size of the layout is unchanged: a new size() keeps the fitted bitmap.
    grid.size(52, 52, 2.625);
    expect(canvas.width).toBe(136);
  });

  it('keeps its own size while a spring scales the glass', () => {
    const canvas = laidOut(60, 60, 240 * 1.05, 160 * 1.05);
    const grid = new GridCanvas(fakeContext(canvas).gl, canvas);
    grid.size(240, 160, 3);
    grid.place();
    expect(grid.fit()).toBe(false);
    expect([canvas.width, canvas.height]).toEqual([720, 480]);
  });

  it('is stretched over the box where the density is not the device ratio', () => {
    const canvas = laidOut(60.5, 60, 240, 160);
    const grid = new GridCanvas(fakeContext(canvas).gl, canvas);
    grid.size(240, 160, 3.5);
    expect([canvas.width, canvas.height]).toEqual([720, 480]);
    const { box, bitmap } = grid.place();
    expect(bitmap).toEqual(box);
    expect(grid.fit()).toBe(false);
  });

  it('stays within what the GPU draws, at a lower density, rather than getting a smaller drawing buffer', () => {
    const canvas = laidOut(0, 0, 9000, 160);
    const { gl } = fakeContext(canvas, 8192);
    const grid = new GridCanvas(gl, canvas);
    grid.size(9000, 160, 1);
    expect(canvas.width).toBeLessThanOrEqual(8192);
    expect([gl.drawingBufferWidth, gl.drawingBufferHeight]).toEqual([canvas.width, canvas.height]);
    expect(grid.density).toBeLessThan(1);
    expect(grid.place().bitmap).toEqual({ x: 0, y: 0, width: 9000, height: 160 });
  });
});

describe('contexts let go of', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  const withContext = () => {
    const canvas = document.createElement('canvas');
    const fake = fakeContext(canvas);
    canvas.getContext = (() => fake.gl) as unknown as typeof canvas.getContext;
    canvas.width = 300;
    canvas.height = 150;
    return { canvas, ...fake };
  };

  it('are lost at once when their canvas has left the document', () => {
    const { canvas, gl, loseContext } = withContext();
    releaseContext(canvas, gl, false);
    expect(loseContext).toHaveBeenCalledOnce();
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
  });

  it('are lost at once when they are of no further use, in the document or not', () => {
    const { canvas, gl, loseContext } = withContext();
    document.body.append(canvas);
    releaseContext(canvas, gl, true);
    expect(loseContext).toHaveBeenCalledOnce();
  });

  it('stay with a canvas in the document, emptied, and are handed back to its next renderer', () => {
    const { canvas, gl, loseContext } = withContext();
    document.body.append(canvas);
    releaseContext(canvas, gl, false);
    expect(loseContext).not.toHaveBeenCalled();
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
    expect(createContext(canvas)).toBe(gl);
  });

  it('are lost once their canvas has left the document, before a new context is made', () => {
    const parked = withContext();
    document.body.append(parked.canvas);
    releaseContext(parked.canvas, parked.gl, false);
    parked.canvas.remove();
    expect(parked.loseContext).not.toHaveBeenCalled();
    const next = withContext();
    expect(createContext(next.canvas)).toBe(next.gl);
    expect(parked.loseContext).toHaveBeenCalledOnce();
  });
});
