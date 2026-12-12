import { mkdirSync, writeFileSync } from 'node:fs';
import type { Page, PlaywrightWorkerArgs } from '@playwright/test';
import {
  RAMP_START,
  boxOf,
  convexDisplacement,
  defaultBezel,
  defaultThickness,
  luminance,
  nearRampDrop,
  rampPosition,
  shoot,
  spread,
  stand,
} from './core-pixels';
import type { Box, Rgb, Shot } from './core-pixels';
import { expect, test } from './fixtures';

// Pixel proofs of the WebGL renderer in Chromium, against the formulas of the brief and against
// the SVG renderer of the core over the same canvas. Screenshots are taken in a browser started
// with a real device scale factor: under Playwright's emulation of one, Chromium hands a backdrop
// filter the wrong backdrop at the edge of the box, and the SVG side of the comparison would be
// off for that reason alone (DECISIONS.md, core, round 1). Rendering in the container is software.

test.skip(({ browserName }) => browserName !== 'chromium', 'the comparison needs the SVG renderer, Chromium only');

const FRAMES = new URL('../../docs/screens/webgl/', import.meta.url);

/** Corner radii of the figures of the stand (apps/playground/src/harness/params.ts). */
const RADIUS = { card: 28, pill: 28, circle: 48 };

/** Options that leave nothing in the glass but the bent backdrop. */
const BARE = { dispersion: 0, saturation: 1, tint: 0, minTint: 0, specular: 0, unshaded: 1, lightFollowsPointer: 0 };

/**
 * The SVG side of every comparison is the full filter. `quality: 'auto'` builds the light one
 * (a map of 1 map px per CSS px, no softened squeeze, no fringe), which core-refraction.spec.ts
 * and core-artefacts.spec.ts hold to its own numbers; WebGL draws `auto` and `high` alike.
 */
const FULL = { quality: 'high' };

type Playwright = PlaywrightWorkerArgs['playwright'];

async function atScale<T>(playwright: Playwright, dpr: number, run: (page: Page) => Promise<T>): Promise<T> {
  const browser = await playwright.chromium.launch({
    args: [`--force-device-scale-factor=${dpr}`, '--window-size=520,440'],
  });
  try {
    const page = await browser.newPage({ viewport: null, deviceScaleFactor: undefined, isMobile: undefined, hasTouch: undefined });
    const errors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    page.on('pageerror', (error) => errors.push(error.message));
    const result = await run(page);
    expect(errors).toEqual([]);
    return result;
  } finally {
    await browser.close();
  }
}

/** Opens the WebGL bench and waits for the renderer the address asks for. */
async function open(page: Page, params: Record<string, string | number>, renderer: 'webgl' | 'svg' | 'none') {
  await page.goto(stand('webgl', params));
  await expect(page.getByTestId('bench')).toHaveAttribute('data-source', String(params.source ?? 'canvas'));
  if (renderer === 'webgl') await expect(page.getByTestId('glass')).toHaveAttribute('data-glass-renderer', 'webgl');
  if (renderer === 'svg') await expect(page.locator('[data-glass-lens]')).toHaveCSS('backdrop-filter', /url\(/);
}

function save(page: Page, name: string, clip: Box): Promise<Buffer> {
  mkdirSync(FRAMES, { recursive: true });
  return page.screenshot({ clip }).then((png) => {
    writeFileSync(new URL(name, FRAMES), png);
    return png;
  });
}

interface Point {
  x: number;
  y: number;
}

/**
 * Whether a colour of the ramp names a place. Besides the drop of the sawtooth itself
 * (nearRampDrop), a filtered texture blends the two sides of the drop into a green that names no
 * place; red, which rises over the whole ramp, then disagrees with green about the period.
 */
function readable(colour: Rgb): boolean {
  if (nearRampDrop(colour)) return false;
  const periods = ((colour[0] * 128) / 255 - (colour[1] * 16) / 255) / 16;
  return Math.abs(periods - Math.round(periods)) < 0.15;
}

/** Ramp position (CSS px from the start of the ramp) along `axis` at each point; NaN where unreadable. */
function positions(shot: Shot, points: Point[], bench: Box, axis: 'x' | 'y'): number[] {
  return points.map(({ x, y }) => {
    const colour: Rgb = shot.at(x, y);
    if (!readable(colour)) return NaN;
    return (axis === 'x' ? bench.x : bench.y) + RAMP_START + rampPosition(colour);
  });
}

/**
 * Device pixel centres from `from` towards `to` (CSS px of the page), a device pixel apart along
 * each axis the line moves on: horizontal, vertical or diagonal lines only.
 */
function line(from: Point, to: Point, dpr: number): Point[] {
  const centre = (value: number) => (Math.floor(value * dpr) + 0.5) / dpr;
  const start = { x: centre(from.x), y: centre(from.y) };
  const step = { x: Math.sign(to.x - from.x) / dpr, y: Math.sign(to.y - from.y) / dpr };
  const count = Math.floor(Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)) * dpr);
  return Array.from({ length: count }, (_, index) => ({ x: start.x + index * step.x, y: start.y + index * step.y }));
}

