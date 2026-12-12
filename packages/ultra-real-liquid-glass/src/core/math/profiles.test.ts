import { describe, expect, it } from 'vitest';
import type { GlassProfile } from './profiles';
import { EDGE_CLAMP, profileHeight, profileSlope } from './profiles';

const PROFILES: GlassProfile[] = ['convex', 'squircle', 'concave', 'lip'];

// Reference values were computed outside this code base (Python, double precision) from the
// formulas in docs/BRIEF.md and DECISIONS.md.
describe('profileHeight', () => {
  it('matches the convex profile of the brief, (1 − (1 − x)⁴)^¼', () => {
    expect(profileHeight('convex', 0.1)).toBeCloseTo(0.765787, 6);
    expect(profileHeight('convex', 0.25)).toBeCloseTo(0.909284, 6);
    expect(profileHeight('convex', 0.5)).toBeCloseTo(0.983995, 6);
  });

  it('matches the superellipse of exponent 2.5 for squircle', () => {
    expect(profileHeight('squircle', 0.1)).toBeCloseTo(0.557019, 6);
    expect(profileHeight('squircle', 0.25)).toBeCloseTo(0.765596, 6);
    expect(profileHeight('squircle', 0.5)).toBeCloseTo(0.925139, 6);
  });

  it('mirrors the convex profile for concave', () => {
    expect(profileHeight('concave', 0.25)).toBeCloseTo(1 - 0.909284, 6);
    expect(profileHeight('concave', 0)).toBe(1);
    expect(profileHeight('concave', 1)).toBe(0);
  });

  it('raises a ridge and sinks into a dish for lip', () => {
    expect(profileHeight('lip', 0.1)).toBeCloseTo(0.762791, 6);
    expect(profileHeight('lip', 0.25)).toBeCloseTo(0.873053, 6);
    expect(profileHeight('lip', 0.5)).toBeCloseTo(0.808995, 6);
    expect(profileHeight('lip', 0.75)).toBeCloseTo(0.685252, 6);
    expect(profileHeight('lip', 1)).toBeCloseTo(0.65, 12);
  });

  it('starts the domes on the outline and ends them level with the middle', () => {
    for (const profile of ['convex', 'squircle'] as const) {
      expect(profileHeight(profile, 0)).toBe(0);
      expect(profileHeight(profile, 1)).toBe(1);
    }
  });

  it('holds the end values outside the bezel', () => {
    for (const profile of PROFILES) {
      expect(profileHeight(profile, -3)).toBe(profileHeight(profile, 0));
      expect(profileHeight(profile, 7)).toBe(profileHeight(profile, 1));
    }
  });
});

describe('profileSlope', () => {
  it('matches the analytic derivative at reference points', () => {
    expect(profileSlope('convex', 0.03)).toBeCloseTo(4.63044, 5);
    expect(profileSlope('convex', 0.1)).toBeCloseTo(1.623317, 6);
    expect(profileSlope('convex', 0.5)).toBeCloseTo(0.131199, 6);
    expect(profileSlope('squircle', 0.1)).toBeCloseTo(2.053801, 6);
    expect(profileSlope('squircle', 0.25)).toBeCloseTo(0.969599, 6);
    expect(profileSlope('concave', 0.25)).toBeCloseTo(-0.561158, 6);
    expect(profileSlope('lip', 0.1)).toBeCloseTo(1.538267, 6);
    expect(profileSlope('lip', 0.25)).toBeCloseTo(0.192017, 6);
    expect(profileSlope('lip', 0.5)).toBeCloseTo(-0.525051, 6);
    expect(profileSlope('lip', 0.75)).toBeCloseTo(-0.35347, 6);
  });

  it('agrees with a finite difference of the height for every profile', () => {
    const step = 1e-6;
    for (const profile of PROFILES) {
      for (const x of [0.02, 0.07, 0.2, 0.33, 0.5, 0.66, 0.9, 0.99]) {
        const numeric =
          (profileHeight(profile, x + step) - profileHeight(profile, x - step)) / (2 * step);
        expect(profileSlope(profile, x)).toBeCloseTo(numeric, 5);
      }
    }
  });

  it('clamps the infinite slope of a dome at the outline', () => {
    for (const profile of ['convex', 'squircle', 'lip'] as const) {
      const atClamp = profileSlope(profile, EDGE_CLAMP);
      expect(Number.isFinite(atClamp)).toBe(true);
      expect(profileSlope(profile, 0)).toBe(atClamp);
      expect(profileSlope(profile, EDGE_CLAMP / 10)).toBe(atClamp);
      expect(profileSlope(profile, -1)).toBe(atClamp);
    }
    expect(EDGE_CLAMP).toBe(0.02);
    expect(profileSlope('convex', 0)).toBeCloseTo(6.399534, 5);
    expect(profileSlope('squircle', 0)).toBeCloseTo(5.907206, 5);
    expect(profileSlope('concave', 0)).toBeCloseTo(-6.399534, 5);
  });

  it('is steeper the closer to the outline, which only the unclamped formula can show', () => {
    expect(profileSlope('convex', 0.025)).toBeGreaterThan(profileSlope('convex', 0.03));
    expect(profileSlope('convex', 0.0201)).toBeLessThan(profileSlope('convex', 0.02));
  });

  it('meets the flat middle without a kink in slope or curvature', () => {
    for (const profile of PROFILES) {
      expect(profileSlope(profile, 1)).toBeCloseTo(0, 12);
      expect(profileSlope(profile, 2)).toBeCloseTo(0, 12);
      // A circular arc would still have a slope of about 0.01 here.
      expect(Math.abs(profileSlope(profile, 0.99))).toBeLessThan(0.0011);
    }
  });

  it('puts the ridge of the lip between 0.25 and 0.35 of the bezel', () => {
    expect(profileSlope('lip', 0.25)).toBeGreaterThan(0);
    expect(profileSlope('lip', 0.35)).toBeLessThan(0);
  });
});
