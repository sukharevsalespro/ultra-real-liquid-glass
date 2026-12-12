import { mkdirSync, writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { boxOf, stand } from './core-pixels';
import { expect, test } from './fixtures';

// The spring of a glass button frame by frame, read from its inline transform on every animation
// frame: a press squeezes it past its depth and back, a release bounces it past rest and rings
// down, and then the library stops asking for frames. Same in all three engines.

declare global {
  interface Window {
    /** requestAnimationFrame as the page found it; the sampler uses it so as not to count itself. */
    rawFrame: typeof requestAnimationFrame;
    /** Frames requested by the page, the library included. */
    frameRequests: number;
    samples: [time: number, transform: string][];
    sampling: boolean;
    marks: Record<string, number>;
  }
}

/** Where the frame series go when URLG_SCREENS is set (docs/screens/components). */
const SCREENS = process.env.URLG_SCREENS ? new URL('../../docs/screens/components/', import.meta.url) : undefined;
const DEPTH = 1 - 7 / 168;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const raw = window.requestAnimationFrame.bind(window);
    window.rawFrame = raw;
    window.frameRequests = 0;
    window.requestAnimationFrame = (callback) => {
      window.frameRequests++;
      return raw(callback);
    };
  });
});

async function ready(page: Page) {
  await page.goto(stand('spring', { lightFollowsPointer: 0 }));
  const button = page.getByTestId('spring');
  await expect(button.locator('[data-glass-light]')).toBeAttached();
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const element = document.querySelector<HTMLElement>('[data-testid="spring"]');
    if (!element) throw new Error('no spring');
    window.samples = [];
    window.marks = {};
    window.sampling = true;
    for (const type of ['pointerdown', 'pointerup']) {
      addEventListener(type, (event) => (window.marks[type] = event.timeStamp), { capture: true });
    }
    const step = (time: number) => {
      window.samples.push([time, element.style.transform]);
      if (window.sampling) window.rawFrame(step);
    };
    window.rawFrame(step);
  });
  return boxOf(button);
}

async function stop(page: Page) {
  return page.evaluate(() => {
    window.sampling = false;
    return { samples: window.samples, marks: window.marks };
  });
}

/** Scale along x and y of the spring's `matrix(a, b, c, d, 0, 0)`; 1 at rest (no transform). */
function scale(transform: string) {
  const match = /matrix\(([^)]+)\)/.exec(transform);
  if (!match) return { x: 1, y: 1 };
  const [a, , , d] = match[1].split(',').map(Number);
  return { x: a, y: d };
}

test('a press squeezes with a bounce, a release rings down to rest, and the frames stop', async ({ page, browserName }) => {
  const box = await ready(page);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  // Held long enough that the last frame before the release shows the settled depth even when a
  // loaded machine skips frames (the overshoot decays as e^(−8 t)).
  await page.waitForTimeout(1200);
  await page.mouse.up();
  await page.waitForTimeout(1300);
  const { samples, marks } = await stop(page);

  const series = samples.map(([time, transform]) => ({ t: Math.round(time - marks.pointerdown), x: scale(transform).x, transform }));
  const pressed = series.filter(({ t }) => t >= 0 && t <= marks.pointerup - marks.pointerdown);
  const released = series.filter(({ t }) => t > marks.pointerup - marks.pointerdown);
  test.info().annotations.push({
    type: 'scale along x by frame, ms from the press',
    description: series
      .filter(({ t }) => t >= -20)
      .map(({ t, x }) => `${t}:${x.toFixed(4)}`)
      .join(' '),
  });
  if (SCREENS) {
    mkdirSync(SCREENS, { recursive: true });
    writeFileSync(new URL(`spring-press-release-${browserName}.json`, SCREENS), JSON.stringify({ marks, series }, null, 1));
  }

  // Squeezed 7 CSS px on the 168 px side: past that depth first, then settled at it.
  expect(Math.min(...pressed.map(({ x }) => x))).toBeLessThan(DEPTH - 0.004);
  expect(pressed[pressed.length - 1].x).toBeCloseTo(DEPTH, 3);
  // Released: past rest the other way, then at rest with the transform gone within a second.
  expect(Math.max(...released.map(({ x }) => x))).toBeGreaterThan(1.004);
  const rest = released.findIndex(({ transform }) => transform === '');
  expect(rest).toBeGreaterThan(0);
  expect(released[rest].t - (marks.pointerup - marks.pointerdown)).toBeLessThan(1000);
  expect(released.slice(rest).every(({ transform }) => transform === '')).toBe(true);

  // At rest the library asks for no more frames.
  const before = await page.evaluate(() => window.frameRequests);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.frameRequests)).toBe(before);
});

