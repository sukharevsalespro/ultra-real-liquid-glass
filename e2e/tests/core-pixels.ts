import { inflateSync } from 'node:zlib';
import type { Locator, Page } from '@playwright/test';
import { PLAYGROUND_URL } from '../targets';

export type Rgb = [red: number, green: number, blue: number];

export interface Shot {
  /** Device pixels per CSS px of the screenshot. */
  dpr: number;
  width: number;
  height: number;
  /** Colour of a device pixel. */
  pixel(column: number, row: number): Rgb;
  /** Colour of the device pixel that contains a point given in CSS px of the page. */
  at(x: number, y: number): Rgb;
}

/** Decodes the 8-bit RGB or RGBA, non-interlaced PNG that Playwright writes. */
function decodePng(file: Buffer) {
  let offset = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const data: Buffer[] = [];
  while (offset < file.length) {
    const length = file.readUInt32BE(offset);
    const type = file.toString('latin1', offset + 4, offset + 8);
    const chunk = file.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = chunk.readUInt32BE(0);
      height = chunk.readUInt32BE(4);
      const [depth, colour, , , interlace] = chunk.subarray(8);
      if (depth !== 8 || (colour !== 2 && colour !== 6) || interlace !== 0) {
        throw new Error(`unsupported PNG: depth ${depth}, colour type ${colour}, interlace ${interlace}`);
      }
      channels = colour === 6 ? 4 : 3;
    } else if (type === 'IDAT') {
      data.push(chunk);
    }
    offset += 12 + length;
  }

  const packed = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const pixels = new Uint8Array(height * stride);
  for (let row = 0; row < height; row++) {
    const filter = packed[row * (stride + 1)];
    for (let index = 0; index < stride; index++) {
      const left = index >= channels ? pixels[row * stride + index - channels] : 0;
      const up = row > 0 ? pixels[(row - 1) * stride + index] : 0;
      const upLeft = row > 0 && index >= channels ? pixels[(row - 1) * stride + index - channels] : 0;
      let predicted = 0;
      if (filter === 1) predicted = left;
      else if (filter === 2) predicted = up;
      else if (filter === 3) predicted = (left + up) >> 1;
      else if (filter === 4) {
        const estimate = left + up - upLeft;
        const [toLeft, toUp, toUpLeft] = [left, up, upLeft].map((value) => Math.abs(estimate - value));
        predicted = toLeft <= toUp && toLeft <= toUpLeft ? left : toUp <= toUpLeft ? up : upLeft;
      }
      pixels[row * stride + index] = (packed[row * (stride + 1) + 1 + index] + predicted) & 255;
    }
  }
  return { width, height, channels, pixels };
}

function read(page: Page, file: Buffer, scale?: number): Shot {
  const { width, height, channels, pixels } = decodePng(file);
  const dpr = scale ?? width / (page.viewportSize()?.width ?? width);
  const pixel = (column: number, row: number): Rgb => {
    const offset = (row * width + column) * channels;
    return [pixels[offset], pixels[offset + 1], pixels[offset + 2]];
  };
  return {
    dpr,
    width,
    height,
    pixel,
    at: (x, y) => pixel(Math.floor(x * dpr), Math.floor(y * dpr)),
  };
}

/**
 * A screenshot of the viewport, taken once two in a row are identical: by then the maps, the
 * filter and the images inside it have all arrived.
 */
export async function shoot(page: Page): Promise<Shot> {
  let previous = await page.screenshot();
  for (let attempt = 0; attempt < 40; attempt++) {
    await page.waitForTimeout(120);
    const current = await page.screenshot();
    if (current.equals(previous)) break;
    previous = current;
  }
  // Without an emulated viewport (a browser started with a real device scale factor) the page
  // reports the ratio itself.
  return read(page, previous, page.viewportSize() ? undefined : await page.evaluate(() => devicePixelRatio));
}

