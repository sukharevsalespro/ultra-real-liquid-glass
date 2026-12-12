import { readFileSync, readdirSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { asked, boxOf, contrastAroundGlyphs, defaultBezel, dilate, luminance, shoot, spread, stand } from './core-pixels';
import type { Box, Shot } from './core-pixels';
import { expect, test } from './fixtures';

// Regressions found in review of the SVG renderer: colour garbage, unblurred frost, unreadable
// text, development code in production, and the filter's home inside a shadow root.

test.skip(
  ({ browserName }) => browserName !== 'chromium',
  'only Chromium applies url() in backdrop-filter',
);

/**
 * `auto`, the default, builds the light filter (one pass over a map of 1 map px per CSS px);
 * `high` the full one, with the softened squeeze and the colour fringe these regressions were
 * found in. Both are held to the same numbers.
 */
const QUALITIES = ['auto', 'high'] as const;

async function ready(page: Page, url: string) {
  await page.goto(url);
  await expect(page.locator('[data-glass-lens]').first()).toHaveCSS('backdrop-filter', /url\(/);
  await expect(page.locator('[data-glass-light]').first()).toBeAttached();
}

/** Device pixels of a box, row by row, with their position in CSS px inside the box. */
function* pixelsOf(shot: Shot, box: Box) {
  for (let row = Math.ceil(box.y * shot.dpr); row < (box.y + box.height) * shot.dpr; row++) {
    for (let column = Math.ceil(box.x * shot.dpr); column < (box.x + box.width) * shot.dpr; column++) {
      yield { row, column, x: (column + 0.5) / shot.dpr - box.x, y: (row + 0.5) / shot.dpr - box.y };
    }
  }
}

/** Longest horizontal or vertical run of saturated device pixels in a box, in CSS px, and their number. */
function saturatedRuns(shot: Shot, box: Box) {
  const saturated = (column: number, row: number) => spread(shot.pixel(column, row)) >= 48;
  const [left, top] = [Math.ceil(box.x * shot.dpr), Math.ceil(box.y * shot.dpr)];
  const [right, bottom] = [Math.floor((box.x + box.width) * shot.dpr), Math.floor((box.y + box.height) * shot.dpr)];
  let longest = 0;
  let count = 0;
  for (let row = top; row < bottom; row++) {
    let run = 0;
    for (let column = left; column < right; column++) {
      run = saturated(column, row) ? run + 1 : 0;
      if (run === 1) count++;
      longest = Math.max(longest, run);
    }
  }
  for (let column = left; column < right; column++) {
    let run = 0;
    for (let row = top; row < bottom; row++) {
      run = saturated(column, row) ? run + 1 : 0;
      longest = Math.max(longest, run);
    }
  }
  let pixels = 0;
  for (const { column, row } of pixelsOf(shot, box)) if (saturated(column, row)) pixels++;
  return { longest: longest / shot.dpr, pixels, starts: count };
}

for (const dpr of [1, 3]) {
  for (const quality of QUALITIES) {
    test.describe(`colour at ${dpr} device px per CSS px, with the default optics, quality ${quality}`, () => {
      test.use({ deviceScaleFactor: dpr });

      // Stripes of 4 px black and white are the hardest case for a fringe: at DPR 1 the previous
      // filter left 282 saturated pixels in runs up to 52 CSS px along the sides (review).
      for (const scene of ['text', 'grid', 'stripes'] as const) {
        test(`over ${scene}, no run of saturated pixels: no single-colour copy and no coloured hairline`, async ({
          page,
        }) => {
          await ready(page, stand(scene, { figure: 'card', ...asked(quality), lightFollowsPointer: 0 }));
          const glass = await boxOf(page.getByTestId('glass'));
          const runs = saturatedRuns(await shoot(page), glass);
          test.info().annotations.push({
            type: 'saturated pixels (channel spread ≥ 48)',
            description: `${runs.pixels} pixels, longest run ${runs.longest.toFixed(2)} CSS px`,
          });
          // Review of the previous filter: runs of 5.7–19 CSS px, 198–4285 pixels.
          expect(runs.longest).toBeLessThanOrEqual(1);
          expect(runs.pixels).toBeLessThan(40 * dpr * dpr);
        });
      }

      test('along a straight side over the grid, hardly a saturated pixel', async ({ page }) => {
        await ready(page, stand('grid', { figure: 'card', ...asked(quality), lightFollowsPointer: 0 }));
        const shot = await shoot(page);
        const glass = await boxOf(page.getByTestId('glass'));
        const bezel = defaultBezel(glass);
        let all = 0;
        let saturated = 0;
        for (const { column, row, x, y } of pixelsOf(shot, glass)) {
          if (x < 0.3 * glass.width || x > 0.7 * glass.width || y > 0.5 * bezel) continue;
          const colour = shot.pixel(column, row);
          all++;
          if (spread(colour) >= 48 && spread(colour) / Math.max(...colour) > 0.6) saturated++;
        }
        test.info().annotations.push({ type: 'saturated share', description: `${saturated} of ${all}` });
        expect(saturated / all).toBeLessThanOrEqual(0.02);
      });
    });
  }
}

test.describe('lines crossing the rim at a right angle', () => {
  test.use({ deviceScaleFactor: 3 });

  for (const quality of QUALITIES) {
    test(`stay whole lines: the squeezed and the folded parts are blurred across the rim only, quality ${quality}`, async ({ page }) => {
      await ready(page, stand('grid', { figure: 'card', ...asked(quality), lightFollowsPointer: 0 }));
      const shot = await shoot(page);
      const glass = await boxOf(page.getByTestId('glass'));
      const bench = await boxOf(page.getByTestId('bench'));
      // The vertical lines of the grid over the straight part of the top side. The rim moves the
      // backdrop straight down there, so each line stays where it is, all the way through.
      // Near the corners the normal of the field turns a little (by up to 7° where the arc begins,
      // see field.ts), so a line may lean by a few px there: it is looked for within 4 px.
      let worst = 0;
      for (let line = bench.x + 120; line <= bench.x + 240; line += 20) {
        for (let depth = 0.5; depth <= 14; depth += 1 / 3) {
          let darkest = 255;
          for (let x = line - 4; x <= line + 5; x += 1 / 3) darkest = Math.min(darkest, luminance(shot.at(x, glass.y + depth)));
          worst = Math.max(worst, darkest);
        }
      }
      test.info().annotations.push({ type: 'lightest point of a grid line in the top rim', description: worst.toFixed(1) });
      // The lines are 39 and the paper 240. Blurred in all directions, the lines fell apart into
      // dots of about 150 in the squeezed and folded bands (review).
      expect(worst).toBeLessThan(100);
    });
  }
});

for (const quality of QUALITIES) {
  test(`the fold of the rim over the grid is a clean magnified line at 3 device px per CSS px, not a striped grey band, quality ${quality}`, async ({
    playwright,
  }) => {
    // Review: blurred before the bend, the line of the grid magnified at the fold of the top rim
    // spread into a grey band whose middle went up and down between rows (186, 166, 182, 173, 180,
    // 180, 173, 182 down a column), where the 8-bit shift steps; WebGL there shows a dark line, a
    // light middle and the dark mirror of the line: three turns down a column.
    const browser = await playwright.chromium.launch({ args: ['--force-device-scale-factor=3', '--window-size=420,380'] });
    const page = await browser.newPage({ viewport: null, deviceScaleFactor: undefined, isMobile: undefined, hasTouch: undefined });
    try {
      await ready(page, stand('grid', { figure: 'card', ...asked(quality), lightFollowsPointer: 0, minTint: 0 }));
      const shot = await shoot(page);
      const glass = await boxOf(page.getByTestId('glass'));
      const turns: number[] = [];
      // Between the vertical lines of the grid, over the straight part of the top side.
      for (const x of [90, 110, 130, 150, 170, 190]) {
        const column: number[] = [];
        for (let depth = 0; depth < 20; depth += 1 / 3) column.push(luminance(shot.at(glass.x + x, glass.y + depth)));
        // Local extremes that stand out by 4 levels or more.
        let count = 0;
        let direction = 0;
        let anchor = column[0];
        for (const value of column) {
          const step = value - anchor;
          if (Math.abs(step) < 4) continue;
          if (direction !== 0 && Math.sign(step) !== direction) count++;
          direction = Math.sign(step);
          anchor = value;
        }
        turns.push(count);
      }
      test.info().annotations.push({ type: 'turns down a column through the fold', description: turns.join(', ') });
      for (const count of turns) expect(count).toBeLessThanOrEqual(3);
    } finally {
      await browser.close();
    }
  });
}

for (const quality of QUALITIES) {
  test(`no dark frame inside the outline of a card over the grid at 1 device px per CSS px, quality ${quality}`, async ({ page }) => {
    // Review: the first two device pixels inside each side of the gallery's grid card were 191–205
    // against paper of 237 along all four sides, which read as a border. The copy blurred before
    // the bend took in the backdrop past the outline; the blur after the bend does not.
    await page.setViewportSize({ width: 1440, height: 900 });
    await ready(page, stand('gallery', { ...asked(quality), lightFollowsPointer: 0, minTint: 0 }));
    const shot = await shoot(page);
    const card = await page.locator('.gallery-cell').nth(1).locator('[data-glass-renderer]').nth(2).boundingBox();
    if (!card) throw new Error('no card');
    const sides: Record<string, number> = {};
    for (const along of [0.3, 0.7]) {
      for (const depth of [1, 2]) {
        const inner = {
          left: shot.at(card.x + depth + 0.5, card.y + along * card.height),
          right: shot.at(card.x + card.width - depth - 0.5, card.y + along * card.height),
          top: shot.at(card.x + along * card.width, card.y + depth + 0.5),
          bottom: shot.at(card.x + along * card.width, card.y + card.height - depth - 0.5),
        };
        for (const [side, colour] of Object.entries(inner)) sides[side] = Math.min(sides[side] ?? 255, luminance(colour));
      }
    }
    test.info().annotations.push({ type: 'darkest pixel 1–2 px inside each side', description: JSON.stringify(sides) });
    for (const value of Object.values(sides)) expect(value).toBeGreaterThan(225);
  });
}

for (const dpr of [1, 2, 3]) {
  for (const quality of QUALITIES) {
    test(`frosted glass is evenly blurred all the way to the outline at ${dpr} device px per CSS px, quality ${quality}`, async ({
      playwright,
    }) => {
      // A real device scale factor rather than Playwright's emulation of one: under emulation
      // Chromium hands backdrop-filter the wrong backdrop near the bottom of the box, unblurred
      // stripes that a real screen never shows (probe: deviation 25–43 emulated, 0.7 real, DPR 3).
      const browser = await playwright.chromium.launch({
        args: [`--force-device-scale-factor=${dpr}`, '--window-size=420,380'],
      });
      // No emulation at all: the runner's device options (a scale factor of 1) are cleared.
      const page = await browser.newPage({ viewport: null, deviceScaleFactor: undefined, isMobile: undefined, hasTouch: undefined });
      await ready(page, stand('stripes', { figure: 'card', preset: 'frosted', ...asked(quality), lightFollowsPointer: 0 }));
      expect(await page.evaluate(() => devicePixelRatio)).toBe(dpr);
      const shot = await shoot(page);
      const glass = await boxOf(page.getByTestId('glass'));
      await browser.close();

      const deviation = (values: number[]) => {
        const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
        return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
      };
      // The stripes run vertically: across a row, and down a column, a blurred picture is flat.
      let worst = 0;
      for (const share of [0.03, 0.08, 0.15, 0.85, 0.92, 0.97]) {
        const row: number[] = [];
        for (let x = glass.x + 0.25 * glass.width; x < glass.x + 0.75 * glass.width; x += 1 / dpr) {
          row.push(luminance(shot.at(x, glass.y + share * glass.height)));
        }
        const column: number[] = [];
        for (let y = glass.y + 0.3 * glass.height; y < glass.y + 0.7 * glass.height; y += 1 / dpr) {
          column.push(luminance(shot.at(glass.x + share * glass.width, y)));
        }
        worst = Math.max(worst, deviation(row), deviation(column));
      }
      test.info().annotations.push({ type: 'worst deviation across the rim', description: worst.toFixed(2) });
      // Review of the CSS blur in front of the filter: up to 44 at the bottom and right rims.
      expect(worst).toBeLessThanOrEqual(2);
    });
  }
}

for (const quality of QUALITIES) {
  test(`text on the glass keeps WCAG AA contrast against every pixel around its glyphs, quality ${quality}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gallery(page, quality);
  });

  test(`the same at 3 device px per CSS px, as on a phone, quality ${quality}`, async ({ playwright }) => {
    // A real device scale factor: under Playwright's emulation of one, Chromium hands the concave
    // cell (a lens larger than its outline) another backdrop near the top of its rim (probe, the
    // label of that cell with the same halo: 4.0:1 emulated, 7.5:1 at a real scale factor).
    const browser = await playwright.chromium.launch({ args: ['--force-device-scale-factor=3', '--window-size=1440,900'] });
    const page = await browser.newPage({ viewport: null, deviceScaleFactor: undefined, isMobile: undefined, hasTouch: undefined });
    try {
      expect(await page.evaluate(() => devicePixelRatio)).toBe(3);
      await gallery(page, quality);
    } finally {
      await browser.close();
    }
  });
}

async function gallery(page: Page, quality: (typeof QUALITIES)[number]) {
  // The glass stays clear and each glyph gets a halo. A halo wide enough to fill the inner details
  // of the letters counts as their background (WCAG 2.2, Understanding SC 1.4.3), so the pixels
  // that have to contrast with the text are those within 1 CSS px of a glyph, its counters
  // included, over the backdrop as the glass shows it.
  test.setTimeout(120_000);
  await ready(page, stand('gallery', { ...asked(quality), lightFollowsPointer: 0 }));
  const boxes = await contrastAroundGlyphs(page, '.gallery-cell');
  const results: string[] = [];
  const failures: string[] = [];
  for (const box of boxes) {
    // Stripes are a test pattern of pure black and white, not one of the demo backdrops.
    if (box.caption.startsWith('stripes')) continue;
    const required = box.large ? 3 : 4.5;
    results.push(`${box.caption} ${box.large ? 'large' : 'body'} ${box.lowest.toFixed(2)}`);
    if (box.glyphs < 20) failures.push(`${box.caption}: no glyphs found`);
    if (box.lowest < required) failures.push(`${box.caption}: ${box.lowest.toFixed(2)} < ${required}`);
  }
  test.info().annotations.push({ type: 'lowest contrast around the glyphs, per text box', description: results.join('; ') });
  expect(boxes.length).toBeGreaterThan(20);
  expect(failures).toEqual([]);
}

test.describe('the halo behind text', () => {
  test.use({ deviceScaleFactor: 3 });

  test('fades out from the glyphs with no hard edge, around dark text and around light', async ({ page }) => {
    // Six settled shots at DPR 3 on software graphics: about 21 s alone, more next to other workers.
    test.setTimeout(90_000);
    // Review: a stroke of 3 px at 0.6 under each glyph ended 1.5 px out in a hard line, and white
    // text on the photo sat in a dark outline like a subtitle. The halo is measured by its opacity
    // over flat grey, with the text itself made transparent: from one device pixel to the next it
    // may fall gradually, but not by a step. That stroke fell by 0.62 in one device pixel, and the
    // faint stroke under a 3 px glow that followed it by 0.32 and 0.16 (second review: still a
    // sticker). The white halo keeps a stronger stroke than the black one (surface.ts): on a light
    // backdrop it hardly shows, while a dark rim over a picture reads as an outline.
    const label = 'Refraction 1.50';
    const largestStep = { light: 0.3, dark: 0.14 };
    for (const theme of ['light', 'dark'] as const) {
      const params = { figure: 'card', label, theme, lightFollowsPointer: 0, elevation: 0 };
      await ready(page, stand('flat', params));
      const colour = await page.addStyleTag({ content: '.bench-glass { color: transparent !important; }' });
      const halo = await shoot(page);
      await page.evaluate(() => {
        location.hash = 'minTint=0';
      });
      await expect(page.getByTestId('glass')).toHaveCSS('text-shadow', 'none');
      const bare = await shoot(page);
      await colour.evaluate((style) => {
        style.textContent = '.bench-glass { color: rgb(255, 0, 255) !important; }';
      });
      const marked = await shoot(page);

      const glass = await boxOf(page.getByTestId('glass'));
      const [left, top] = [Math.ceil(glass.x * 3), Math.ceil(glass.y * 3)];
      const [width, height] = [Math.floor(glass.width * 3) - 1, Math.floor(glass.height * 3) - 1];
      const at = (index: number) => [left + (index % width), top + Math.floor(index / width)] as const;
      const glyphs = new Uint8Array(width * height);
      const opacity = new Float32Array(width * height);
      for (let index = 0; index < glyphs.length; index++) {
        const [column, row] = at(index);
        const [red, green, blue] = marked.pixel(column, row);
        glyphs[index] = (red + blue) / 2 - green > 120 ? 1 : 0;
        const under = luminance(bare.pixel(column, row));
        const over = luminance(halo.pixel(column, row));
        opacity[index] = theme === 'light' ? (over - under) / (255 - under) : (under - over) / under;
      }
      // The glyphs' own antialiased edge is not the halo's.
      const edge = dilate(glyphs, width, height, 1);
      const ring = dilate(glyphs, width, height, 3);
      let step = 0;
      const around: number[] = [];
      for (let index = 0; index < glyphs.length; index++) {
        if (edge[index]) continue;
        if (ring[index]) around.push(opacity[index]);
        const right = index % width < width - 1 ? index + 1 : -1;
        for (const next of [right, index + width]) {
          if (next >= 0 && next < glyphs.length && !edge[next]) step = Math.max(step, Math.abs(opacity[index] - opacity[next]));
        }
      }
      around.sort((a, b) => a - b);
      const median = around[around.length >> 1];
      test.info().annotations.push({
        type: `halo, ${theme} theme`,
        description: `opacity within 1 CSS px of the glyphs ${median.toFixed(2)} (median), largest step between neighbouring device pixels ${step.toFixed(2)}`,
      });
      expect(around.length).toBeGreaterThan(500);
      expect(median).toBeGreaterThan(0.3);
      expect(step).toBeLessThan(largestStep[theme]);
    }
  });
});

test('glass without text stays clear: its middle is the backdrop, not a veil', async ({ page }) => {
  // Review of the scrim: 0.5 white over the whole middle turned grey 128 into 194.
  for (const theme of ['light', 'dark']) {
    await ready(page, stand('flat', { figure: 'card', theme, lightFollowsPointer: 0, elevation: 0 }));
    const shot = await shoot(page);
    const glass = await boxOf(page.getByTestId('glass'));
    const middle = luminance(shot.at(glass.x + glass.width / 2, glass.y + glass.height / 2));
    // Grey 128 under a tint of 4 % white.
    expect(Math.abs(middle - 133)).toBeLessThanOrEqual(2);
  }
});

test('the build leaves NODE_ENV to the application, so development warnings stay out of production', async ({
  page,
}) => {
  const dist = new URL('../../packages/ultra-real-liquid-glass/dist/', import.meta.url);
  const code = readdirSync(dist)
    .filter((name) => name.endsWith('.js'))
    .map((name) => readFileSync(new URL(name, dist), 'utf8'))
    .join('\n');
  expect(code).toContain('process.env.NODE_ENV');
  expect(code).not.toMatch(/if \((false|true)\)/);

  // The playground is a production build: a thickness far over the budget at DPR 3 says nothing.
  const warnings: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'warning') warnings.push(message.text());
  });
  await page.setViewportSize({ width: 420, height: 380 });
  await ready(page, stand('flat', { figure: 'card', thickness: 70, dispersion: 0.8 }));
  expect(warnings.filter((text) => text.includes('ultra-real-liquid-glass'))).toEqual([]);
});

// Line and band for the highlight, the displacement map and, for the full filter of `high` only,
// the weights of the softened squeeze and the fringe.
for (const [quality, maps] of [
  ['auto', 3],
  ['high', 4],
] as const) {
  test(`maps come from the worker, and their URLs are revoked once no glass uses them, quality ${quality}`, async ({ page }) => {
    await page.addInitScript(() => {
      const counters = { workers: 0, posted: 0, received: 0, created: 0, revoked: 0 };
      Object.assign(window, { counters });
      window.Worker = new Proxy(window.Worker, {
        construct(target, args) {
          counters.workers++;
          const worker = Reflect.construct(target, args) as Worker;
          worker.addEventListener('message', () => counters.received++);
          return worker;
        },
      });
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
        counters.posted++;
        return (post as (...rest: unknown[]) => void).apply(this, args);
      };
      const create = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (object) => {
        counters.created++;
        return create(object);
      };
      const revoke = URL.revokeObjectURL.bind(URL);
      URL.revokeObjectURL = (url) => {
        counters.revoked++;
        revoke(url);
      };
    });
    const counters = () =>
      page.evaluate(() => (window as unknown as { counters: Record<string, number> }).counters);
    await ready(page, stand('grid', { figure: 'card', ...asked(quality), lightFollowsPointer: 0 }));

    const first = await counters();
    expect(first.workers).toBe(1);
    expect(first.posted).toBeGreaterThanOrEqual(maps);
    expect(first.received).toBe(first.posted);
    // The filter itself reads the displacement map and, at `high`, the weights.
    await expect(page.locator('svg > filter feImage')).toHaveCount(maps - 2);

    const filterId = () =>
      page.locator('[data-glass-lens]').evaluate((lens) => /urlg-\d+/.exec(getComputedStyle(lens).backdropFilter)?.[0]);
    for (let radius = 10; radius < 50; radius++) {
      const before = await filterId();
      await page.evaluate((value) => {
        location.hash = `radius=${value}`;
      }, radius);
      await expect.poll(filterId).not.toBe(before);
    }
    const last = await counters();
    test.info().annotations.push({ type: 'counters', description: JSON.stringify(last) });
    expect(last.workers).toBe(1);
    expect(last.received).toBe(last.posted);
    // Forty sets of maps were made on the way.
    expect(last.revoked).toBeGreaterThan(25 * maps);
    // At most the 32 idle maps kept for reuse, those in use and the worker's own script.
    expect(last.created - last.revoked).toBeLessThanOrEqual(32 + maps + 1);
  });
}

test('refracts inside a shadow root, with the filter in that root', async ({ page }) => {
  const rim = async (thickness?: number) => {
    await ready(page, stand('shadow', { lightFollowsPointer: 0, minTint: 0, ...(thickness === undefined ? {} : { thickness }) }));
    await expect(page.getByTestId('glass')).toHaveAttribute('data-glass-renderer', 'svg');
    const shot = await shoot(page);
    const glass = await boxOf(page.getByTestId('glass'));
    return Array.from({ length: 40 }, (_, step) => shot.at(glass.x + 1 + step * 0.5, glass.y + glass.height / 2));
  };
  const bent = await rim();
  const placement = await page.evaluate(() => {
    const root = document.querySelector('[data-testid="bench"]')?.shadowRoot;
    return { inRoot: root?.querySelectorAll('filter').length, inDocument: document.querySelectorAll('filter').length };
  });
  expect(placement).toEqual({ inRoot: 1, inDocument: 0 });

  const flat = await rim(0);
  const differing = bent.filter((colour, index) => colour.some((value, channel) => Math.abs(value - flat[index][channel]) > 40));
  expect(differing.length).toBeGreaterThan(10);
});