/**
 * Lays over the bench, where the card glass stands, a WebGL canvas on whole device pixels that
 * samples the backdrop texture at the centre of each of them, bilinearly, as the lens samples its
 * flat middle. Chrome's software compositor in the container shows any WebGL canvas with about
 * 6 % of the next device row blended in (probe: 229 instead of 243 next to a grid line at DPR 3),
 * so this, not the page itself, is what an unbent middle matches. At a ratio like 2.625 the glass
 * stands on a fractional device pixel (60 CSS px are 157.5) and the painted canvas has a row more
 * than its 787.5 device px: whole pixels and bilinear sampling keep the reference exact there.
 */
function copyBackdrop(page: Page, glass: Box): Promise<void> {
  return page.evaluate((box) => {
    const painted = document.querySelector<HTMLCanvasElement>('[data-testid=bench] canvas');
    const bench = document.querySelector<HTMLElement>('[data-testid=bench]');
    if (!painted || !bench) throw new Error('no painted backdrop');
    const dpr = devicePixelRatio;
    const origin = bench.getBoundingClientRect();
    const left = Math.floor((origin.x + box.x) * dpr + 1e-3);
    const top = Math.floor((origin.y + box.y) * dpr + 1e-3);
    const columns = Math.ceil((origin.x + box.x + box.width) * dpr - 1e-3) - left;
    const rows = Math.ceil((origin.y + box.y + box.height) * dpr - 1e-3) - top;
    const canvas = document.createElement('canvas');
    canvas.style.cssText =
      `position:absolute;left:${left / dpr - origin.x}px;top:${top / dpr - origin.y}px;` + `width:${columns / dpr}px;height:${rows / dpr}px`;
    canvas.width = columns;
    canvas.height = rows;
    bench.append(canvas);
    const gl = canvas.getContext('webgl2');
    if (!gl) throw new Error('no WebGL2');
    const program = gl.createProgram();
    // Device pixel centre → uv of the painted canvas, which fills the bench (GLSL wants float literals).
    const float = (value: number) => value.toFixed(6);
    const x = `(${float(left - origin.x * dpr)}+gl_FragCoord.x)/${float(origin.width * dpr)}`;
    const y = `(${float(top - origin.y * dpr + rows)}-gl_FragCoord.y)/${float(origin.height * dpr)}`;
    const shaders: [number, string][] = [
      [gl.VERTEX_SHADER, '#version 300 es\nvoid main(){gl_Position=vec4(gl_VertexID==1?3.0:-1.0,gl_VertexID==2?3.0:-1.0,0.0,1.0);}'],
      [gl.FRAGMENT_SHADER, `#version 300 es\nprecision highp float;uniform sampler2D t;out vec4 c;void main(){c=texture(t,vec2(${x},${y}));}`],
    ];
    for (const [type, source] of shaders) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('no shader');
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, painted);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }, glass);
}

const worst = (values: number[]) => Math.max(0, ...values.filter((value) => !Number.isNaN(value)).map(Math.abs));

