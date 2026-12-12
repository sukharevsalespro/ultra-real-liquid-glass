import type { Page } from '@playwright/test';
import { boxOf, luminance, shoot, snapshot, stand } from './core-pixels';
import type { Box, Shot } from './core-pixels';
import { expect, test } from './fixtures';

// The highlight, the shades and the accessibility modes of the SVG renderer, in pixels.

test.skip(
  ({ browserName }) => browserName !== 'chromium',
  'the fallback renderer is covered by core-fallback.spec.ts',
);
test.use({ deviceScaleFactor: 2 });

const lightX = (page: Page) =>
  page.locator('[data-glass-light]').evaluate((layer) => Number(getComputedStyle(layer).getPropertyValue('--glass-light-x')));

async function openStand(page: Page, scene: string, params: Record<string, string | number> = {}) {
  await page.goto(stand(scene, params));
  await expect(page.locator('[data-glass-lens]')).toHaveCSS('backdrop-filter', /url\(/);
  await expect(page.locator('[data-glass-light]')).toHaveCount(1);
}

/**
 * Brightness along the outline of the circle of the stand, three quarters of a CSS px inside
 * it, at the given number of points. Index 0 is the rightmost point; they go clockwise on
 * screen, so with 72 points index 18 is the bottom, 36 the left and 54 the top.
 */
function ring(shot: Shot, glass: Box, points = 72): number[] {
  const radius = glass.width / 2 - 0.75;
  return Array.from({ length: points }, (_, index) => {
    const angle = (2 * Math.PI * index) / points;
    return luminance(
      shot.at(glass.x + glass.width / 2 + radius * Math.cos(angle), glass.y + glass.height / 2 + radius * Math.sin(angle)),
    );
  });
}

const centreOf = (shot: Shot, glass: Box) => luminance(shot.at(glass.x + glass.width / 2, glass.y + glass.height / 2));

test('the highlight is strong facing the light, weaker on the far side and absent at right angles', async ({
  page,
}) => {
  // Without a halo nothing else lies on the glass: the middle shows the backdrop, the reference.
  await openStand(page, 'flat', { figure: 'circle', minTint: 0, lightFollowsPointer: 0 });
  const shot = await shoot(page);
  const glass = await boxOf(page.getByTestId('glass'));
  const body = centreOf(shot, glass);
  const rim = ring(shot, glass);

  // Light from the top left (the default, -45°): index 45 faces it, index 9 faces away.
  expect(rim[45]).toBeGreaterThan(body + 50);
  const lit = rim.filter((value) => value > body + 12).length;
  expect(lit).toBeGreaterThan(72 * 0.15);
  expect(lit).toBeLessThan(72 * 0.7);
  // At right angles to the light, nothing: no line all the way round (owner's conclusion 3).
  for (const index of [63, 27]) expect(rim[index]).toBeLessThan(body + 4);
  // The far side reflects half of it, in a narrower lobe.
  expect(rim[9]).toBeGreaterThan(body + 12);
  expect(rim[9] - body).toBeLessThan(0.55 * (rim[45] - body));
  expect(rim[9] - body).toBeGreaterThan(0.25 * (rim[45] - body));
  // Nowhere darker than the backdrop: no shaded or outlined edge (owner's v4 and v5).
  expect(Math.min(...rim)).toBeGreaterThan(body - 4);
});

test('under light from a corner the straight sides of a card stay dark: the highlight gathers on the arcs', async ({
  page,
}) => {
  await openStand(page, 'flat', { figure: 'card', minTint: 0, lightFollowsPointer: 0 });
  const shot = await shoot(page);
  const glass = await boxOf(page.getByTestId('glass'));
  const body = centreOf(shot, glass);
  /** Brightest pixel up to 3 CSS px inside the outline, from (x, y) inwards along (dx, dy). */
  const brightest = (x: number, y: number, dx: number, dy: number) => {
    let best = 0;
    for (let depth = 0.25; depth <= 3; depth += 0.25) best = Math.max(best, luminance(shot.at(x + dx * depth, y + dy * depth)));
    return best;
  };
  const middleX = glass.x + glass.width / 2;
  const middleY = glass.y + glass.height / 2;
  const sides: Record<string, number> = {};
  for (let along = -30; along <= 30; along += 5) {
    const lit = {
      top: brightest(middleX + along, glass.y, 0, 1),
      bottom: brightest(middleX + along, glass.y + glass.height, 0, -1),
      left: brightest(glass.x, middleY + along / 2, 1, 0),
      right: brightest(glass.x + glass.width, middleY + along / 2, -1, 0),
    };
    for (const [side, value] of Object.entries(lit)) sides[side] = Math.max(sides[side] ?? 0, value - body);
  }
  // The corner of radius 28 that faces the light (the default, -45°), on its diagonal.
  const arc = 28 * (1 - Math.SQRT1_2);
  const corner = brightest(glass.x + arc, glass.y + arc, Math.SQRT1_2, Math.SQRT1_2) - body;
  test.info().annotations.push({
    type: 'brightest pixel above the middle of the glass, levels',
    description: `${JSON.stringify(sides)}, corner towards the light ${corner}`,
  });

  // Review of the square lobe: 55 above the backdrop on the lit sides, 25 on the far ones.
  expect(corner).toBeGreaterThan(80);
  for (const side of ['top', 'bottom', 'left', 'right']) expect(sides[side]).toBeLessThan(16);
});

test('turning the light moves the highlight without a new filter or a new map', async ({ page }) => {
  await page.addInitScript(() => {
    const counters = { maps: 0, workers: 0 };
    Object.assign(window, { counters });
    const createObjectURL = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      counters.maps++;
      return createObjectURL(blob);
    };
  });
  await openStand(page, 'flat', { figure: 'circle', minTint: 0, lightFollowsPointer: 0 });
  const glass = await boxOf(page.getByTestId('glass'));
  const state = () =>
    page.evaluate(() => ({
      filter: getComputedStyle(document.querySelector('[data-glass-lens]') as Element).backdropFilter,
      mask: getComputedStyle(document.querySelector('[data-glass-light]') as Element).maskImage,
      filters: [...document.querySelectorAll('filter')].map((filter) => filter.id),
      href: document.querySelector('feImage')?.getAttribute('href'),
      urls: (window as unknown as { counters: { maps: number } }).counters.maps,
    }));

  const before = await state();
  const first = ring(await shoot(page), glass);
  expect(first[45]).toBeGreaterThan(first[9] + 30);

  await page.evaluate(() => {
    location.hash = 'lightAngle=135';
  });
  await expect.poll(() => lightX(page)).toBeCloseTo(Math.SQRT1_2, 3);
  const second = ring(await shoot(page), glass);

  // Light from the bottom right now: the two ends of the diagonal have swapped.
  expect(second[9]).toBeGreaterThan(second[45] + 30);
  expect(second[45]).toBeLessThan(first[45] - 30);
  expect(Math.abs(second[9] - first[45])).toBeLessThan(6);
  expect(await state()).toEqual(before);
});

