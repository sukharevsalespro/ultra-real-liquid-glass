import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { chromiumAt, expectedRenderer, open } from './playground-helpers';

// Frames of the playground for people to look at: the phone (390 CSS px at 3 device px per CSS
// px, in a browser really running at that scale) and the laptop (1440 at 1) in Chromium, where
// the glass bends the page, and the laptop in Firefox and WebKit, where it falls back to a blur.
// The headless Firefox and WebKit of the CI image paint no backdrop-filter at all (docs/
// RESEARCH.md §3.6): their frames show the layout and the highlight, not the blur.
//
// PLAYGROUND_SHOTS=<dir> takes every frame and writes them there (docs/screens/playground).
// Without it the phone takes two frames into the test's output folder: a Chromium at DPR 3 in
// software rendering is the heaviest thing in the suite, and alongside the other workers it
// pushed a pixel test of the core past its time limit.

const PHONE: [string, Record<string, string>][] = [
  ['photo-glasses', { scene: 'photo' }],
  ['photo-compare', { scene: 'photo', mode: 'compare' }],
  ['evening-glasses', { scene: 'evening' }],
  ['video-glasses', { scene: 'video' }],
  ['article-glasses', { scene: 'article' }],
  ['interface-controls', { scene: 'interface', set: 'controls' }],
  ['gradient-controls', { scene: 'gradient', set: 'controls' }],
  ['photo-ten', { scene: 'photo', set: 'ten' }],
  ['article-panel', { scene: 'article', panel: '' }],
  ['own-empty', { scene: 'own' }],
];

const LAPTOP: [string, Record<string, string>][] = [
  ['photo-glasses', { scene: 'photo' }],
  ['article-compare', { scene: 'article', mode: 'compare' }],
  ['interface-controls', { scene: 'interface', set: 'controls' }],
  ['video-ten', { scene: 'video', set: 'ten' }],
  ['gradient-glasses', { scene: 'gradient' }],
];

const SHOTS = process.env.PLAYGROUND_SHOTS;

function target(file: string): string {
  const folder = SHOTS ? path.resolve(SHOTS) : test.info().outputPath();
  mkdirSync(folder, { recursive: true });
  return path.join(folder, file);
}

async function shoot(page: Page, name: string, params: Record<string, string>) {
  await open(page, params);
  // Maps arrive, the video plays a few frames, the fps counter fills in.
  await page.waitForTimeout(900);
  await page.screenshot({ path: target(name) });
}

test.describe('frames', () => {
  test.describe.configure({ mode: 'serial' });

  test('phone, Chromium, 390 × 844 at a real DPR 3', async ({ playwright, browserName }) => {
    test.skip(browserName !== 'chromium', 'one run is enough: this test starts its own Chromium');
    test.setTimeout(180_000);
    const { browser, page } = await chromiumAt(playwright, 390, 844, 3);
    try {
      expect(await page.evaluate(() => [innerWidth, devicePixelRatio])).toEqual([390, 3]);
      for (const [name, params] of SHOTS ? PHONE : PHONE.slice(0, 2)) {
        await shoot(page, `${name}-chromium-390x3.png`, params);
        await expect(page.getByTestId('renderer')).toHaveText(await expectedRenderer(page, 'chromium', params.scene ?? 'photo'));
      }
    } finally {
      await browser.close();
    }
  });

  test('laptop, Chromium, 1440 × 900 at DPR 1', async ({ playwright, browserName }) => {
    test.skip(browserName !== 'chromium', 'one run is enough: this test starts its own Chromium');
    test.setTimeout(180_000);
    const { browser, page } = await chromiumAt(playwright, 1440, 900, 1);
    try {
      for (const [name, params] of LAPTOP) await shoot(page, `${name}-chromium-1440x1.png`, params);
    } finally {
      await browser.close();
    }
  });

  test('laptop, Firefox and WebKit: the fallback over the DOM, WebGL over a texture where there is WebGL2', async ({ page, browserName }) => {
    test.skip(browserName === 'chromium', 'Chromium is covered above');
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    // The device presets of the projects set the ratio: 1 for Firefox, 2 for Safari.
    const dpr = await page.evaluate(() => devicePixelRatio);
    for (const [name, params] of LAPTOP.slice(0, 2)) {
      await shoot(page, `${name}-${browserName}-1440x${dpr}.png`, params);
      await expect(page.getByTestId('renderer')).toHaveText(await expectedRenderer(page, browserName, params.scene ?? 'photo'));
    }
  });
});