for (const dpr of [1, 3]) {
  test(`the rim bends the backdrop by Snell's law and as the SVG renderer does, at ${dpr} device px per CSS px`, async ({
    playwright,
  }) => {
    test.setTimeout(180_000);
    const report: string[] = [];
    for (const figure of ['card', 'pill', 'circle'] as const) {
      for (const [axis, backdrop] of [
        ['x', 'ramp'],
        ['y', 'ramp-y'],
      ] as const) {
        const read = (renderer: 'webgl' | 'svg') =>
          atScale(playwright, dpr, async (page) => {
            await open(page, { backdrop, figure, renderer, ...FULL, ...BARE }, renderer);
            const shot = await shoot(page);
            return { shot, glass: await boxOf(page.getByTestId('glass')), bench: await boxOf(page.getByTestId('bench')) };
          });
        const webgl = await read('webgl');
        const svg = await read('svg');
        const { glass, bench } = webgl;
        const bezel = defaultBezel(glass);
        const thickness = defaultThickness(bezel);

        // Through the middle of the left (or top) side, from 15 % of the bezel to past it, as the
        // core's test of the SVG renderer reads it.
        const middle = axis === 'x' ? glass.y + glass.height / 2 : glass.x + glass.width / 2;
        const across = (depth: number): Point =>
          axis === 'x' ? { x: glass.x + depth, y: middle } : { x: middle, y: glass.y + depth };
        const rim = line(across(0.15 * bezel), across(bezel + 4), dpr);
        const depthOf = (point: Point) => (axis === 'x' ? point.x - glass.x : point.y - glass.y);
        const seen = positions(webgl.shot, rim, bench, axis);
        const expected = rim.map((point) => (axis === 'x' ? point.x : point.y) + convexDisplacement(depthOf(point), bezel, thickness));
        const formula = seen.map((value, index) => value - expected[index]);
        const againstSvg = seen.map((value, index) => value - positions(svg.shot, rim, bench, axis)[index]);

        // Through the top left corner, on its diagonal, from 15 % of the bezel inside the outline:
        // the turning field of the core, ported.
        const radius = Math.min(RADIUS[figure], glass.width / 2, glass.height / 2);
        const outline = radius * (1 - Math.SQRT1_2);
        const inward = (depth: number): Point => ({
          x: glass.x + outline + depth * Math.SQRT1_2,
          y: glass.y + outline + depth * Math.SQRT1_2,
        });
        const corner = line(inward(0.15 * bezel), inward(bezel), dpr);
        const cornerWebgl = positions(webgl.shot, corner, bench, axis);
        const cornerSvg = positions(svg.shot, corner, bench, axis);
        const cornerDifference = cornerWebgl.map((value, index) => value - cornerSvg[index]);

        report.push(
          `${figure} ${axis}: formula ${(worst(formula) * dpr).toFixed(2)}, SVG ${(worst(againstSvg) * dpr).toFixed(2)}, ` +
            `corner vs SVG ${(worst(cornerDifference) * dpr).toFixed(2)} device px`,
        );
        // Readable samples, not a scan of nothing.
        expect(formula.filter((value) => !Number.isNaN(value)).length).toBeGreaterThan(0.5 * rim.length);
        // No 8-bit map and no nearest pixel here: the shift is exact to the resolution of the ramp
        // (a sixteenth of a CSS px) and the colour bytes of the canvas.
        expect(worst(formula), `${figure} ${axis} against the formula`).toBeLessThanOrEqual(0.15);
        // The SVG renderer is within a device pixel and half a level of its map of the same law
        // (core-refraction.spec.ts); the two agree to that.
        const level = (2 * convexDisplacement(0, bezel, thickness)) / 255;
        expect(worst(againstSvg), `${figure} ${axis} against SVG`).toBeLessThanOrEqual(1 / dpr + level / 2 + 0.1);
        expect(worst(cornerDifference), `${figure} ${axis} corner against SVG`).toBeLessThanOrEqual(1 / dpr + level / 2 + 0.1);
      }
    }
    test.info().annotations.push({ type: `worst error at DPR ${dpr}`, description: report.join('; ') });
  });

  test(`frames of the photograph and the grid at ${dpr} device px per CSS px, WebGL beside SVG`, async ({ playwright }) => {
    test.setTimeout(120_000);
    for (const backdrop of ['photo', 'grid'] as const) {
      for (const renderer of ['webgl', 'svg'] as const) {
        await atScale(playwright, dpr, async (page) => {
          const theme = backdrop === 'photo' ? 'dark' : 'light';
          await open(page, { backdrop, figure: 'card', renderer, theme, label: '1.50', lightFollowsPointer: 0 }, renderer);
          const shot = await shoot(page);
          const bench = await boxOf(page.getByTestId('bench'));
          await save(page, `bench-${backdrop}-card-${renderer}-dpr${dpr}.png`, bench);
          if (renderer !== 'webgl') return;
          // Nothing in the glass darker or more saturated than the backdrop and its fringe allow:
          // no black canvas, no NaN, no rainbow.
          const glass = await boxOf(page.getByTestId('glass'));
          let saturated = 0;
          for (let y = glass.y + 2; y < glass.y + glass.height - 2; y += 1 / dpr) {
            for (let x = glass.x + 2; x < glass.x + glass.width - 2; x += 1 / dpr) {
              if (backdrop === 'grid' && spread(shot.at(x, y)) >= 48) saturated++;
            }
          }
          if (backdrop === 'grid') {
            test.info().annotations.push({ type: `saturated pixels over the grid, DPR ${dpr}`, description: String(saturated) });
          }
          expect(saturated, 'saturated pixels over the grid').toBeLessThan(40 * dpr * dpr);
        });
      }
    }
  });
}

