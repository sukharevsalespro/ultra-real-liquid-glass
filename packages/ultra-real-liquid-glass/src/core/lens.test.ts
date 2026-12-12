import { describe, expect, it } from 'vitest';
import { disperses, filterQuality, lensParams, planLens } from './lens';
import { planGlassMaps } from './maps/index';
import { GLASS_OPTION_DEFAULTS } from './options';
import { thick } from './presets';

const defaults = { ...GLASS_OPTION_DEFAULTS, bezel: undefined, thickness: undefined };

describe('planLens', () => {
  it('is the plain plan of the maps for a default dome', () => {
    const plan = planLens(defaults, 200, 56, 2);

    expect(plan).toEqual(planGlassMaps({ width: 200, height: 56, radius: 24, dpr: 2 }));
    expect(plan.displacement.margin).toBe(0);
  });

  it('caps the bend at the middle of the short side', () => {
    const free = planGlassMaps({ width: 160, height: 44, radius: 22, dpr: 1, ...thick });
    const plan = planLens({ ...defaults, ...thick }, 160, 44, 1);

    expect(free.maxDisplacement).toBeGreaterThan(22);
    expect(plan.maxDisplacement).toBeLessThanOrEqual(22.02);
    expect(plan.maxDisplacement).toBeGreaterThan(21.9);
    expect(plan.displacement.thickness).toBeLessThan(thick.thickness ?? 0);
  });

  it('leaves a thick lens alone on an element large enough for it', () => {
    const plan = planLens({ ...defaults, ...thick }, 320, 200, 1);

    expect(plan.displacement.thickness).toBe(thick.thickness);
  });

  it('gives a profile that bends outwards a margin that covers what it reads', () => {
    const plan = planLens({ ...defaults, profile: 'concave' }, 240, 160, 2);

    expect(plan.outwardReach).toBeGreaterThan(0);
    expect(plan.displacement.margin).toBe(Math.ceil(plan.outwardReach) + 1);
    expect(plan.light.margin).toBe(plan.displacement.margin);
  });

  it('plans circular corners where the browser cannot clip a squircle', () => {
    // Node has no CSS object, like a browser without `corner-shape`.
    expect(planLens({ ...defaults, shape: 'squircle' }, 200, 120, 1).displacement.shape).toBe('round');
  });
});

describe('disperses', () => {
  const small = planLens(defaults, 200, 56, 2);
  const large = planLens(defaults, 400, 300, 2);

  it('splits the channels for quality high alone, whatever the size of the glass', () => {
    expect(disperses(small, 'high')).toBe(true);
    expect(disperses(large, 'high')).toBe(true);
    expect(disperses(small, 'low')).toBe(false);
    // What the SVG renderer builds by default (filterQuality).
    expect(disperses(small, filterQuality('auto'))).toBe(false);
    expect(disperses(large, filterQuality('auto'))).toBe(false);
  });

  it('never splits the channels when there is no dispersion', () => {
    expect(disperses(planLens({ ...defaults, dispersion: 0 }, 200, 56, 2), 'high')).toBe(false);
  });
});

describe('filterQuality', () => {
  it('builds the light SVG filter for auto, and the full one only when asked for', () => {
    // The full filter cost the owner's phone and the shop's desktop their frame rate (08.12.2026).
    expect(filterQuality('auto')).toBe('low');
    expect(filterQuality('high')).toBe('high');
    expect(filterQuality('low')).toBe('low');
  });
});

describe('lensParams', () => {
  it('hands the WebGL lens the resolved geometry, not the raw options', () => {
    const plan = planLens({ ...defaults, ...thick }, 160, 44, 3);
    const params = lensParams(plan, { ...defaults, frost: 4 }, 3);

    expect(params).toEqual({
      width: 160,
      height: 44,
      radius: 22,
      shape: 'round',
      bezel: plan.displacement.bezel,
      profile: 'squircle',
      ior: 1.5,
      thickness: plan.displacement.thickness,
      dispersion: 0.1,
      frost: 4,
      saturation: 1.2,
      dpr: 3,
      quality: 'auto',
    });
  });
});
