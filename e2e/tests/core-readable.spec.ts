import type { Page } from '@playwright/test';
import { contrastAroundGlyphs, stand } from './core-pixels';
import { expect, test } from './fixtures';

// Text on glass over a backdrop the WebGL renderer reads (the readability scene of the stand):
// the core picks the colour of the text and its halo from the darkest and the brightest tenth of
// what lies under each glass. Review: white text in a white halo over a dark backdrop (1.8:1),
// and a bright slice through a dark slate that the mean of the backdrop hid.

test.skip(({ browserName }) => browserName !== 'chromium', 'the pixels are checked in Chromium; WebGL itself in webgl-*.spec.ts');

const BACKDROPS = ['dark', 'light', 'grey', 'contrast', 'photo'] as const;

async function open(page: Page, params: Record<string, string | number>) {
  await page.goto(stand('readable', { lightFollowsPointer: 0, ...params }));
  const hosts = page.locator('[data-testid=bench] [data-glass-renderer]');
  await expect(hosts).toHaveCount(3);
  for (const host of await hosts.all()) await expect(host).toHaveAttribute('data-glass-renderer', 'webgl');
  await expect
    .poll(() => hosts.evaluateAll((all) => all.every((host) => (host as HTMLElement).style.getPropertyValue('--glass-text') !== '')))
    .toBe(true);
}

async function readable(page: Page, backdrop: string, params: Record<string, string> = {}) {
  await open(page, { backdrop, ...params });
  const boxes = await contrastAroundGlyphs(page, '[data-testid=bench]');
  const results = boxes.map((box) => `${box.large ? 'large' : 'body'} ${box.lowest.toFixed(2)}`);
  test.info().annotations.push({ type: `lowest contrast around the glyphs over ${backdrop}`, description: results.join('; ') });
  expect(boxes.length).toBeGreaterThanOrEqual(4);
  for (const box of boxes) {
    expect(box.glyphs).toBeGreaterThan(20);
    expect(box.lowest).toBeGreaterThanOrEqual(box.large ? 3 : 4.5);
  }
}

for (const backdrop of BACKDROPS) {
  test(`over a ${backdrop} backdrop every pixel around the glyphs keeps AA`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 420, height: 340 });
    await readable(page, backdrop);
  });

  test(`over a ${backdrop} backdrop the same at 3 device px per CSS px`, async ({ playwright }) => {
    test.setTimeout(120_000);
    // A real device scale factor, as in core-artefacts.spec.ts.
    const browser = await playwright.chromium.launch({ args: ['--force-device-scale-factor=3', '--window-size=420,340'] });
    const page = await browser.newPage({ viewport: null, deviceScaleFactor: undefined, isMobile: undefined, hasTouch: undefined });
    try {
      expect(await page.evaluate(() => devicePixelRatio)).toBe(3);
      await readable(page, backdrop);
    } finally {
      await browser.close();
    }
  });
}

test('the text takes the colour of the choice, and the halo the opposite colour', async ({ page }) => {
  const state = () =>
    page.locator('[data-testid=bench] .readable-pill').evaluate((host) => {
      const style = getComputedStyle(host);
      return { text: host.style.getPropertyValue('--glass-text'), colour: style.color, shadow: style.textShadow };
    });

  // White on the slate, which needs no halo at all.
  await open(page, { backdrop: 'dark' });
  expect(await state()).toEqual({ text: '#fff', colour: 'rgb(255, 255, 255)', shadow: 'none' });
  // Dark on paper.
  await open(page, { backdrop: 'light' });
  expect(await state()).toEqual({ text: '#111', colour: 'rgb(17, 17, 17)', shadow: 'none' });
  // The slice through the slate: dark text, which needs a weaker veil over the slate than white
  // text over the slice, in a white halo.
  await open(page, { backdrop: 'contrast' });
  const slice = await state();
  expect(slice.text).toBe('#111');
  expect(slice.colour).toBe('rgb(17, 17, 17)');
  expect(slice.shadow).toMatch(/rgba?\(255, 255, 255/);
  expect(slice.shadow).not.toMatch(/rgba?\(0, 0, 0/);
});

test('a colour the page sets stays, and the halo is sized for it', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 420, height: 340 });
  // Near-black text over the slate: the core would have chosen white.
  await open(page, { backdrop: 'dark', ink: '#10131a' });
  const host = page.locator('[data-testid=bench] .readable-pill');
  await expect(host).toHaveCSS('color', 'rgb(16, 19, 26)');
  await expect(host).toHaveCSS('text-shadow', /rgba?\(255, 255, 255/);
  await readable(page, 'dark', { ink: '#10131a' });
});

test('minTint 0 removes the halo over a measured backdrop too', async ({ page }) => {
  await open(page, { backdrop: 'contrast', minTint: 0 });
  for (const host of await page.locator('[data-testid=bench] [data-glass-renderer]').all()) {
    await expect(host).toHaveCSS('text-shadow', 'none');
  }
});