// 2.625 is a common Android phone (the owner's): there the glass at 60 CSS px stands on device
// pixel 157.5, and a canvas left there is resampled by the compositor.
for (const dpr of [1, 2.625, 3]) {
  test(`the flat middle is the backdrop itself, at ${dpr} device px per CSS px`, async ({ playwright }) => {
    for (const backdrop of ['grid', 'photo'] as const) {
      const lens = await atScale(playwright, dpr, async (page) => {
        await open(page, { backdrop, figure: 'card', renderer: 'webgl', ...BARE }, 'webgl');
        return { shot: await shoot(page), glass: await boxOf(page.getByTestId('glass')) };
      });
      const glass = lens.glass;
      const plain = await atScale(playwright, dpr, async (page) => {
        await open(page, { backdrop, figure: 'card', bare: 1, ...BARE }, 'none');
        const bench = await boxOf(page.getByTestId('bench'));
        await copyBackdrop(page, { x: glass.x - bench.x, y: glass.y - bench.y, width: glass.width, height: glass.height });
        return { shot: await shoot(page) };
      });
      const inset = defaultBezel(glass) + 1;
      let largest = 0;
      for (let y = glass.y + inset; y < glass.y + glass.height - inset; y += 1 / dpr) {
        for (let x = glass.x + inset; x < glass.x + glass.width - inset; x += 1 / dpr) {
          const a = lens.shot.at(x, y);
          const b = plain.shot.at(x, y);
          largest = Math.max(largest, ...a.map((value, channel) => Math.abs(value - b[channel])));
        }
      }
      test.info().annotations.push({ type: `${backdrop}: largest difference in the middle`, description: String(largest) });
      expect(largest, backdrop).toBeLessThanOrEqual(2);
    }
    // The other two ratios are framed by the test above.
    if (dpr === 2.625) {
      await atScale(playwright, dpr, async (page) => {
        await open(page, { backdrop: 'photo', figure: 'card', renderer: 'webgl', theme: 'dark', label: '1.50', lightFollowsPointer: 0 }, 'webgl');
        await shoot(page);
        await save(page, `bench-photo-card-webgl-dpr${dpr}.png`, await boxOf(page.getByTestId('bench')));
      });
    }
  });
}

/** Mean |glass − page| along rows `depths` CSS px inside the top and the bottom side, over the middle half of the width. */
function rowsUnderSides(glass: Box, shot: Shot, plain: Shot, depths: readonly number[]): number[] {
  return depths.map((depth) => {
    let sum = 0;
    let count = 0;
    for (const y of [glass.y + depth, glass.y + glass.height - depth]) {
      for (let x = glass.x + 0.25 * glass.width; x < glass.x + 0.75 * glass.width; x += 1 / shot.dpr) {
        const a = shot.at(x, y);
        const b = plain.at(x, y);
        sum += a.reduce((total, value, channel) => total + Math.abs(value - b[channel]), 0) / 3;
        count++;
      }
    }
    return sum / count;
  });
}

