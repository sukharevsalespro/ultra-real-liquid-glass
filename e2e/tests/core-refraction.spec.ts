import type { Page } from '@playwright/test';
import {
  RAMP_START,
  asked,
  boxOf,
  convexDisplacement,
  defaultBezel,
  defaultThickness,
  nearRampDrop,
  rampPosition,
  shoot,
  spread,
  stand,
} from './core-pixels';
import type { Box, Shot } from './core-pixels';
import { expect, test } from './fixtures';

// Pixel proofs of the SVG renderer. Everything here is measured on screenshots of the core
// test stand (apps/playground/src/harness) in device pixels.

test.skip(
  ({ browserName }) => browserName !== 'chromium',
  'only Chromium applies url() in backdrop-filter',
);

/** Options that leave nothing in the glass but the bent backdrop. */
const BARE_OPTICS = { dispersion: 0, saturation: 1, tint: 0, minTint: 0, specular: 0, unshaded: 1 };

/**
 * The two filters of the SVG renderer: `auto`, the default, builds the light one (a displacement
 * map of 1 map px per CSS px, one pass, nothing softened, no colour fringe), `high` the full one
 * (maps at the density of the device, the squeezed parts softened, the channels parted). What
 * holds for the glass holds for both; what only the full filter does asks for `high` by name.
 */
const QUALITIES = ['auto', 'high'] as const;

