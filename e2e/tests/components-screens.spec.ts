import { mkdirSync, writeFileSync } from 'node:fs';
import type { Browser, Page, PlaywrightWorkerArgs } from '@playwright/test';
import { stand } from './core-pixels';
import { expect, test } from './fixtures';

// Frames of every component over the photo and the grid, on a phone (390 × 844 CSS px at 3
// device px per CSS px) and on a laptop (1440 × 900 at 1). Chromium bends the backdrop with the
// SVG renderer; Firefox and WebKit show the fallback. With URLG_SCREENS set the frames are
// written to docs/screens/components.
//
// Chromium runs at a real device scale factor (a launch flag): under Playwright's emulation it
// hands backdrop-filter a wrong backdrop near the edge of the box.

const SCREENS = process.env.URLG_SCREENS ? new URL('../../docs/screens/components/', import.meta.url) : undefined;

// Each test starts a browser of its own and renders a dozen software backdrop filters at three
// device px per CSS px: run alongside the whole suite it slowed the frame budget test of the core
// past its limit. The checks that matter on every run live in components-a11y.spec.ts.
test.skip(!SCREENS, 'frames are taken with URLG_SCREENS=1');

const SIZES = [
  { name: '390-dpr3', width: 390, height: 844, dpr: 3 },
  { name: '1440-dpr1', width: 1440, height: 900, dpr: 1 },
] as const;

async function launch(
  playwright: PlaywrightWorkerArgs['playwright'],
  browserName: string,
  { width, height, dpr }: (typeof SIZES)[number],
): Promise<{ browser: Browser; page: Page }> {
  if (browserName === 'chromium') {
    const browser = await playwright.chromium.launch({ args: [`--force-device-scale-factor=${dpr}`, `--window-size=${width},${height}`] });
    const page = await browser.newPage({ viewport: null, deviceScaleFactor: undefined, isMobile: undefined, hasTouch: undefined });
    return { browser, page };
  }
  // Firefox and WebKit get Playwright's emulation. Headless Firefox at a real scale (the preference
  // layout.css.devPixelsPerPx) runs in a 500 × 171 CSS px window, and a viewport set by Playwright
  // brings the scale back to 1 (probe); WebKit has no such switch. Both show the fallback, which
  // has no displacement near the edge of the box to get wrong.
  const browser = await playwright[browserName === 'firefox' ? 'firefox' : 'webkit'].launch();
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: dpr });
  return { browser, page };
}

/** A screenshot once two in a row are the same: maps, filters and springs have all settled. */
async function settled(page: Page): Promise<Buffer> {
  let previous = await page.screenshot();
  for (let attempt = 0; attempt < 40; attempt++) {
    await page.waitForTimeout(150);
    const current = await page.screenshot();
    if (current.equals(previous)) return current;
    previous = current;
  }
  return previous;
}

for (const size of SIZES) {
  for (const backdrop of ['photo', 'grid'] as const) {
    test(`components over the ${backdrop} at ${size.width} px, ${size.dpr} device px per CSS px`, async ({
      playwright,
      browserName,
    }) => {
      test.setTimeout(90_000);
      const { browser, page } = await launch(playwright, browserName, size);
      const errors: string[] = [];
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.goto(stand('components', { backdrop, lightFollowsPointer: 0 }));
        expect(await page.evaluate(() => [innerWidth, devicePixelRatio])).toEqual([size.width, size.dpr]);
        const renderer = browserName === 'chromium' ? 'svg' : 'fallback';
        const glass = page.locator('[data-glass-ui][data-glass-renderer]');
        await expect(glass.first()).toBeVisible();
        for (const element of await glass.all()) await expect(element).toHaveAttribute('data-glass-renderer', renderer);
        if (renderer === 'svg') {
          await expect
            .poll(() =>
              page.evaluate(() =>
                [...document.querySelectorAll('[data-glass-lens]')].every((lens) => getComputedStyle(lens).backdropFilter.includes('url(')),
              ),
            )
            .toBe(true);
        }
        const shot = await settled(page);
        if (SCREENS) {
          mkdirSync(SCREENS, { recursive: true });
          writeFileSync(new URL(`components-${backdrop}-${browserName}-${size.name}.png`, SCREENS), shot);
        }
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    });
  }
}

test('a group over a texture: one merged outline where WebGL2 draws, every drop glass of its own elsewhere', async ({
  playwright,
  browserName,
}) => {
  test.setTimeout(60_000);
  const { browser, page } = await launch(playwright, browserName, SIZES[0]);
  try {
    await page.goto(stand('group', { lightFollowsPointer: 0 }));
    const group = page.getByTestId('group');
    const drops = group.locator('[data-glass-ui]');
    await expect(drops).toHaveCount(4);
    // Headless Firefox in the CI image finds no GL driver; Chromium and WebKit draw WebGL2 in software.
    if (await page.evaluate(() => document.createElement('canvas').getContext('webgl2') !== null)) {
      await expect(group).toHaveAttribute('data-glass-group', 'webgl');
    } else {
      for (const drop of await drops.all()) {
        await expect(drop.locator('[data-glass-backdrop]')).toHaveCount(1);
        await expect(drop).toHaveAttribute('data-glass-renderer', browserName === 'chromium' ? 'svg' : 'fallback');
      }
    }
    const shot = await settled(page);
    if (SCREENS) {
      mkdirSync(SCREENS, { recursive: true });
      writeFileSync(new URL(`group-${browserName}-390-dpr3.png`, SCREENS), shot);
    }
  } finally {
    await browser.close();
  }
});