test('a fast drag stretches the glass along the drag, and it settles after', async ({ page }) => {
  const box = await ready(page);
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  // One step a frame: steps sent back to back can all land in one frame of a loaded WebKit,
  // and then no frame ever shows the glass moving. The drag is fast by the clock, 1200 px a
  // second for a third of a second, which is 20 px a frame at 60 frames a second: counted as
  // eight steps of 20 px, a slow frame made a slow drag, and next to the WebGL tests of the other
  // workers (a WebKit frame of 40 ms and more is 500 px a second) the stretch stayed under the
  // 2 % looked for below, so the test measured the load and not the spring (7 runs of 10 failed
  // under such a load, 08.12.2026).
  const [speed, travel] = [1.2, 400];
  const started = Date.now();
  for (let travelled = 0; travelled < travel; ) {
    await page.evaluate(() => new Promise(requestAnimationFrame));
    travelled = Math.min(travel, Math.max(travelled + 1, speed * (Date.now() - started)));
    await page.mouse.move(x + travelled, y);
  }
  await page.waitForTimeout(100);
  await page.mouse.up();
  await page.waitForTimeout(1300);
  const { samples } = await stop(page);
  const stretched = samples.map(([, transform]) => scale(transform)).filter(({ x: along, y: across }) => along > across + 0.02);
  test.info().annotations.push({ type: 'frames stretched along x by more than 2 %', description: String(stretched.length) });
  expect(stretched.length).toBeGreaterThan(0);
  // Within the limit: 12 CSS px out on the long side at most, with the spring's swing past it.
  expect(Math.max(...samples.map(([, transform]) => scale(transform).x))).toBeLessThan(1 + (1.3 * 12) / 168);
  expect(samples[samples.length - 1][1]).toBe('');
});

test('a drag that selects the text of a panel leaves the panel still', async ({ page }) => {
  await page.goto(stand('components', { backdrop: 'grid', lightFollowsPointer: 0 }));
  const panel = page.getByTestId('panel');
  const figure = await boxOf(panel.getByText('1.50'));
  await page.mouse.move(figure.x + 4, figure.y + figure.height / 2);
  await page.mouse.down();
  await page.mouse.move(figure.x + figure.width + 40, figure.y + figure.height / 2, { steps: 8 });
  // Chromium and Firefox select the figure; WebKit extends the selection over the line above it.
  const selected = await page.evaluate(() => {
    const selection = getSelection();
    const pane = document.querySelector('[data-testid="panel"]');
    return Boolean(selection && !selection.isCollapsed && pane?.contains(selection.anchorNode));
  });
  expect(selected).toBe(true);
  // Still held: the glass has stood down and come to rest.
  await expect.poll(() => panel.evaluate((element) => element.style.transform), { timeout: 3000 }).toBe('');
  await page.mouse.up();
});

test('Space squeezes the switch as a press does, and the release toggles it', async ({ page }) => {
  await page.goto(stand('components', { backdrop: 'grid', lightFollowsPointer: 0 }));
  const toggle = page.getByRole('switch', { name: 'Light follows the pointer' });
  const track = page.locator('[data-glass-ui="switch"]').filter({ has: toggle });
  await toggle.focus();
  await page.keyboard.down(' ');
  await expect.poll(async () => scale(await track.evaluate((element) => element.style.transform)).x).toBeLessThan(0.95);
  await page.keyboard.up(' ');
  await expect(toggle).not.toBeChecked();
  await expect.poll(() => track.evaluate((element) => element.style.transform)).toBe('');
});

test('a key press that Tab takes elsewhere lets the button go, and the pointer presses it again', async ({ page }) => {
  await page.goto(stand('components', { backdrop: 'grid', lightFollowsPointer: 0 }));
  const button = page.getByRole('button', { name: 'Continue' });
  const transform = () => button.evaluate((element) => element.style.transform);
  await button.focus();
  await page.keyboard.down(' ');
  await expect.poll(async () => scale(await transform()).x).toBeLessThan(1);
  await page.keyboard.press('Tab');
  await page.keyboard.up(' ');
  await expect.poll(transform).toBe('');
  const box = await boxOf(button);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect.poll(async () => scale(await transform()).x).toBeLessThan(1);
  await page.mouse.up();
  await expect.poll(transform).toBe('');
});

test('under reduced motion a press moves nothing and asks for no frames', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const box = await ready(page);
  const before = await page.evaluate(() => window.frameRequests);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(300);
  await page.mouse.up();
  await page.waitForTimeout(200);
  const { samples } = await stop(page);
  expect(samples.every(([, transform]) => transform === '')).toBe(true);
  expect(await page.evaluate(() => window.frameRequests)).toBe(before);
});