for (const dpr of [1, 3]) {
  test(`the outline gets no line of its own: under the sides the rim shows the stripes it does not bend, at ${dpr} device px per CSS px`, async ({
    playwright,
  }) => {
    test.setTimeout(120_000);
    // Vertical stripes: under the top and the bottom side the shift is vertical and leaves them as
    // they are, so whatever differs from the page there is the renderer's own.
    const depths = [0.5, 1, 1.5, 2, 3];
    const plain = await atScale(playwright, dpr, async (page) => {
      await open(page, { backdrop: 'stripes', figure: 'card', bare: 1, ...BARE }, 'none');
      return shoot(page);
    });
    const look = (renderer: 'webgl' | 'svg', extra: Record<string, number> = {}) =>
      atScale(playwright, dpr, async (page) => {
        await open(page, { backdrop: 'stripes', figure: 'card', renderer, ...FULL, ...BARE, ...extra }, renderer);
        return { shot: await shoot(page), glass: await boxOf(page.getByTestId('glass')) };
      });
    const webgl = await look('webgl');
    const svg = await look('svg');
    const flat = await look('webgl', { thickness: 0 });
    const ownWebgl = rowsUnderSides(webgl.glass, webgl.shot, plain, depths);
    const ownSvg = rowsUnderSides(svg.glass, svg.shot, plain, depths);
    const ownFlat = rowsUnderSides(flat.glass, flat.shot, plain, depths);
    test.info().annotations.push({
      type: `mean |glass − page| at ${depths.join(' / ')} CSS px inside the sides`,
      description: `WebGL ${ownWebgl.map((value) => value.toFixed(1)).join(' / ')}; SVG ${ownSvg.map((value) => value.toFixed(1)).join(' / ')}; WebGL, thickness 0: ${ownFlat.map((value) => value.toFixed(1)).join(' / ')}`,
    });
    // A glass with no thickness bends nothing and shows nothing of its own.
    for (const value of ownFlat) expect(value).toBeLessThanOrEqual(1);
    // With the default thickness the rim is no further from the page than the SVG renderer's.
    ownWebgl.forEach((value, index) => expect(value, `${depths[index]} px in`).toBeLessThanOrEqual(ownSvg[index] + 3));
  });

  test(`dispersion 0.25 parts the colours along edges, not over the fold, at ${dpr} device px per CSS px`, async ({ playwright }) => {
    test.setTimeout(120_000);
    const report: string[] = [];
    const where: Record<string, string> = {};
    for (const backdrop of ['stripes', 'grid'] as const) {
      const counts: Record<string, number> = {};
      for (const renderer of ['webgl', 'svg'] as const) {
        counts[renderer] = await atScale(playwright, dpr, async (page) => {
          await open(page, { backdrop, figure: 'card', renderer, ...FULL, dispersion: 0.25, specular: 0, lightFollowsPointer: 0 }, renderer);
          const shot = await shoot(page);
          const glass = await boxOf(page.getByTestId('glass'));
          if (renderer === 'webgl') await save(page, `bench-${backdrop}-card-dispersion25-webgl-dpr${dpr}.png`, await boxOf(page.getByTestId('bench')));
          // Counted by depth into the glass from its nearest side, CSS px.
          const depths = [2, 5, 10, 20, 40, Infinity];
          const byDepth = depths.map(() => 0);
          for (let y = glass.y + 2; y < glass.y + glass.height - 2; y += 1 / dpr) {
            for (let x = glass.x + 2; x < glass.x + glass.width - 2; x += 1 / dpr) {
              if (spread(shot.at(x, y)) < 48) continue;
              const depth = Math.min(x - glass.x, glass.x + glass.width - x, y - glass.y, glass.y + glass.height - y);
              byDepth[depths.findIndex((limit) => depth < limit)]++;
            }
          }
          if (renderer === 'webgl') where[backdrop] = byDepth.join(' / ');
          return byDepth.reduce((sum, count) => sum + count, 0);
        });
      }
      report.push(`${backdrop}: WebGL ${counts.webgl} (by depth <2 / <5 / <10 / <20 / <40 / more px: ${where[backdrop]}), SVG ${counts.svg}`);
      // Pixels with a channel spread of 48 or more: a fringe a device pixel wide along a few edges
      // at most, not the magnified band of the fold filled with one colour (review: 86 at DPR 1
      // and 470 at DPR 3 over the stripes, SVG 0).
      expect(counts.webgl, report.at(-1)).toBeLessThanOrEqual(counts.svg + 10 * dpr);
    }
    test.info().annotations.push({ type: 'saturated pixels, dispersion 0.25', description: report.join('; ') });
  });
}

for (const dpr of [1, 3]) {
  test(`frosted glass is evenly blurred over the stripes at ${dpr} device px per CSS px`, async ({ playwright }) => {
    await atScale(playwright, dpr, async (page) => {
      await open(page, { backdrop: 'stripes', figure: 'card', preset: 'frosted', lightFollowsPointer: 0 }, 'webgl');
      const shot = await shoot(page);
      const glass = await boxOf(page.getByTestId('glass'));
      await save(page, `bench-stripes-card-frosted-webgl-dpr${dpr}.png`, await boxOf(page.getByTestId('bench')));
      const deviation = (values: number[]) => {
        const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
        return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
      };
      // The stripes run vertically: across a row, and down a column, a blurred picture is flat.
      // The rows are those of the core's test of the SVG renderer (core-artefacts.spec.ts).
      let worstRow = 0;
      for (const share of [0.03, 0.08, 0.15, 0.85, 0.92, 0.97]) {
        const row: number[] = [];
        for (let x = glass.x + 0.25 * glass.width; x < glass.x + 0.75 * glass.width; x += 1 / dpr) {
          row.push(luminance(shot.at(x, glass.y + share * glass.height)));
        }
        const column: number[] = [];
        for (let y = glass.y + 0.3 * glass.height; y < glass.y + 0.7 * glass.height; y += 1 / dpr) {
          column.push(luminance(shot.at(glass.x + share * glass.width, y)));
        }
        worstRow = Math.max(worstRow, deviation(row), deviation(column));
      }
      test.info().annotations.push({ type: 'worst deviation across the glass', description: worstRow.toFixed(2) });
      expect(worstRow).toBeLessThanOrEqual(2);

      // And over the photograph, for the eye.
      await open(page, { backdrop: 'photo', figure: 'card', preset: 'frosted', theme: 'dark', label: '1.50', lightFollowsPointer: 0 }, 'webgl');
      await shoot(page);
      await save(page, `bench-photo-card-frosted-webgl-dpr${dpr}.png`, await boxOf(page.getByTestId('bench')));
    });
  });
}

