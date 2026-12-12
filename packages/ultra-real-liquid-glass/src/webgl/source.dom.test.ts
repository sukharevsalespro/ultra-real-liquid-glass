import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GlassWebGLModule } from '../core/webgl-seam';
import * as webgl from './index';
import { SourceTexture, crossOrigin, pictureBox } from './source';

const box = { x: 10, y: 20, width: 200, height: 100 };

describe('where the picture of a source lies in its box', () => {
  it('fills the box by default', () => {
    expect(pictureBox(box, [50, 50], 'fill', '50% 50%')).toEqual(box);
  });

  it('letterboxes with contain, centred', () => {
    // A square picture in a 2:1 box: 100 × 100, 50 px of free space either side.
    expect(pictureBox(box, [400, 400], 'contain', '50% 50%')).toEqual({ x: 60, y: 20, width: 100, height: 100 });
  });

  it('overflows the short side with cover, placed by object-position', () => {
    // 200 × 200, 100 px taller than the box; at 0 % 100 % its bottom edge meets the box's.
    expect(pictureBox(box, [400, 400], 'cover', '0% 100%')).toEqual({ x: 10, y: -80, width: 200, height: 200 });
  });

  it('keeps the intrinsic size with none and scale-down when the picture is small, offsets in px', () => {
    const none = pictureBox(box, [40, 30], 'none', '5px 7px');
    expect(none).toEqual({ x: 15, y: 27, width: 40, height: 30 });
    expect(pictureBox(box, [40, 30], 'scale-down', '5px 7px')).toEqual(none);
    expect(pictureBox(box, [400, 400], 'scale-down', '50% 50%')).toEqual({ x: 60, y: 20, width: 100, height: 100 });
  });

  it('falls back to the box while the picture has no size', () => {
    expect(pictureBox(box, [0, 0], 'cover', '50% 50%')).toEqual(box);
  });
});

describe('sources WebGL may not read', () => {
  const base = document.baseURI;
  const image = (src: string, cors?: string) => {
    const element = document.createElement('img');
    if (cors !== undefined) element.crossOrigin = cors;
    element.setAttribute('src', src);
    return element;
  };

  it('are pictures from another origin requested without CORS', () => {
    expect(crossOrigin(image('https://cdn.test/a.png'), base)).toBe(true);
    expect(crossOrigin(image('https://cdn.test/a.png', 'anonymous'), base)).toBe(false);
  });

  it('are not same-origin, relative, data or blob addresses, nor canvases', () => {
    expect(crossOrigin(image('/a.png'), base)).toBe(false);
    expect(crossOrigin(image(new URL('/b.png', base).href), base)).toBe(false);
    expect(crossOrigin(image('data:image/png;base64,AAAA'), base)).toBe(false);
    expect(crossOrigin(image(`blob:${new URL(base).origin}/1234`), base)).toBe(false);
    expect(crossOrigin(document.createElement('canvas'), base)).toBe(false);
  });
});

describe('a picture larger than the largest texture of the GPU', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is uploaded drawn smaller, keeping its own size for where it lies', () => {
    const storage = vi.fn();
    const upload = vi.fn();
    const gl = {
      MAX_TEXTURE_SIZE: 1,
      TEXTURE_2D: 2,
      RGBA8: 3,
      createTexture: () => ({}),
      deleteTexture: vi.fn(),
      getParameter: () => 64,
      activeTexture: () => undefined,
      bindTexture: () => undefined,
      texStorage2D: storage,
      texParameteri: () => undefined,
      getExtension: () => null,
      pixelStorei: () => undefined,
      texSubImage2D: upload,
      generateMipmap: () => undefined,
    } as unknown as WebGL2RenderingContext;
    const drawn: unknown[][] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      return { canvas: this, clearRect: () => undefined, drawImage: (...args: unknown[]) => drawn.push(args) } as never;
    });
    const source = document.createElement('canvas');
    source.width = 100;
    source.height = 10;
    const texture = new SourceTexture(gl, source);
    expect(texture.upload()).toBe('done');
    // 100 × 10 into 64 columns: 64 × 6, with the mip levels of 64.
    expect(storage).toHaveBeenCalledWith(2, 7, 3, 64, 6);
    expect(texture.texels).toEqual([64, 6]);
    expect([texture.width, texture.height]).toEqual([100, 10]);
    expect(drawn).toEqual([[source, 0, 0, 64, 6]]);
    const uploaded = upload.mock.calls[0].at(-1) as HTMLCanvasElement;
    expect(uploaded).not.toBe(source);
    expect([uploaded.width, uploaded.height]).toEqual([64, 6]);
  });
});

describe('the module', () => {
  it('has the shape the core loads', () => {
    const module: GlassWebGLModule = webgl;
    expect(typeof module.mountGlassGroup).toBe('function');
  });

  it('returns null where there is no WebGL2, so the glass keeps its renderer', () => {
    const target = {
      host: document.createElement('div'),
      canvas: document.createElement('canvas'),
      source: document.createElement('canvas'),
      reportLuminance: () => undefined,
    };
    const params = {
      width: 200,
      height: 56,
      radius: 24,
      shape: 'round',
      bezel: 22.4,
      profile: 'convex',
      ior: 1.5,
      thickness: 14.56,
      dispersion: 0.1,
      frost: 0,
      saturation: 1.2,
      dpr: 1,
      quality: 'auto',
    } as const;
    expect(webgl.mountGlassLens(target, params)).toBeNull();
    expect(
      webgl.mountGlassGroup(
        { container: target.host, canvas: target.canvas, source: target.source, smoothness: 24, lightAngle: -45, specular: 0.9 },
        [{ host: target.host, params }],
      ),
    ).toBeNull();
  });
});