/** One screenshot of the viewport as it is, for a page that never stops changing. */
export async function snapshot(page: Page): Promise<Shot> {
  return read(page, await page.screenshot(), page.viewportSize() ? undefined : await page.evaluate(() => devicePixelRatio));
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('element is not rendered');
  return box;
}

/** Address of the core test stand (apps/playground/src/harness). */
export function stand(scene: string, params: Record<string, string | number> = {}): string {
  const query = new URLSearchParams({ harness: scene });
  for (const [key, value] of Object.entries(params)) query.set(key, String(value));
  return `${PLAYGROUND_URL}/?${query}`;
}

/**
 * The stand's parameter for a quality. `auto` is the default of the library and is left out of the
 * address, so that a test of `auto` runs what a page that sets nothing gets.
 */
export const asked = (quality: 'auto' | 'high' | 'low'): Record<string, string> => (quality === 'auto' ? {} : { quality });

export const luminance = ([red, green, blue]: Rgb): number => (red + green + blue) / 3;

/**
 * Reads a position back from the `ramp` backdrops of the stand, in CSS px from the start of the
 * ramp. Red rises 255 over 128 px and green 255 over each 16 px period, so red says which
 * period and green where in it.
 */
export function rampPosition([red, green]: Rgb): number {
  const coarse = (red * 128) / 255;
  const fine = (green * 16) / 255;
  return Math.round((coarse - fine) / 16) * 16 + fine;
}

/** Where the ramp backdrops of the stand start, in CSS px from the edge of the bench. */
export const RAMP_START = 40;

/**
 * Displacement of the default (convex) profile at a depth into the rim, straight from the
 * formulas of the brief, independent of the library: h(x) = (1 − (1 − x)⁴)^¼, the normal from
 * its slope, Snell's law, d = thickness · tan(θi − θt).
 */
export function convexDisplacement(depth: number, bezel: number, thickness: number, ior = 1.5): number {
  if (depth >= bezel) return 0;
  const x = Math.max(depth / bezel, 0.02);
  const height = (1 - (1 - x) ** 4) ** 0.25;
  const incidence = Math.atan(((1 - x) / height) ** 3);
  const refracted = Math.asin(Math.sin(incidence) / ior);
  return thickness * Math.tan(incidence - refracted);
}

/** Default bezel of the library for a box: 0.4 of the short side, between 10 and 56 px. */
export const defaultBezel = (box: Box): number => Math.min(56, Math.max(10, 0.4 * Math.min(box.width, box.height)));

/** Default thickness of the library: 0.65 of the bezel. */
export const defaultThickness = (bezel: number): number => 0.65 * bezel;

/**
 * Whether a colour read from the ramp backdrop lies near the drop of its fine (green) ramp. The
 * rim softens squeezed and magnified parts of the image with a blurred copy of the backdrop, and
 * blurring a sawtooth smears its drop over about three of its sixteen px each way: positions
 * there cannot be read back, elsewhere the blur of a linear ramp is the ramp itself.
 */
export const nearRampDrop = ([, green]: Rgb): boolean => green < 56 || green > 199;

/** Channel spread of a colour: 0 for grey, 255 for a pure primary. */
export const spread = (colour: Rgb): number => Math.max(...colour) - Math.min(...colour);

/** WCAG 2.2 relative luminance of an sRGB colour. */
export const relativeLuminance = ([red, green, blue]: Rgb): number => {
  const linear = (value: number) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
};

/** WCAG 2.2 contrast ratio of two colours. */
export const contrast = (a: Rgb, b: Rgb): number => {
  const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

/**
 * Marks the pixels within `reach` device px (along rows and columns, corners included) of a
 * marked pixel of a `width` × `height` mask.
 */
export function dilate(mask: Uint8Array, width: number, height: number, reach: number): Uint8Array {
  const across = new Uint8Array(mask.length);
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      if (!mask[row * width + column]) continue;
      for (let dx = Math.max(-column, -reach); dx <= reach && column + dx < width; dx++) across[row * width + column + dx] = 1;
    }
  }
  const out = new Uint8Array(mask.length);
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      if (!across[row * width + column]) continue;
      for (let dy = Math.max(-row, -reach); dy <= reach && row + dy < height; dy++) out[(row + dy) * width + column] = 1;
    }
  }
  return out;
}