/** The group scene: two drops of 72 px, their gap centred 104 px from the left, 110 from the top. */
const NECK = { x: 104, y: 110 };

async function openGroup(page: Page, params: Record<string, string | number>) {
  await page.goto(stand('webgl-group', params));
  // Compiling the group shader on the software renderer next to other workers takes seconds.
  await expect(page.getByTestId('bench')).toHaveAttribute('data-group', 'bare' in params ? 'loading' : 'live', { timeout: 30_000 });
}

test('two drops flow together as they near: the bridge appears below the smoothness and is smooth', async ({ playwright }) => {
  test.setTimeout(240_000);
  const dpr = 3;
  const smoothness = 24;
  await atScale(playwright, dpr, async (page) => {
    const scan = async (gap: number, backdrop: 'ramp' | 'ramp-y' | 'photo' | 'grid', bare = false) => {
      await openGroup(page, { backdrop, gap, smoothness, ...(bare ? { bare: 1 } : {}) });
      return { shot: await shoot(page), bench: await boxOf(page.getByTestId('bench')) };
    };

    // Between the drops, around the neck: the backdrop itself while they are apart, bent once the
    // bridge has formed (the smooth maximum joins them below a third of its reach, `smoothness`).
    const plain = await scan(40, 'ramp', true);
    const neck = (shot: Shot, bench: Box) => {
      let bent = 0;
      for (let y = NECK.y - 24; y <= NECK.y + 24; y += 1 / dpr) {
        for (let x = NECK.x - 3; x <= NECK.x + 3; x += 1 / dpr) {
          const a = shot.at(bench.x + x, bench.y + y);
          const b = plain.shot.at(plain.bench.x + x, plain.bench.y + y);
          if (Math.max(...a.map((value, channel) => Math.abs(value - b[channel]))) > 8) bent++;
        }
      }
      return bent;
    };
    const counts: Record<number, number> = {};
    for (const gap of [48, 36, 28, 20, 12, 4, 0]) {
      const { shot, bench } = await scan(gap, 'ramp');
      counts[gap] = neck(shot, bench);
    }
    test.info().annotations.push({
      type: 'bent pixels in the neck, by gap (smoothness 24)',
      description: Object.entries(counts).map(([gap, count]) => `${gap}: ${count}`).join(', '),
    });
    expect(counts[48]).toBe(0);
    expect(counts[36]).toBe(0);
    expect(counts[20]).toBeGreaterThan(0);
    expect(counts[12]).toBeGreaterThan(counts[20]);
    expect(counts[0]).toBeGreaterThan(counts[12]);

    // Smooth: across the joined drops, neighbouring device pixels show the backdrop from
    // neighbouring places. A plain union (max instead of the smooth maximum) flips the normal on
    // the middle line of the neck, where each drop alone would be at its steepest, and the
    // backdrop jumps there by twice the shift at its outline, some 30 px. The lines stay inside
    // the shape: the outline itself is a jump of any glass. The bound is the steepest step a
    // single drop shows on the same line up to its outline.
    const steps = (points: Point[], values: number[]) => {
      const out: number[] = [];
      for (let index = 1; index < values.length; index++) {
        if (Number.isNaN(values[index]) || Number.isNaN(values[index - 1])) continue;
        out.push(values[index] - values[index - 1] - (points[index].x - points[index - 1].x));
      }
      return out;
    };
    const across = (bench: Box, y: number, from: number, to: number) =>
      line({ x: bench.x + from, y: bench.y + y }, { x: bench.x + to, y: bench.y + y }, dpr);
    await openGroup(page, { backdrop: 'ramp', gap: 0, smoothness, alone: 1 });
    const lone = { shot: await shoot(page), bench: await boxOf(page.getByTestId('bench')) };
    const report: string[] = [];
    for (const y of [NECK.y - 4, NECK.y - 2]) {
      // The left drop alone spans 32..104 px; at 4 px off its axis its outline is at 103.8.
      const inside = across(lone.bench, y, NECK.x - 26, NECK.x - 1);
      const single = worst(steps(inside, positions(lone.shot, inside, lone.bench, 'x')));
      report.push(`single drop at y ${y}: ${(single * dpr).toFixed(2)}`);
      for (const gap of [8, 4, 0]) {
        const { shot, bench } = await scan(gap, 'ramp');
        const through = across(bench, y, NECK.x - 26, NECK.x + 26);
        const bridge = worst(steps(through, positions(shot, through, bench, 'x')));
        report.push(`gap ${gap} at y ${y}: ${(bridge * dpr).toFixed(2)}`);
        expect(bridge, `gap ${gap}, ${NECK.y - y} px above the axis`).toBeLessThanOrEqual(single + 1 / dpr);
      }
    }
    test.info().annotations.push({ type: 'largest step between neighbouring device px, device px', description: report.join('; ') });

    // The series for the eye, over the photograph and the grid.
    for (const backdrop of ['photo', 'grid'] as const) {
      for (const gap of [48, 28, 20, 12, 4]) {
        await openGroup(page, { backdrop, gap, smoothness });
        await shoot(page);
        await save(page, `group-${backdrop}-gap${gap}-dpr${dpr}.png`, await boxOf(page.getByTestId('bench')));
      }
    }
  });
});

