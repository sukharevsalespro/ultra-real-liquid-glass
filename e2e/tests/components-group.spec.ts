import type { Page } from '@playwright/test';
import { boxOf, luminance, snapshot, stand } from './core-pixels';
import { expect, test } from './fixtures';

// <GlassGroup> over a texture, where the WebGL module draws it: one context for all its drops, one
// shadow along the merged outline, the spring on every drop, and a light that lives.

declare global {
  interface Window {
    /** WebGL contexts asked of canvases in the document, by kind. */
    webglAsks: string[];
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.webglAsks = [];
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      if (/webgl/.test(kind) && this.isConnected) window.webglAsks.push(kind);
      return (getContext as (...args: unknown[]) => RenderingContext | null).call(this, kind, ...rest);
    } as typeof getContext;
  });
});

const hasWebGL2 = (page: Page) => page.evaluate(() => document.createElement('canvas').getContext('webgl2') !== null);

/** A PNG of the group's box once two in a row are the same. */
async function still(page: Page): Promise<Buffer> {
  const clip = await boxOf(page.getByTestId('group'));
  let previous = await page.screenshot({ clip });
  for (let attempt = 0; attempt < 30; attempt++) {
    await page.waitForTimeout(120);
    const current = await page.screenshot({ clip });
    if (current.equals(previous)) return current;
    previous = current;
  }
  return previous;
}

test('sixteen drops ask for one WebGL context, the group’s, and merge on it', async ({ page, pageErrors }) => {
  const warnings: string[] = [];
  page.on('console', (message) => {
    if (/too many active webgl contexts|context lost/i.test(message.text())) warnings.push(message.text());
  });
  await page.goto(stand('group16', { lightFollowsPointer: 0 }));
  const group = page.getByTestId('group');
  await expect(group.getByRole('button')).toHaveCount(16);
  const webgl2 = await hasWebGL2(page);
  if (webgl2) {
    await expect(group).toHaveAttribute('data-glass-group', 'webgl');
    await expect(group.locator('[data-glass-lens]')).toHaveCount(0);
  } else {
    // Without WebGL2 the group asks once, fails, and every drop becomes glass of its own.
    await expect(group.locator('[data-glass-lens]')).toHaveCount(16);
  }
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.webglAsks)).toEqual(['webgl2']);
  // Past 16 contexts Chromium warns and takes the oldest away, which was the group's own.
  expect(warnings).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test.describe('a live group', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(stand('group', { lightFollowsPointer: 0 }));
    test.skip(!(await hasWebGL2(page)), 'no WebGL2 in this engine here: the drops stay separate glass');
    await expect(page.getByTestId('group')).toHaveAttribute('data-glass-group', 'webgl');
  });

  test('casts one shadow from the merged outline on its canvas, and none from the drops', async ({ page }) => {
    const group = page.getByTestId('group');
    // The canvas draws the shadow itself: a CSS filter on it would blur the whole canvas layer,
    // often the whole screen, on every frame the drops move.
    expect(await group.locator(':scope > canvas').evaluate((canvas) => getComputedStyle(canvas).filter)).toBe('none');
    const shadows = await group
      .locator('[data-glass-ui]')
      .evaluateAll((drops) => drops.map((drop) => getComputedStyle(drop).boxShadow));
    expect(shadows).toEqual(['none', 'none', 'none', 'none']);

    // A strip of the backdrop 4–10 CSS px under a drop, with the shadow and without it.
    const drop = await boxOf(page.getByRole('button', { name: 'B' }));
    const strip = async () => {
      await still(page);
      const shot = await snapshot(page);
      let sum = 0;
      let count = 0;
      for (let y = drop.y + drop.height + 4; y <= drop.y + drop.height + 10; y += 1) {
        for (let x = drop.x + drop.width * 0.3; x <= drop.x + drop.width * 0.7; x += 2) {
          sum += luminance(shot.at(x, y));
          count++;
        }
      }
      return sum / count;
    };
    const shaded = await strip();
    await page.goto(stand('group', { lightFollowsPointer: 0, elevation: 0 }));
    await expect(page.getByTestId('group')).toHaveAttribute('data-glass-group', 'webgl');
    const bare = await strip();
    test.info().annotations.push({ type: 'mean level under a drop, with and without the shadow', description: `${shaded.toFixed(1)}, ${bare.toFixed(1)}` });
    expect(bare - shaded).toBeGreaterThan(2);
  });

  test('squeezes a pressed drop and redraws the merged outline with it', async ({ page }) => {
    const drop = page.getByRole('button', { name: 'B' });
    const before = await still(page);
    const box = await boxOf(drop);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    // Squeezed by 7 CSS px on the 56 px side.
    await expect.poll(() => drop.evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).a)).toBeCloseTo(1 - 7 / 56, 3);
    const pressed = await still(page);
    expect(pressed.equals(before)).toBe(false);
    await page.mouse.up();
    await expect.poll(() => drop.evaluate((element) => element.style.transform)).toBe('');
    expect((await still(page)).equals(before)).toBe(true);
  });
});

test('the light of a live group turns towards the pointer', async ({ page }) => {
  await page.goto(stand('group', { lightFollowsPointer: 1 }));
  test.skip(!(await hasWebGL2(page)), 'no WebGL2 in this engine here: the drops stay separate glass');
  const group = page.getByTestId('group');
  await expect(group).toHaveAttribute('data-glass-group', 'webgl');
  const box = await boxOf(group);
  await page.mouse.move(box.x + 2, box.y + 2);
  const fromTopLeft = await still(page);
  await page.mouse.move(box.x + box.width - 2, box.y + box.height - 2, { steps: 4 });
  const fromBottomRight = await still(page);
  expect(fromBottomRight.equals(fromTopLeft)).toBe(false);
});
