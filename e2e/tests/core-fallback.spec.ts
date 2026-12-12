import { boxOf, luminance, shoot, stand } from './core-pixels';
import { expect, test } from './fixtures';

// Firefox and Safari do not apply url() in backdrop-filter, so the glass there is the fallback:
// blur and saturation, the same highlight, the same shadow, and no imitation of refraction.
// The blur itself is checked through computed style only: the headless Firefox and WebKit of
// the CI image do not paint backdrop-filter at all (docs/RESEARCH.md §3.6).

test.skip(({ browserName }) => browserName === 'chromium', 'Chromium uses the SVG renderer');

test('uses the fallback renderer and never hands url() to backdrop-filter', async ({ page, pageErrors }) => {
  await page.goto(stand('grid', { figure: 'card', frost: 4 }));
  const glass = page.getByTestId('glass');
  await expect(glass).toHaveAttribute('data-glass-renderer', 'fallback');
  await expect(page.locator('[data-glass-light]')).toHaveCount(1);

  const filters = await page.locator('[data-glass-lens]').evaluate((lens) => {
    const style = getComputedStyle(lens);
    return [style.backdropFilter, style.getPropertyValue('-webkit-backdrop-filter')].join(' | ');
  });
  expect(filters).toContain('blur(8px) saturate(1.2)');
  expect(filters).not.toContain('url(');
  await expect(page.locator('filter')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('lays the layers exactly over the element, whatever its position', async ({ page }) => {
  await page.goto(stand('gallery'));
  await expect(page.locator('[data-glass-light]').first()).toBeAttached();

  // The gallery glasses are statically positioned grid items; the layers find them anyway.
  const offsets = await page.locator('[data-glass-renderer]').evaluateAll((hosts) =>
    hosts.map((host) => {
      const outer = host.getBoundingClientRect();
      const inner = (host.querySelector('[data-glass-backdrop]') as Element).getBoundingClientRect();
      return Math.max(
        Math.abs(outer.left - inner.left),
        Math.abs(outer.top - inner.top),
        Math.abs(outer.width - inner.width),
        Math.abs(outer.height - inner.height),
      );
    }),
  );
  expect(offsets.length).toBeGreaterThan(10);
  expect(Math.max(...offsets)).toBeLessThan(0.01);
});

test('draws the highlight on the side facing the light and the shadow below', async ({ page, pageErrors }) => {
  await page.goto(stand('flat', { figure: 'circle', minTint: 0, lightFollowsPointer: 0 }));
  await expect(page.locator('[data-glass-light]')).toHaveCount(1);
  const shot = await shoot(page);
  const glass = await boxOf(page.getByTestId('glass'));
  const centre = { x: glass.x + glass.width / 2, y: glass.y + glass.height / 2 };
  const radius = glass.width / 2 - 0.75;
  const onRim = (degrees: number) =>
    luminance(
      shot.at(
        centre.x + radius * Math.cos((degrees * Math.PI) / 180),
        centre.y + radius * Math.sin((degrees * Math.PI) / 180),
      ),
    );
  const body = luminance(shot.at(centre.x, centre.y));

  // Screen angles, clockwise from the right: 225° is the top left, where the light is, and 45°
  // the far side, which reflects less of it.
  expect(onRim(225)).toBeGreaterThan(body + 25);
  expect(onRim(45)).toBeLessThan(onRim(225) - 20);
  expect(onRim(315)).toBeLessThan(body + 4);
  expect(onRim(135)).toBeLessThan(body + 4);

  // The shadow: darker than the page just below the glass, gone a long way off.
  const page128 = luminance(shot.at(glass.x + glass.width + 150, glass.y + glass.height + 100));
  expect(luminance(shot.at(centre.x, glass.y + glass.height + 8))).toBeLessThan(page128 - 3);
  expect(pageErrors).toEqual([]);
});

test('turns the light without new maps here as well', async ({ page }) => {
  await page.goto(stand('flat', { figure: 'circle', lightFollowsPointer: 0 }));
  await expect(page.locator('[data-glass-light]')).toHaveCount(1);
  const mask = () =>
    page.locator('[data-glass-light]').evaluate((light) => {
      const style = getComputedStyle(light);
      return style.maskImage || style.getPropertyValue('-webkit-mask-image');
    });
  const before = await mask();
  expect(before).toContain('blob:');

  await page.evaluate(() => {
    location.hash = 'lightAngle=135';
  });
  await expect(page.locator('[data-glass-light]')).toHaveAttribute('style', /--glass-light-x:\s*0\.7071/);
  expect(await mask()).toBe(before);
});