test('the highlight of the merged outline runs over the bridge as over the drops', async ({ playwright }) => {
  test.setTimeout(180_000);
  const dpr = 3;
  await atScale(playwright, dpr, async (page) => {
    const report: string[] = [];
    for (const lightAngle of [0, 180]) {
      await openGroup(page, { backdrop: 'plain', gap: 4, smoothness: 24, lightAngle, specular: 0.9, dispersion: 0 });
      const shot = await shoot(page);
      const bench = await boxOf(page.getByTestId('bench'));
      await save(page, `group-light${lightAngle}-gap4-dpr${dpr}.png`, bench);
      const backdrop = luminance(shot.at(bench.x + 4, bench.y + 4));
      // The brightest lift above the backdrop down a column, on the side of the outline that faces the light.
      const brightest = (x: number) => {
        let lift = 0;
        for (let y = NECK.y - 40; y <= NECK.y + 40; y += 1 / dpr) {
          if (lightAngle === 0 ? y > NECK.y : y < NECK.y) continue;
          lift = Math.max(lift, luminance(shot.at(bench.x + x, bench.y + y)) - backdrop);
        }
        return lift;
      };
      const neck = brightest(NECK.x);
      const drop = brightest(NECK.x - 2 - 36);
      report.push(`light ${lightAngle}°: neck ${neck.toFixed(0)}, middle of the left drop ${drop.toFixed(0)}`);
      // The outline of the neck faces the light as squarely as the top of a drop does.
      expect(drop, `light ${lightAngle}°, drop`).toBeGreaterThan(20);
      expect(neck, `light ${lightAngle}°, neck`).toBeGreaterThan(0.5 * drop);
    }
    await openGroup(page, { backdrop: 'plain', gap: 4, smoothness: 24, lightAngle: -45, specular: 0.9, dispersion: 0 });
    await shoot(page);
    await save(page, `group-light-45-gap4-dpr${dpr}.png`, await boxOf(page.getByTestId('bench')));
    test.info().annotations.push({ type: 'highlight above the backdrop', description: report.join('; ') });
  });
});

test('a drop of a group bends its corners as the same glass alone does, also where its radius is below its bezel', async ({
  playwright,
}) => {
  test.setTimeout(180_000);
  const dpr = 3;
  // The card: radius 28 under a bezel of 56, where the field of the corners is stretched.
  const report: string[] = [];
  for (const [axis, backdrop] of [
    ['x', 'ramp'],
    ['y', 'ramp-y'],
  ] as const) {
    const lens = await atScale(playwright, dpr, async (page) => {
      await open(page, { backdrop, figure: 'card', renderer: 'webgl', ...BARE }, 'webgl');
      return { shot: await shoot(page), glass: await boxOf(page.getByTestId('glass')), bench: await boxOf(page.getByTestId('bench')) };
    });
    const drop = await atScale(playwright, dpr, async (page) => {
      await openGroup(page, { backdrop, figure: 'card', alone: 1, specular: 0, dispersion: 0, saturation: 1 });
      return { shot: await shoot(page), glass: await boxOf(page.getByTestId('drop')), bench: await boxOf(page.getByTestId('bench')) };
    });
    expect(drop.glass).toEqual(lens.glass);
    const { glass, bench } = lens;
    const bezel = defaultBezel(glass);
    const outline = RADIUS.card * (1 - Math.SQRT1_2);
    const inward = (depth: number): Point => ({
      x: glass.x + outline + depth * Math.SQRT1_2,
      y: glass.y + outline + depth * Math.SQRT1_2,
    });
    const corner = line(inward(0.15 * bezel), inward(bezel), dpr);
    const alone = positions(lens.shot, corner, bench, axis);
    const merged = positions(drop.shot, corner, drop.bench, axis);
    const difference = alone.map((value, index) => value - merged[index]);
    report.push(`${axis}: ${(worst(difference) * dpr).toFixed(2)} device px over ${difference.filter((value) => !Number.isNaN(value)).length} readable`);
    expect(difference.filter((value) => !Number.isNaN(value)).length).toBeGreaterThan(0.3 * corner.length);
    expect(worst(difference), `${axis} corner, group against lens`).toBeLessThanOrEqual(1 / dpr);
  }
  test.info().annotations.push({ type: 'corner diagonal, group drop against the same glass alone', description: report.join('; ') });
});