test('the light follows a mouse by default, smoothly, and comes to rest', async ({ page }) => {
  await openStand(page, 'flat', { figure: 'circle', minTint: 0 });
  const glass = await boxOf(page.getByTestId('glass'));
  expect(await lightX(page)).toBeCloseTo(-Math.SQRT1_2, 3);

  // To the right of the glass, level with its centre.
  await page.mouse.move(glass.x + glass.width + 150, glass.y + glass.height / 2);
  const early = await lightX(page);
  await expect.poll(() => lightX(page)).toBeGreaterThan(0.99);
  expect(early).toBeLessThan(0.9);

  const rim = ring(await shoot(page), glass);
  expect(rim[0]).toBeGreaterThan(rim[36] + 30);

  // At rest nothing asks for frames any more.
  const frames = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let count = 0;
        const request = window.requestAnimationFrame.bind(window);
        window.requestAnimationFrame = (callback) => {
          count++;
          return request(callback);
        };
        setTimeout(() => resolve(count), 400);
      }),
  );
  expect(frames).toBe(0);
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 600 } });

  test('at rest nothing is redrawn; a touch turns the highlight towards the finger', async ({ page }) => {
    test.setTimeout(60_000);
    await openStand(page, 'flat', { figure: 'circle', minTint: 0 });
    expect(await page.evaluate(() => matchMedia('(pointer: fine)').matches)).toBe(false);
    const glass = await boxOf(page.getByTestId('glass'));

    // The direction of the highlight, from the brightness round the rim.
    const direction = async () => {
      const shot = await snapshot(page);
      const body = centreOf(shot, glass);
      const rim = ring(shot, glass);
      let x = 0;
      let y = 0;
      rim.forEach((value, index) => {
        const weight = Math.max(0, value - body - 12) ** 2;
        x += weight * Math.cos((2 * Math.PI * index) / rim.length);
        y += weight * Math.sin((2 * Math.PI * index) / rim.length);
      });
      return (Math.atan2(y, x) * 180) / Math.PI;
    };

    // A light that swayed by itself on touch screens made the browser redraw every glass ten
    // times a second: 11 frames a second on the owner's phone at rest (08.12.2026). Now a still
    // page asks for no frame at all.
    const frames = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let count = 0;
          const request = window.requestAnimationFrame.bind(window);
          window.requestAnimationFrame = (callback) => {
            count++;
            return request(callback);
          };
          setTimeout(() => resolve(count), 2000);
        }),
    );
    test.info().annotations.push({ type: 'frames asked for in 2 s of rest on a touch screen', description: String(frames) });
    expect(frames).toBe(0);

    const before = await direction();
    // A finger well to the right of the glass and below it, then the highlight turns that way.
    await page.touchscreen.tap(glass.x + glass.width + 150, glass.y + glass.height + 150);
    await page.waitForTimeout(1000);
    const after = await direction();
    test.info().annotations.push({ type: 'direction of the highlight before and after the touch', description: `${before.toFixed(0)}, ${after.toFixed(0)}` });
    const turn = Math.abs((((after - before) % 360) + 540) % 360 - 180);
    expect(turn).toBeGreaterThan(40);
  });
});

