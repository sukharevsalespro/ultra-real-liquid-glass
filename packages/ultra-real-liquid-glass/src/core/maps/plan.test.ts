import { afterEach, describe, expect, it, vi } from 'vitest';
import { GLASS_DEFAULTS, defaultBezel, defaultThickness } from '../math/defaults';
import {
  channelScales,
  displacementScale,
  isWithinQuantizationBudget,
  quantizationStep,
} from '../math/quantize';
import type { GlassOptics } from './plan';
import { isDevelopment, mapDensity, mapKey, planGlassMaps, planWarnings, warnOnce } from './plan';

const BUTTON: GlassOptics = { width: 120, height: 44, radius: 22, dpr: 2 };

describe('defaults', () => {
  it('are the values of docs/RESEARCH.md §6.5, with half the dispersion', () => {
    expect(GLASS_DEFAULTS).toEqual({
      profile: 'convex',
      shape: 'round',
      ior: 1.5,
      dispersion: 0.1,
      frost: 0,
      saturation: 1.2,
    });
  });

  it('size the bezel as 0.4 of the short side, between 10 and 56 px', () => {
    expect(defaultBezel(120, 44)).toBeCloseTo(17.6, 12);
    expect(defaultBezel(44, 120)).toBeCloseTo(17.6, 12);
    expect(defaultBezel(240, 160)).toBe(56);
    expect(defaultBezel(400, 300)).toBe(56);
    expect(defaultBezel(20, 20)).toBe(10);
  });

  it('make the glass 0.65 as thick as the bezel is wide', () => {
    expect(defaultThickness(17.6)).toBeCloseTo(11.44, 12);
  });
});

describe('quantisation', () => {
  it('scales the filter so that ±127 levels span ±max', () => {
    expect(displacementScale(32)).toBeCloseTo(64.251969, 6);
    // Byte 255 then decodes to max plus the half level by which 128 misses the middle of 0..255.
    expect(displacementScale(32) * (255 / 255 - 0.5)).toBeCloseTo(32 + 32 / 254, 9);
    expect(displacementScale(32) * (1 / 255 - 0.5)).toBeCloseTo(-32 + 32 / 254, 9);
  });

  it('spreads the channels by ±1 % at the default dispersion, blue furthest', () => {
    const [red, green, blue] = channelScales(50, GLASS_DEFAULTS.dispersion);
    expect(red).toBeCloseTo(49.5, 12);
    expect(green).toBe(50);
    expect(blue).toBeCloseTo(50.5, 12);
    expect(channelScales(50, 0)).toEqual([50, 50, 50]);
  });

  it('measures one map level in device pixels', () => {
    expect(quantizationStep(255, 1)).toBe(1);
    expect(quantizationStep(85, 3)).toBe(1);
    expect(quantizationStep(64, 3)).toBeCloseTo(0.752941, 6);
    expect(quantizationStep(-64, 3)).toBeCloseTo(0.752941, 6);
  });

  it('puts the budget at scale ≤ 255 / DPR', () => {
    expect(isWithinQuantizationBudget(255, 1)).toBe(true);
    expect(isWithinQuantizationBudget(256, 1)).toBe(false);
    expect(isWithinQuantizationBudget(127, 2)).toBe(true);
    expect(isWithinQuantizationBudget(128, 2)).toBe(false);
    expect(isWithinQuantizationBudget(85, 3)).toBe(true);
    expect(isWithinQuantizationBudget(86, 3)).toBe(false);
  });
});

describe('planGlassMaps with defaults', () => {
  const plan = planGlassMaps(BUTTON);

  it('resolves every optical parameter', () => {
    expect(plan.displacement).toEqual({
      kind: 'displacement',
      width: 120,
      height: 44,
      radius: 22,
      shape: 'round',
      bezel: 17.6,
      margin: 0,
      profile: 'convex',
      density: 2,
      ior: 1.5,
      thickness: 11.44,
      dither: false,
    });
    expect(plan.aux).toEqual({ ...plan.displacement, kind: 'aux' });
    expect(plan.band).toEqual({ ...plan.light, kind: 'band' });
    expect(plan.light).toEqual({
      kind: 'light',
      width: 120,
      height: 44,
      radius: 22,
      shape: 'round',
      bezel: 17.6,
      margin: 0,
      profile: 'convex',
      density: 2,
    });
  });

  it('moves the backdrop by a little over half the bezel width at most', () => {
    // 11.44 · tan(θi − θt) at the clamped outline sample of the convex profile.
    expect(plan.maxDisplacement).toBeCloseTo(9.572083, 4);
    expect(plan.maxDisplacement / plan.displacement.bezel).toBeCloseTo(0.5439, 3);
  });

  it('gives the scale of each colour pass', () => {
    expect(plan.channelScales[0]).toBeCloseTo(19.027342, 3);
    expect(plan.channelScales[1]).toBeCloseTo(19.219537, 3);
    expect(plan.channelScales[2]).toBeCloseTo(19.411732, 3);
  });

  it('is within the quantisation budget', () => {
    expect(plan.quantizationStep).toBeCloseTo(0.152249, 4);
    expect(plan.withinBudget).toBe(true);
    expect(planWarnings(plan, 0.1)).toEqual([]);
  });

  it('reads nothing from outside the shape', () => {
    expect(plan.outwardReach).toBe(0);
  });

  it('stays within the budget at DPR 3 with the widest default bezel', () => {
    const wide = planGlassMaps({ width: 400, height: 300, radius: 24, dpr: 3 });
    expect(wide.displacement.bezel).toBe(56);
    expect(wide.displacement.thickness).toBe(36.4);
    expect(wide.quantizationStep).toBeCloseTo(0.726642, 4);
    expect(wide.withinBudget).toBe(true);
    expect(wide.displacement.dither).toBe(false);
  });
});