export interface GlyphContrast {
  caption: string;
  /** Large text in WCAG terms, which needs 3:1 instead of 4.5:1. */
  large: boolean;
  /** Lowest contrast of the text with a pixel within 1 CSS px of its glyphs. */
  lowest: number;
  /** Device pixels found to be glyph. */
  glyphs: number;
}

/**
 * The lowest contrast of text on glass with every pixel within 1 CSS px of its glyphs, over the
 * backdrop as the glass shows it, halo included. A halo wide enough to fill the inner details of
 * the letters counts as their background (WCAG 2.2, Understanding SC 1.4.3). The glass elements
 * are those inside `cells`; a cell's caption is its `figcaption` or its `data-caption`.
 *
 * The halo has a colour of its own, so the text alone can be repainted: magenta to find the
 * glyphs, transparent to see what lies around and under them.
 */
export async function contrastAroundGlyphs(page: Page, cells: string): Promise<GlyphContrast[]> {
  const boxes = await page.evaluate((selector) => {
    const found: { caption: string; colour: string; large: boolean; x: number; y: number; width: number; height: number }[] = [];
    for (const cell of document.querySelectorAll(selector)) {
      const caption = cell.querySelector('figcaption')?.textContent ?? cell.getAttribute('data-caption') ?? '';
      for (const host of cell.querySelectorAll('[data-glass-renderer]')) {
        const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const parent = node.parentElement;
          if (!parent || parent.closest('[data-glass-backdrop]') || !node.textContent?.trim()) continue;
          const style = getComputedStyle(parent);
          const size = parseFloat(style.fontSize);
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const rect of range.getClientRects()) {
            found.push({
              caption,
              colour: style.color,
              large: size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700),
              x: rect.x,
              y: rect.y,
              width: rect.width,
              height: rect.height,
            });
          }
        }
      }
    }
    return found;
  }, cells);
  const recolour = async (colour: string) => {
    await page.addStyleTag({ content: `${cells} [data-glass-renderer] { color: ${colour} !important; }` });
    return shoot(page);
  };
  const marked = await recolour('rgb(255, 0, 255)');
  const shot = await recolour('transparent');
  const magenta = ([red, green, blue]: Rgb) => (red + blue) / 2 - green;
  const coverage = (column: number, row: number) => {
    const under = magenta(shot.pixel(column, row));
    return (magenta(marked.pixel(column, row)) - under) / Math.max(1, 255 - under);
  };

  const reach = Math.round(shot.dpr);
  return boxes.map((box) => {
    const text = (box.colour.match(/\d+/g) ?? []).slice(0, 3).map(Number) as Rgb;
    const [left, top] = [Math.floor((box.x - 2) * shot.dpr), Math.floor((box.y - 2) * shot.dpr)];
    const [right, bottom] = [Math.ceil((box.x + box.width + 2) * shot.dpr), Math.ceil((box.y + box.height + 2) * shot.dpr)];
    const [width, height] = [right - left, bottom - top];
    const glyphs = new Uint8Array(width * height);
    for (let row = 0; row < height; row++) {
      for (let column = 0; column < width; column++) glyphs[row * width + column] = coverage(left + column, top + row) >= 0.5 ? 1 : 0;
    }
    const near = dilate(glyphs, width, height, reach);
    let lowest = Infinity;
    for (let index = 0; index < glyphs.length; index++) {
      if (glyphs[index] || !near[index]) continue;
      lowest = Math.min(lowest, contrast(text, shot.pixel(left + (index % width), top + Math.floor(index / width))));
    }
    return { caption: box.caption, large: box.large, lowest, glyphs: glyphs.reduce((sum, value) => sum + value, 0) };
  });
}