test('the light stays put under prefers-reduced-motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openStand(page, 'flat', { figure: 'circle' });
  const glass = await boxOf(page.getByTestId('glass'));

  await page.mouse.move(glass.x + glass.width + 150, glass.y + glass.height / 2);
  await page.waitForTimeout(400);
  expect(await lightX(page)).toBeCloseTo(-Math.SQRT1_2, 3);
});

test('prefers-contrast: more gives a strong tint and a border on every side', async ({ page }) => {
  await page.emulateMedia({ contrast: 'more' });
  await openStand(page, 'stripes', { figure: 'card' });
  const shot = await shoot(page);
  const glass = await boxOf(page.getByTestId('glass'));

  await expect(page.locator('[data-glass-lens]')).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.7)');
  // Over black and white stripes the middle of the glass is now light everywhere.
  for (let x = glass.x + 60; x < glass.x + glass.width - 60; x += 1.5) {
    expect(luminance(shot.at(x, glass.y + glass.height / 2))).toBeGreaterThan(170);
  }
  // And the outline is drawn: dark at the middle of each side.
  const middleX = glass.x + glass.width / 2;
  const middleY = glass.y + glass.height / 2;
  for (const [x, y] of [
    [glass.x + 0.75, middleY],
    [glass.x + glass.width - 0.75, middleY],
    [middleX, glass.y + 0.75],
    [middleX, glass.y + glass.height - 0.75],
  ]) {
    expect(luminance(shot.at(x, y))).toBeLessThan(120);
  }
});

test('prefers-reduced-transparency turns the glass into an opaque surface', async ({ page }) => {
  // Playwright has no switch for this media feature; the DevTools protocol does.
  const devtools = await page.context().newCDPSession(page);
  await devtools.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }],
  });
  await page.goto(stand('stripes', { figure: 'card' }));
  const glass = await boxOf(page.getByTestId('glass'));

  await expect(page.getByTestId('glass')).toHaveAttribute('data-glass-renderer', 'fallback');
  await expect(page.locator('[data-glass-lens]')).toHaveCSS('backdrop-filter', 'none');
  await expect(page.locator('[data-glass-lens]')).toHaveCSS('background-color', 'rgb(244, 245, 247)');
  await expect(page.locator('filter')).toHaveCount(0);

  const shot = await shoot(page);
  for (let x = glass.x + 40; x < glass.x + glass.width - 40; x += 1.5) {
    expect(shot.at(x, glass.y + glass.height / 2)).toEqual([244, 245, 247]);
  }
});
