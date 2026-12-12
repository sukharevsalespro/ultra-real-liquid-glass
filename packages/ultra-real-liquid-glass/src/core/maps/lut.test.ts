import { describe, expect, it } from 'vitest';
import { LUT_SIZE, auxLuts, bandLut, displacementLut, lightLut, lutPeak, outwardReach } from './lut';

// Reference values were computed outside this code base (Python, double precision).
describe('displacementLut', () => {
  it('holds thickness · tan(θi − θt) of the profile on 256 samples', () => {
    const lut = displacementLut('convex', 1.5, 20);
    expect(LUT_SIZE).toBe(256);
    expect(lut).toHaveLength(256);
    expect(lut[8]).toBeCloseTo(14.958822, 4);
    expect(lut[51]).toBeCloseTo(4.78209, 4);
    expect(lut[102]).toBeCloseTo(1.58793, 4);
    expect(lut[204]).toBeCloseTo(0.053397, 5);
    expect(lut[255]).toBe(0);
  });

  it('peaks at the clamped outline samples, 0.84 of the thickness at ior 1.5', () => {
    const lut = displacementLut('convex', 1.5, 20);
    expect(lut[0]).toBeCloseTo(16.734411, 4);
    // Everything closer to the outline than 0.02 of the bezel holds the clamped value.
    for (const i of [1, 2, 5]) expect(lut[i]).toBe(lut[0]);
    expect(lut[6]).toBeLessThan(lut[0]);
    expect(lutPeak(lut)).toBe(lut[0]);
    expect(lutPeak(displacementLut('squircle', 1.5, 20))).toBeCloseTo(16.367705, 4);
  });

  it('follows the softer shoulder of the squircle profile', () => {
    const lut = displacementLut('squircle', 1.5, 20);
    expect(lut[51]).toBeCloseTo(6.997933, 4);
    expect(lut[102]).toBeCloseTo(3.645599, 4);
    expect(lut[204]).toBeCloseTo(0.602231, 4);
  });

  it('points outwards for a concave surface', () => {
    const convex = displacementLut('convex', 1.5, 20);
    const concave = displacementLut('concave', 1.5, 20);
    for (const i of [0, 30, 120, 255]) expect(concave[i]).toBeCloseTo(-convex[i], 5);
    expect(lutPeak(concave)).toBe(lutPeak(convex));
  });

  it('changes direction behind the ridge of a lip', () => {
    const lut = displacementLut('lip', 1.5, 20);
    expect(lut[10]).toBeGreaterThan(0);
    expect(lut[128]).toBeLessThan(0);
    expect(lut[255]).toBeCloseTo(0, 6);
  });

  it('is all zeros without refraction', () => {
    expect(lutPeak(displacementLut('convex', 1, 20))).toBeCloseTo(0, 6);
    expect(lutPeak(displacementLut('convex', 1.5, 0))).toBe(0);
    expect(lutPeak(displacementLut('convex', 0, 20))).toBe(0);
  });
});

describe('outwardReach', () => {
  it('is zero for surfaces that bend rays into the shape', () => {
    expect(outwardReach(displacementLut('convex', 1.5, 20), 20)).toBe(0);
    expect(outwardReach(displacementLut('squircle', 1.5, 20), 20)).toBe(0);
  });

  it('is the full displacement on the outline of a concave surface', () => {
    expect(outwardReach(displacementLut('concave', 1.5, 20), 20)).toBeCloseTo(16.734411, 4);
  });

  it('is zero for a lip as thick as its bezel: the dish reads from inside the shape', () => {
    expect(outwardReach(displacementLut('lip', 1.5, 20), 20)).toBe(0);
  });

  it('grows once the dish of a lip throws further than it is deep', () => {
    expect(outwardReach(displacementLut('lip', 1.5, 200), 20)).toBeGreaterThan(5);
  });
});