describe('planGlassMaps limits', () => {
  it('limits bezel and radius to half the short side', () => {
    const tiny = planGlassMaps({ width: 12, height: 30, radius: 99, dpr: 1 });
    expect(tiny.displacement.bezel).toBe(6);
    expect(tiny.displacement.radius).toBe(6);
    expect(tiny.displacement.thickness).toBe(3.9);
  });

  it('reports how far a concave surface reads past the outline', () => {
    const concave = planGlassMaps({ ...BUTTON, profile: 'concave' });
    expect(concave.outwardReach).toBeCloseTo(9.572083, 4);
    expect(planGlassMaps({ ...BUTTON, profile: 'lip' }).outwardReach).toBe(0);
  });

  it('carries the margin into both maps and ignores a negative one', () => {
    const padded = planGlassMaps({ ...BUTTON, margin: 14 });
    expect(padded.displacement.margin).toBe(14);
    expect(padded.light.margin).toBe(14);
    expect(planGlassMaps({ ...BUTTON, margin: -5 }).displacement.margin).toBe(0);
  });

  it('treats a missing pixel ratio as 1', () => {
    expect(planGlassMaps({ ...BUTTON, dpr: 0 }).displacement.density).toBe(1);
    expect(planGlassMaps({ ...BUTTON, dpr: NaN }).displacement.density).toBe(1);
  });
});

describe('planGlassMaps over the budget', () => {
  const thick = planGlassMaps({ width: 400, height: 300, radius: 40, thickness: 60, dpr: 3 });

  it('finds a level wider than a device pixel', () => {
    // 60 · 0.836721 · 255 / 127 · 1.01 · 3 / 255.
    expect(thick.quantizationStep).toBeCloseTo(1.197762, 4);
    expect(thick.withinBudget).toBe(false);
  });

  it('dithers the map at device resolution', () => {
    expect(thick.displacement.dither).toBe(true);
    expect(thick.displacement.density).toBe(3);
  });

  it('is within the budget again at DPR 2', () => {
    const same = planGlassMaps({ width: 400, height: 300, radius: 40, thickness: 60, dpr: 2 });
    expect(same.quantizationStep).toBeCloseTo(0.798508, 4);
    expect(same.withinBudget).toBe(true);
    expect(same.displacement.density).toBe(2);
  });

  it('names the largest thickness that fits', () => {
    const [message] = planWarnings(thick, 0.1);
    expect(message).toContain('thickness 60');
    expect(message).toContain('1.20 device px');
    expect(message).toContain('at or below 50');
  });
});

describe('development warnings', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('warn about a colour spread that reads as copies', () => {
    const plan = planGlassMaps(BUTTON);
    expect(planWarnings(plan, 0.15)).toEqual([]);
    expect(planWarnings(plan, 0.2)).toHaveLength(1);
    const [message] = planWarnings(plan, 0.6);
    expect(message).toContain('dispersion 0.6');
    expect(message).toContain('12 %');
  });

  it('are logged once per message in development and never in production', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    vi.stubEnv('NODE_ENV', 'production');
    expect(isDevelopment()).toBe(false);
    warnOnce('ultra-real-liquid-glass: first');
    expect(warn).not.toHaveBeenCalled();

    vi.stubEnv('NODE_ENV', 'development');
    expect(isDevelopment()).toBe(true);
    warnOnce('ultra-real-liquid-glass: first');
    warnOnce('ultra-real-liquid-glass: first');
    warnOnce('ultra-real-liquid-glass: second');
    expect(warn.mock.calls).toEqual([['ultra-real-liquid-glass: first'], ['ultra-real-liquid-glass: second']]);
  });
});