test('the cost of a frame while glass moves, software rendering', { tag: '@budget' }, async ({ page, pageErrors }) => {
  test.setTimeout(120_000);
  // The renderer draws in microtasks after the frame tasks (webgl/schedule.ts): their time is the
  // script it adds to a frame (React's own microtasks are counted too). It reads the luminance in
  // a timeout after the frame; that time is counted apart.
  await page.addInitScript(() => {
    const queue = window.queueMicrotask.bind(window);
    const later = window.setTimeout.bind(window);
    const spent = { frame: 0, after: 0 };
    Object.assign(window, { spent });
    window.queueMicrotask = (callback) =>
      queue(() => {
        const started = performance.now();
        try {
          callback();
        } finally {
          spent.frame += performance.now() - started;
        }
      });
    window.setTimeout = ((callback: () => void, delay?: number) =>
      later(() => {
        const started = performance.now();
        try {
          callback();
        } finally {
          spent.after += performance.now() - started;
        }
      }, delay)) as typeof window.setTimeout;
  });
  const library = () => page.evaluate(() => (window as unknown as { spent: { frame: number; after: number } }).spent);
  const devtools = await page.context().newCDPSession(page);
  await devtools.send('Performance.enable');
  const metric = async (name: string) =>
    (await devtools.send('Performance.getMetrics')).metrics.find((entry) => entry.name === name)?.value ?? 0;

  // Moves every glass by transform on every frame, as a spring would, and records the frame times.
  const move = (seconds: number) =>
    page.evaluate(
      (duration) =>
        new Promise<number[]>((resolve) => {
          const hosts = [...document.querySelectorAll<HTMLElement>('[data-glass-renderer]')];
          const times: number[] = [];
          const start = performance.now();
          const step = (time: number) => {
            times.push(time);
            for (const host of hosts) host.style.transform = `translate(${(8 * Math.sin((time - start) / 160)).toFixed(2)}px, 0)`;
            if (time - start < duration * 1000) requestAnimationFrame(step);
            else resolve(times);
          };
          requestAnimationFrame(step);
        }),
      seconds,
    );
  const rest = (seconds: number) =>
    page.evaluate(
      (duration) =>
        new Promise<number[]>((resolve) => {
          const times: number[] = [];
          const step = (time: number) => {
            times.push(time);
            if (times.length < duration * 60) requestAnimationFrame(step);
            else resolve(times);
          };
          requestAnimationFrame(step);
        }),
      seconds,
    );
  const median = (times: number[]) => {
    const steps = times.slice(1).map((time, index) => time - times[index]).sort((a, b) => a - b);
    return steps[steps.length >> 1];
  };

  const report: string[] = [];
  const costs: number[] = [];
  for (const [scene, params, count] of [
    ['webgl', { backdrop: 'photo', figure: 'card' }, 1],
    ['webgl-ten', {}, 10],
  ] as const) {
    await page.goto(stand(scene, { ...params, lightFollowsPointer: 0 }));
    await expect(page.locator('[data-glass-renderer="webgl"]')).toHaveCount(count);
    await page.waitForTimeout(800);
    const still = median(await rest(1));
    const scriptBefore = await metric('ScriptDuration');
    const libraryBefore = await library();
    const times = await move(2);
    const script = ((await metric('ScriptDuration')) - scriptBefore) * 1000;
    const libraryAfter = await library();
    const own = libraryAfter.frame - libraryBefore.frame;
    const after = libraryAfter.after - libraryBefore.after;
    report.push(
      `${count} glass: frame at rest ${still.toFixed(1)} ms, moving ${median(times).toFixed(1)} ms ` +
        `(${times.length} frames); the renderer's script in the frame ${(own / times.length).toFixed(2)} ms a frame, ` +
        `after it (luminance) ${(after / times.length).toFixed(2)} ms a frame; ` +
        `main-thread script of the page per DevTools ${(script / times.length).toFixed(1)} ms a frame`,
    );
    costs.push(own / times.length);
  }
  test.info().annotations.push({ type: 'software rendering (SwiftShader), not a device', description: report.join('; ') });
  // The renderer's script is CPU work a device does too: the budget of the brief, 4 ms a frame.
  for (const cost of costs) expect(cost).toBeLessThan(4);
  expect(pageErrors).toEqual([]);
});