describe('lightLut', () => {
  it('is the grazing factor of the profile, a line of one device pixel and 1.5 px of fade, and a glow', () => {
    // A footprint this small leaves the profile unfiltered.
    const lut = lightLut('convex', 32, 1e-6);
    expect(lut).toHaveLength(256);
    expect(lut[0]).toBeCloseTo(1, 6);
    expect(lut[5]).toBeCloseTo(0.548397, 5);
    expect(lut[13]).toBeCloseTo(0.230117, 5);
    expect(lut[26]).toBeCloseTo(0.062434, 5);
    expect(lut[51]).toBeCloseTo(0.001381, 5);
    expect(lut[255]).toBe(0);
  });

  it('keeps the line visible on a narrow bezel, where the grazing band is thinner than a pixel', () => {
    const lut = lightLut('convex', 8, 1e-6);
    expect(lut[16]).toBeCloseTo(0.563346, 5);
    expect(lut[32]).toBeCloseTo(0.212098, 5);
  });

  it('never rises towards the middle', () => {
    for (const profile of ['convex', 'squircle', 'concave'] as const) {
      const lut = lightLut(profile, 20, 0.5);
      for (let i = 1; i < lut.length; i++) expect(lut[i]).toBeLessThanOrEqual(lut[i - 1]);
    }
  });

  it('is full over the first device pixel and averages the profile over the footprint', () => {
    const point = lightLut('convex', 8, 1e-6);
    const filtered = lightLut('convex', 8, 1);
    expect(filtered[0]).toBe(1);
    // 1.5 px in, the unfiltered line has faded to the glow while a whole pixel of line remains.
    const index = Math.round((1.5 / 8) * 255);
    expect(point[index]).toBeCloseTo(0.086843, 5);
    expect(filtered[index]).toBeCloseTo(0.562168, 5);
  });
});

describe('bandLut', () => {
  it('peaks at 0.16 in the middle of the bezel and is gone at its ends', () => {
    const lut = bandLut();
    const at = (t: number) => lut[Math.round(t * 255)];
    expect(Math.max(...lut)).toBeCloseTo(0.16, 3);
    expect(at(0.45)).toBeCloseTo(0.16, 3);
    expect(at(0.3)).toBeCloseTo(0.08, 2);
    expect(at(0.6)).toBeCloseTo(0.08, 2);
    expect(at(0.1)).toBe(0);
    expect(at(0.8)).toBe(0);
  });
});

describe('auxLuts', () => {
  // The default proportions: thickness 0.65 of the bezel.
  const bezel = 56;
  const { blur, dispersion } = auxLuts(displacementLut('convex', 1.5, 0.65 * bezel), bezel);
  const at = (table: Float32Array, t: number) => table[Math.round(t * 255)];

  it('blurs where the dome squeezes the backdrop at the outline, and where it magnifies it at the fold', () => {
    // Squeezed fourfold just inside the clamp, and up to the clamp itself.
    expect(at(blur, 0)).toBeGreaterThan(0.99);
    expect(at(blur, 0.025)).toBeGreaterThan(0.99);
    // Between the two, about 6 px in, the image is neither squeezed nor magnified much: sharp.
    expect(Math.min(...blur.slice(Math.round(0.05 * 255), Math.round(0.15 * 255)))).toBeLessThan(0.05);
    // On the side of the middle the blur reaches further, past a third of the bezel: there the
    // band magnified at the fold ended in a hard edge (review, grid at DPR 3).
    expect(at(blur, 0.33)).toBeGreaterThan(0.05);
    // The fold of the image, about a fifth into the bezel: magnified without bound.
    expect(at(blur, 0.19)).toBeGreaterThan(0.99);
    expect(at(blur, 0.5)).toBe(0);
  });

  it('eases in and out over two CSS px or more: a hard step read as a grey band with an outline', () => {
    // Review of the previous table: from sharp to blurred within one sample, 0.22 px.
    for (const width of [20.8, 32, 56]) {
      const table = auxLuts(displacementLut('convex', 1.5, 0.65 * width), width).blur;
      const sample = width / 255;
      for (let i = 1; i < 256; i++) expect(Math.abs(table[i] - table[i - 1]) / sample).toBeLessThan(0.5);
    }
  });

  it('parts the colour channels only where the image is neither squeezed nor blurred', () => {
    expect(at(dispersion, 0.01)).toBe(0);
    expect(at(dispersion, 0.03)).toBe(0);
    expect(at(dispersion, 0.19)).toBeLessThan(0.01);
    expect(at(dispersion, 0.1)).toBeGreaterThan(0.6);
    expect(at(dispersion, 0.5)).toBeCloseTo(1, 6);
    for (let i = 0; i < 256; i++) expect(dispersion[i] + blur[i]).toBeLessThanOrEqual(1 + 1e-6);
  });

  it('is the same for a concave rim, which squeezes the backdrop it reads from outside', () => {
    const concave = auxLuts(displacementLut('concave', 1.5, 0.65 * bezel), bezel);
    expect(at(concave.blur, 0.025)).toBeGreaterThan(0.9);
    expect(at(concave.dispersion, 0.03)).toBe(0);
  });
});