describe('mapDensity', () => {
  it('follows the device up to 3 for the displacement map, and stays at 1 for low quality', () => {
    expect(mapDensity('displacement', 1, 'auto')).toBe(1);
    expect(mapDensity('displacement', 2, 'auto')).toBe(2);
    expect(mapDensity('displacement', 3, 'auto')).toBe(3);
    expect(mapDensity('displacement', 2.625, 'auto')).toBe(2.625);
    expect(mapDensity('displacement', 3, 'high')).toBe(3);
    expect(mapDensity('displacement', 2.625, 'high')).toBe(2.625);
    expect(mapDensity('displacement', 4, 'high')).toBe(3);
    expect(mapDensity('displacement', 4, 'auto')).toBe(3);
    expect(mapDensity('displacement', 3, 'low')).toBe(1);
  });

  it('caps the light map at 3, at 2 for low quality', () => {
    expect(mapDensity('light', 3, 'auto')).toBe(3);
    expect(mapDensity('light', 4, 'high')).toBe(3);
    expect(mapDensity('light', 1.5, 'auto')).toBe(1.5);
    expect(mapDensity('light', 3, 'low')).toBe(2);
  });

  it('never goes below 1', () => {
    expect(mapDensity('displacement', 0.5, 'auto')).toBe(1);
    expect(mapDensity('light', 0.5, 'auto')).toBe(1);
  });
});

describe('cache keys', () => {
  const base = planGlassMaps(BUTTON);

  it('are equal for equal parameters, whether given or defaulted', () => {
    const explicit = planGlassMaps({
      ...BUTTON,
      shape: 'round',
      bezel: 17.6,
      profile: 'convex',
      ior: 1.5,
      thickness: 11.44,
      dispersion: 0.1,
      margin: 0,
      quality: 'auto',
    });
    expect(explicit.key).toBe(base.key);
    expect(mapKey(explicit.displacement)).toBe(mapKey(base.displacement));
    expect(mapKey(explicit.light)).toBe(mapKey(base.light));
  });

  it('ignore layout noise below a hundredth of a pixel', () => {
    const noisy = planGlassMaps({ ...BUTTON, width: 120.004, height: 43.997 });
    expect(noisy.key).toBe(base.key);
    expect(planGlassMaps({ ...BUTTON, width: 120.02 }).key).not.toBe(base.key);
  });

  it('change with every parameter of the brief, with density and with the rest', () => {
    // Everything is given, so that each variant changes one thing and no default follows it.
    const explicit: GlassOptics = { ...BUTTON, bezel: 12, thickness: 10 };
    const variants: Partial<GlassOptics>[] = [
      { width: 121 },
      { height: 45 },
      { radius: 12 },
      { bezel: 10 },
      { profile: 'squircle' },
      { profile: 'lip' },
      { ior: 1.45 },
      { thickness: 9 },
      { dispersion: 0.4 },
      { dpr: 1 },
      { quality: 'low' },
      { shape: 'squircle' },
      { margin: 4 },
    ];
    const keys = new Set([planGlassMaps(explicit).key]);
    for (const variant of variants) keys.add(planGlassMaps({ ...explicit, ...variant }).key);
    expect(keys.size).toBe(variants.length + 1);
  });

  it('change with every field of a map spec', () => {
    const changed = {
      width: 121,
      height: 45,
      radius: 12,
      shape: 'squircle',
      bezel: 10,
      margin: 4,
      profile: 'lip',
      density: 3,
      ior: 1.45,
      thickness: 9,
      dither: true,
    } as const;
    for (const spec of [base.displacement, base.light]) {
      const fields = Object.keys(spec).filter((field) => field !== 'kind');
      for (const field of fields) {
        const other = { ...spec, [field]: changed[field as keyof typeof changed] };
        expect(mapKey(other), field).not.toBe(mapKey(spec));
      }
    }
    expect(Object.keys(base.displacement)).toHaveLength(12);
    expect(Object.keys(base.light)).toHaveLength(9);
  });

  it('keep the displacement map when only the dispersion changes', () => {
    const spread = planGlassMaps({ ...BUTTON, dispersion: 0.6 });
    expect(spread.key).not.toBe(base.key);
    expect(mapKey(spread.displacement)).toBe(mapKey(base.displacement));
  });

  it('keep the light map when only ior or thickness change', () => {
    const other = planGlassMaps({ ...BUTTON, ior: 1.33, thickness: 6 });
    expect(mapKey(other.light)).toBe(mapKey(base.light));
    expect(mapKey(other.displacement)).not.toBe(mapKey(base.displacement));
  });

  it('tell the four maps of one glass apart', () => {
    const keys = [base.displacement, base.aux, base.light, base.band].map(mapKey);
    expect(new Set(keys).size).toBe(4);
  });

  it('change when dithering switches on', () => {
    const fits = planGlassMaps({ width: 400, height: 300, radius: 40, thickness: 60, dpr: 2 });
    const dithered = planGlassMaps({ width: 400, height: 300, radius: 40, thickness: 60, dpr: 3 });
    expect(mapKey(dithered.displacement)).not.toBe(mapKey(fits.displacement));
  });
});