async function openStand(page: Page, scene: string, params: Record<string, string | number> = {}) {
  await page.goto(stand(scene, params));
  await expect(page.locator('[data-glass-lens]').first()).toHaveCSS('backdrop-filter', /url\(/);
}

interface Sample {
  /** CSS px from the outline into the glass. */
  depth: number;
  /** The backdrop's position cannot be read here (see nearRampDrop). */
  unreadable: boolean;
  /** Where the backdrop shown at this pixel comes from, minus where the brief says it should. */
  residual: number;
  /** How far the backdrop was moved, in CSS px towards the middle. */
  shift: number;
}

/**
 * Walks from one edge of the glass towards the middle along a line through its centre and reads,
 * device pixel by device pixel, which point of the ramp backdrop each one shows.
 */
function scanRim(
  shot: Shot,
  glass: Box,
  bench: Box,
  side: 'left' | 'top',
  from: number,
  to: number,
  thickness?: number,
  sign = 1,
): Sample[] {
  const bezel = defaultBezel(glass);
  const depthOfGlass = thickness ?? defaultThickness(bezel);
  const samples: Sample[] = [];
  const horizontal = side === 'left';
  const edge = horizontal ? glass.x : glass.y;
  const across = Math.floor((horizontal ? glass.y + glass.height / 2 : glass.x + glass.width / 2) * shot.dpr);
  const origin = (horizontal ? bench.x : bench.y) + RAMP_START;

  for (let index = Math.ceil((edge + from) * shot.dpr); (index + 0.5) / shot.dpr < edge + to; index++) {
    const centre = (index + 0.5) / shot.dpr;
    const depth = centre - edge;
    const colour = horizontal ? shot.pixel(index, across) : shot.pixel(across, index);
    const seen = origin + rampPosition(colour);
    samples.push({
      depth,
      unreadable: nearRampDrop(colour),
      shift: seen - centre,
      residual: seen - (centre + sign * convexDisplacement(depth, bezel, depthOfGlass)),
    });
  }
  return samples;
}

const worst = (values: number[]) => Math.max(...values.map(Math.abs));

for (const dpr of [1, 2, 3]) {
  test.describe(`refraction at ${dpr} device px per CSS px`, () => {
    test.use({ deviceScaleFactor: dpr });

    test('the ramp backdrop of the stand reads back as position', async ({ page }) => {
      await page.goto(stand('ramp', { bare: 1 }));
      const shot = await shoot(page);
      const bench = await boxOf(page.getByTestId('bench'));

      const errors: number[] = [];
      for (let column = Math.ceil((bench.x + RAMP_START + 2) * dpr); column < (bench.x + RAMP_START + 120) * dpr; column++) {
        const centre = (column + 0.5) / dpr;
        errors.push(bench.x + RAMP_START + rampPosition(shot.pixel(column, 150 * dpr)) - centre);
      }
      // One level of the fine ramp is 1/16 px.
      expect(worst(errors)).toBeLessThan(0.1);
    });

    for (const quality of QUALITIES) {
      for (const figure of ['pill', 'card', 'circle'] as const) {
        for (const [side, scene] of [
          ['left', 'ramp'],
          ['top', 'ramp-y'],
        ] as const) {
          test(`the ${side} rim of the ${figure} shows the backdrop from further in, by Snell's law, quality ${quality}`, async ({
            page,
          }) => {
            await openStand(page, scene, { figure, ...asked(quality), ...BARE_OPTICS });
            const shot = await shoot(page);
            const glass = await boxOf(page.getByTestId('glass'));
            const bench = await boxOf(page.getByTestId('bench'));
            const bezel = defaultBezel(glass);

            // From 15 % of the bezel inwards. Nearer the outline the dome is so steep that one
            // device pixel of depth changes the source by several pixels, and a comparison there
            // measures the pixel grid rather than the optics.
            const rim = scanRim(shot, glass, bench, side, 0.15 * bezel, bezel);
            const flat = scanRim(shot, glass, bench, side, bezel + 1, bezel + 5);
            test.info().annotations.push({
              type: 'rim error, device px',
              description: `worst ${(worst(rim.map((sample) => sample.residual)) * dpr).toFixed(2)} over ${rim.length} pixels`,
            });

            // The rim really bends: a fifth of the way in, the backdrop comes from well inside.
            const early = rim.filter((sample) => sample.depth < 0.2 * bezel && !sample.unreadable);
            expect(Math.min(...early.map((sample) => sample.shift))).toBeGreaterThan(0.12 * bezel);
            // And by the amount the brief's formula gives, to within what the platform allows:
            // one device pixel, because Chromium reads the nearest pixel, and half a level of
            // the 8-bit map, because a byte c decodes to c − 127.5 while the map is written
            // around 128. The last term is the resolution of the ramp.
            const level = (2 * convexDisplacement(0, bezel, defaultThickness(bezel))) / 255;
            for (const sample of rim.filter((each) => !each.unreadable)) {
              expect(Math.abs(sample.residual), `depth ${sample.depth.toFixed(2)}`).toBeLessThanOrEqual(
                1 / dpr + level / 2 + 0.07,
              );
            }
            // Past the bezel nothing moves.
            expect(worst(flat.map((sample) => sample.shift))).toBeLessThan(0.1);
          });
        }
      }

      test(`adjacent pixels of the rim never part by more than a device pixel beyond what the lens does, quality ${quality}`, async ({
        page,
      }) => {
        await openStand(page, 'ramp', { figure: 'card', ...asked(quality), ...BARE_OPTICS });
        const shot = await shoot(page);
        const glass = await boxOf(page.getByTestId('glass'));
        const bench = await boxOf(page.getByTestId('bench'));
        const bezel = defaultBezel(glass);

        const rim = scanRim(shot, glass, bench, 'left', 0.15 * bezel, bezel + 4);
        const steps: number[] = [];
        for (let index = 1; index < rim.length; index++) {
          if (rim[index].unreadable || rim[index - 1].unreadable) continue;
          steps.push((rim[index].residual - rim[index - 1].residual) * dpr);
        }
        test.info().annotations.push({
          type: 'rim step, device px',
          description: `worst ${worst(steps).toFixed(2)} over ${steps.length} steps`,
        });

        // A banded or badly interpolated map shows here as jumps of more than a pixel between
        // neighbours. The allowance on top of one device pixel is the resolution of the ramp.
        expect(worst(steps)).toBeLessThanOrEqual(1 + 0.07 * dpr);
      });
    }
  });
}

for (const dpr of [2, 3]) {
  test.describe(`a concave rim at ${dpr} device px per CSS px`, () => {
    test.use({ deviceScaleFactor: dpr });

    for (const quality of QUALITIES) {
      test(`shows the backdrop from outside the outline, by the same law turned outwards, quality ${quality}`, async ({ page }) => {
        // Thin enough that what it reads outside stays on the ramp, which starts 20 px left of it.
        const thickness = 16;
        await openStand(page, 'ramp', { figure: 'card', profile: 'concave', thickness, ...asked(quality), ...BARE_OPTICS });
        const shot = await shoot(page);
        const glass = await boxOf(page.getByTestId('glass'));
        const bench = await boxOf(page.getByTestId('bench'));
        const bezel = defaultBezel(glass);

        const rim = scanRim(shot, glass, bench, 'left', 0.03 * bezel, bezel, thickness, -1).filter(
          (sample) => !sample.unreadable,
        );
        // Near the outline the backdrop comes from outside the glass: its position, depth + shift,
        // is left of the outline.
        const early = rim.filter((sample) => sample.depth < 0.08 * bezel);
        expect(early.length).toBeGreaterThanOrEqual(2);
        expect(Math.max(...early.map((sample) => sample.shift + sample.depth))).toBeLessThan(0);
        // Further in, where one device pixel of depth no longer spans several of the backdrop, by
        // the formula of the brief with the sign turned.
        const level = (2 * convexDisplacement(0, bezel, thickness)) / 255;
        for (const sample of rim.filter((each) => each.depth >= 0.15 * bezel)) {
          expect(Math.abs(sample.residual), `depth ${sample.depth.toFixed(2)}`).toBeLessThanOrEqual(
            1 / dpr + level / 2 + 0.07,
          );
        }
      });
    }
  });
}

test.describe('the flat middle', () => {
  test.use({ deviceScaleFactor: 2 });

  // The reference for grid and photo is the page without any glass. Over text that cannot
  // work: as soon as a backdrop filter reads a layer, Chromium draws the text of that layer
  // with greyscale instead of subpixel antialiasing, across the whole page. The reference
  // there is a glass of zero thickness, which has the same layers and bends nothing.
  for (const [scene, reference] of [
    ['grid', { bare: 1 }],
    ['photo', { bare: 1 }],
    ['text', { thickness: 0 }],
  ] as const) {
    for (const figure of ['pill', 'card'] as const) {
      for (const quality of QUALITIES) {
        test(`of a ${figure} over ${scene} is the backdrop itself, pixel for pixel, quality ${quality}`, async ({ page }) => {
          const params = { figure, ...asked(quality), saturation: 1, tint: 0, minTint: 0 };
          await page.goto(stand(scene, { ...params, ...reference }));
          const bare = await shoot(page);
          await openStand(page, scene, params);
          const shot = await shoot(page);
          const glass = await boxOf(page.getByTestId('glass'));
          const bezel = defaultBezel(glass);
          // Both figures have corners of 28 px, and in a corner the rim follows a radius that is at
          // least the bezel.
          const corner = Math.max(bezel, 28);

          let compared = 0;
          let different = 0;
          let rimChanged = 0;
          for (let row = Math.ceil(glass.y * 2); row < (glass.y + glass.height) * 2; row++) {
            for (let column = Math.ceil(glass.x * 2); column < (glass.x + glass.width) * 2; column++) {
              const x = (column + 0.5) / 2 - glass.x;
              const y = (row + 0.5) / 2 - glass.y;
              const same = shot.pixel(column, row).every((value, channel) => value === bare.pixel(column, row)[channel]);
              const inMiddle =
                x > corner + 1 && x < glass.width - corner - 1 && y > bezel + 1 && y < glass.height - bezel - 1;
              if (inMiddle) {
                compared++;
                if (!same) different++;
              } else if (!same) {
                rimChanged++;
              }
            }
          }

          expect(compared).toBeGreaterThan(1000);
          expect(different).toBe(0);
          // The comparison is not vacuous: the rim around that middle is not the backdrop.
          expect(rimChanged).toBeGreaterThan(200);
        });
      }
    }
  }
});

test.describe('dispersion', () => {
  test.use({ deviceScaleFactor: 2 });

  /** Pixels of the glass whose channels disagree by at least `threshold`, rim and middle apart. */
  async function colouredPixels(page: Page, dispersion: number, threshold: number, quality: 'auto' | 'high' = 'high') {
    await openStand(page, 'stripes', { figure: 'card', dispersion, ...asked(quality) });
    const shot = await shoot(page);
    const glass = await boxOf(page.getByTestId('glass'));
    const bezel = defaultBezel(glass);
    let rim = 0;
    let middle = 0;
    for (let row = Math.ceil(glass.y * 2); row < (glass.y + glass.height) * 2; row++) {
      for (let column = Math.ceil(glass.x * 2); column < (glass.x + glass.width) * 2; column++) {
        if (spread(shot.pixel(column, row)) < threshold) continue;
        const x = (column + 0.5) / 2 - glass.x;
        const y = (row + 0.5) / 2 - glass.y;
        if (x > bezel + 1 && x < glass.width - bezel - 1 && y > bezel + 1 && y < glass.height - bezel - 1) middle++;
        else rim++;
      }
    }
    return { rim, middle };
  }

  test('leaves black and white stripes black and white at zero', async ({ page }) => {
    for (const quality of QUALITIES) {
      expect(await colouredPixels(page, 0, 16, quality), quality).toEqual({ rim: 0, middle: 0 });
    }
  });

  test('the light filter of quality auto parts no colours, whatever the dispersion', async ({ page }) => {
    // The fringe is two more passes of the filter over the whole box on every frame the page
    // changes; `auto` leaves it to `high` (the owner's phone and desktop, 08.12.2026).
    for (const dispersion of [0.1, 1]) {
      expect(await colouredPixels(page, dispersion, 16, 'auto'), `dispersion ${dispersion}`).toEqual({ rim: 0, middle: 0 });
    }
    await expect(page.locator('svg > filter feDisplacementMap')).toHaveCount(1);
  });

  test('at quality high, tints contrast edges in the rim softly at the default dispersion, and more with more', async ({ page }) => {
    // The default parts the channels by 1 %, mixed in as a twentieth of passes parted by 20 %:
    // at most about 13 levels a channel, red and blue in opposite directions.
    const faint = await colouredPixels(page, 0.1, 8);
    const saturated = await colouredPixels(page, 0.1, 48);
    const strong = await colouredPixels(page, 1, 48);
    test.info().annotations.push({
      type: 'coloured pixels in the rim',
      description: `${faint.rim} tinted and ${saturated.rim} saturated at the default 0.1, ${strong.rim} saturated at 1`,
    });

    expect(faint.middle).toBe(0);
    expect(strong.middle).toBe(0);
    expect(faint.rim).toBeGreaterThan(50);
    // No saturated colour at the default: the fringe is a tint, not a second picture.
    expect(saturated.rim).toBe(0);
    expect(strong.rim).toBeGreaterThan(1000);
  });
});

test.describe('filter', () => {
  test('says which renderer is in effect', async ({ page, pageErrors }) => {
    await openStand(page, 'grid');

    await expect(page.getByTestId('glass')).toHaveAttribute('data-glass-renderer', 'svg');
    expect(pageErrors).toEqual([]);
  });

  test('is one per size and optics, shared by every glass that matches', async ({ page }) => {
    await openStand(page, 'gallery');
    const filterOf = (cell: number, figure: string) =>
      page
        .locator('.gallery-cell')
        .nth(cell)
        .locator(`.gallery-${figure} [data-glass-lens]`)
        .evaluate((lens) => /#urlg-\d+/.exec(getComputedStyle(lens).backdropFilter)?.[0]);
    await expect.poll(() => filterOf(1, 'card')).toBeDefined();

    // The first two cells differ in theme only, which is not part of the optics.
    for (const figure of ['pill', 'round', 'card']) {
      expect(await filterOf(0, figure)).toBe(await filterOf(1, figure));
    }
    expect(await filterOf(0, 'pill')).not.toBe(await filterOf(0, 'card'));

    const glasses = await page.locator('[data-glass-renderer]').count();
    const filters = await page.locator('svg > filter').count();
    expect(filters).toBeLessThan(glasses);
    await expect(page.locator('svg:has(> filter)')).toHaveCSS('display', /^(?!none)/);
  });

  test.describe('at 3 device px per CSS px', () => {
    test.use({ deviceScaleFactor: 3 });

    // What `auto` costs a frame is what `low` costs: Chromium runs the filter of every glass again
    // on every frame the page changes, and the dense maps and the extra passes of `high` took the
    // owner's phone and desktop under 40 frames a second (DECISIONS.md, 08.12.2026).
    for (const [quality, density, maps, passes] of [
      ['auto', 1, 1, 1],
      ['low', 1, 1, 1],
      ['high', 3, 2, 3],
    ] as const) {
      const filterOf = passes === 1 ? 'the light filter, one pass' : 'the full filter, three passes';
      test(`quality ${quality}: ${filterOf} over maps of ${density} map px per CSS px`, async ({ page }) => {
        await openStand(page, 'stripes', { figure: 'card', ...asked(quality) });
        const filter = page.locator('svg > filter');
        await expect(filter.locator('feImage')).toHaveCount(maps);
        await expect(filter.locator('feDisplacementMap')).toHaveCount(passes);
        await expect(filter.locator('feGaussianBlur')).toHaveCount(passes === 1 ? 0 : 2);
        const sizes = await filter.locator('feImage').evaluateAll((images) =>
          Promise.all(
            images.map(async (node) => {
              const image = new Image();
              image.src = node.getAttribute('href') ?? '';
              await image.decode();
              return image.naturalWidth / Number(node.getAttribute('width'));
            }),
          ),
        );
        expect(sizes).toEqual(Array.from({ length: maps }, () => density));
      });
    }
  });

  for (const quality of QUALITIES) {
    test(`moves nothing while its map is missing, quality ${quality}`, async ({ page }) => {
      // Without the outer shadow, the whole box of the glass can be compared with the bare page.
      const params = { figure: 'card', elevation: 0, ...asked(quality), ...BARE_OPTICS };
      await page.goto(stand('ramp', { ...params, bare: 1 }));
      const bare = await shoot(page);
      await openStand(page, 'ramp', params);
      const glass = await boxOf(page.getByTestId('glass'));
      const probe = { x: glass.x + 6, y: glass.y + glass.height / 2 };
      expect((await shoot(page)).at(probe.x, probe.y)).not.toEqual(bare.at(probe.x, probe.y));

      // A map that cannot be loaded is what the filter sees for a moment whenever a new one is
      // being fetched. Without the neutral flood the whole backdrop would jump by half the scale.
      await page
        .locator('feImage')
        .evaluateAll((images) => images.forEach((image) => image.setAttribute('href', 'blob:nothing-here')));
      await expect.poll(async () => (await shoot(page)).at(probe.x, probe.y)).toEqual(bare.at(probe.x, probe.y));
      const shot = await shoot(page);
      for (let x = glass.x + 2; x < glass.x + glass.width - 2; x += 3.7) {
        for (let y = glass.y + 2; y < glass.y + glass.height - 2; y += 3.7) {
          expect(shot.at(x, y)).toEqual(bare.at(x, y));
        }
      }
    });
  }
});
