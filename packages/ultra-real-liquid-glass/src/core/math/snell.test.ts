import { describe, expect, it } from 'vitest';
import { refractionAngle, refractionOffset } from './snell';

const DEGREE = Math.PI / 180;

describe('refractionAngle', () => {
  it('leaves a ray along the normal unbent', () => {
    expect(refractionAngle(0, 1.5)).toBe(0);
    expect(refractionAngle(0, 0.7)).toBe(0);
  });

  it('follows sin θi = n · sin θt', () => {
    // asin(sin 30° / 1.5) and asin(sin 60° / 1.5).
    expect(refractionAngle(30 * DEGREE, 1.5) / DEGREE).toBeCloseTo(19.471221, 5);
    expect(refractionAngle(60 * DEGREE, 1.5) / DEGREE).toBeCloseTo(35.26439, 5);
    expect(refractionAngle(-30 * DEGREE, 1.5) / DEGREE).toBeCloseTo(-19.471221, 5);
  });

  it('bends away from the normal when the index is below 1', () => {
    // asin(sin 30° / 0.8).
    expect(refractionAngle(30 * DEGREE, 0.8) / DEGREE).toBeCloseTo(38.682187, 5);
  });

  it('has no refracted ray past the critical angle', () => {
    // The critical angle for 0.8 is asin(0.8) = 53.13°.
    expect(refractionAngle(53 * DEGREE, 0.8)).not.toBeNaN();
    expect(refractionAngle(53.2 * DEGREE, 0.8)).toBeNaN();
    expect(refractionAngle(-80 * DEGREE, 0.8)).toBeNaN();
  });

  it('has no refracted ray for an index that is not positive', () => {
    expect(refractionAngle(0.3, 0)).toBeNaN();
    expect(refractionAngle(0.3, -1.5)).toBeNaN();
    expect(refractionAngle(0.3, NaN)).toBeNaN();
  });
});

describe('refractionOffset', () => {
  it('is zero on a flat surface', () => {
    expect(refractionOffset(0, 1.5, 20)).toBe(0);
  });

  it('equals thickness · tan(θi − θt)', () => {
    // Slopes of the convex profile at 0.1 and 0.5 of the bezel; values from docs/RESEARCH.md §6.4.
    expect(refractionOffset(1.623317, 1.5, 1)).toBeCloseTo(0.440682, 6);
    expect(refractionOffset(0.131199, 1.5, 1)).toBeCloseTo(0.04365, 6);
    expect(refractionOffset(1.623317, 1.5, 20)).toBeCloseTo(8.81364, 4);
    expect(refractionOffset(2, 1.33, 1)).toBeCloseTo(0.387363, 6);
  });

  it('points down the slope on the other side', () => {
    expect(refractionOffset(-1.623317, 1.5, 1)).toBeCloseTo(-0.440682, 6);
  });

  it('stays finite on a vertical surface: tan(90° − asin(1 / 1.5))', () => {
    expect(refractionOffset(Infinity, 1.5, 1)).toBeCloseTo(1.118034, 6);
    expect(refractionOffset(-Infinity, 1.5, 1)).toBeCloseTo(-1.118034, 6);
  });

  it('does not move anything at an index of 1', () => {
    for (const slope of [0.2, 1, 22, Infinity]) {
      expect(refractionOffset(slope, 1, 20)).toBeCloseTo(0, 12);
    }
  });

  it('bends outwards for an index below 1 and drops the ray once it is totally reflected', () => {
    // 45° of incidence is inside the critical angle of 0.8, 54.46° (slope 1.4) is past it.
    expect(refractionOffset(1, 0.8, 1)).toBeCloseTo(-0.307916, 6);
    expect(refractionOffset(1.4, 0.8, 1)).toBe(0);
    expect(refractionOffset(Infinity, 0.8, 1)).toBe(0);
  });

  it('returns zero instead of NaN for an index that is not positive', () => {
    for (const ior of [0, -1, NaN]) {
      expect(refractionOffset(1.5, ior, 20)).toBe(0);
    }
  });
});
