import { describe, expect, it } from 'vitest';
import { GLASS_OPTION_DEFAULTS, mergeGlassOptions, resolveGlassOptions } from './options';
import type { GlassOptions } from './options';
import * as presets from './presets';

describe('resolveGlassOptions', () => {
  it('returns the defaults when nothing is set', () => {
    expect(resolveGlassOptions(undefined, {})).toEqual(GLASS_OPTION_DEFAULTS);
  });

  it('leaves the options that follow the element or the theme undefined', () => {
    const resolved = resolveGlassOptions(undefined, {});

    expect(resolved.bezel).toBeUndefined();
    expect(resolved.thickness).toBeUndefined();
    expect(resolved.tintColor).toBeUndefined();
    expect(resolved.source).toBeUndefined();
  });

  it('lays the provider over the defaults, the preset over the provider, the props over the preset', () => {
    const provider: GlassOptions = { frost: 2, tint: 0.5, ior: 1.33, quality: 'low' };
    const own: GlassOptions = { preset: presets.frosted, tint: 0.1 };
    const resolved = resolveGlassOptions(provider, own);

    expect(resolved.tint).toBe(0.1);
    expect(resolved.frost).toBe(presets.frosted.frost);
    expect(resolved.saturation).toBe(presets.frosted.saturation);
    expect(resolved.ior).toBe(1.33);
    expect(resolved.quality).toBe('low');
    expect(resolved.elevation).toBe(GLASS_OPTION_DEFAULTS.elevation);
  });

  it('does not let an undefined prop override the preset or the provider', () => {
    const resolved = resolveGlassOptions(
      { dispersion: 0.7 },
      { preset: presets.frosted, frost: undefined, dispersion: undefined, radius: undefined },
    );

    expect(resolved.frost).toBe(presets.frosted.frost);
    expect(resolved.dispersion).toBe(presets.frosted.dispersion);
    expect(resolved.radius).toBe(GLASS_OPTION_DEFAULTS.radius);
  });

  it('gives the same result for a spread preset and for the preset prop', () => {
    expect(resolveGlassOptions(undefined, { ...presets.thick, frost: 3 })).toEqual(
      resolveGlassOptions(undefined, { preset: presets.thick, frost: 3 }),
    );
  });

  it('keeps numbers inside the range they mean something in', () => {
    const resolved = resolveGlassOptions(undefined, {
      radius: -4,
      frost: -1,
      dispersion: -0.5,
      saturation: -2,
      elevation: -1,
      elasticity: -1,
      tint: 1.5,
      minTint: -0.2,
      specular: 7,
    });

    expect(resolved).toMatchObject({
      radius: 0,
      frost: 0,
      dispersion: 0,
      saturation: 0,
      elevation: 0,
      elasticity: 0,
      tint: 1,
      minTint: 0,
      specular: 1,
    });
  });
});

describe('mergeGlassOptions', () => {
  it('folds the preset of a provider into its value, under the provider own options', () => {
    const merged = mergeGlassOptions({ ior: 1.4 }, { preset: presets.frosted, frost: 3 });

    expect(merged).toEqual({ ...presets.frosted, ior: 1.4, frost: 3 });
    expect(merged).not.toHaveProperty('preset');
  });

  it('lets an inner provider override an outer one option by option', () => {
    const outer = mergeGlassOptions(undefined, { lightAngle: 30, quality: 'high' });
    const inner = mergeGlassOptions(outer, { lightAngle: 120, renderer: undefined });

    expect(inner).toEqual({ lightAngle: 120, quality: 'high' });
  });
});

describe('presets', () => {
  it.each(Object.entries(presets))('%s holds plain values of known options only', (_name, preset) => {
    const known = new Set([...Object.keys(GLASS_OPTION_DEFAULTS), 'bezel', 'thickness', 'tintColor']);

    expect(Object.keys(preset).filter((key) => !known.has(key))).toEqual([]);
    // A preset crosses the server-client boundary as a prop, so it has to survive serialisation.
    expect(JSON.parse(JSON.stringify(preset))).toEqual(preset);
  });

  it('exports the four presets of the brief', () => {
    expect(Object.keys(presets).sort()).toEqual(['clear', 'frosted', 'subtle', 'thick']);
  });

  it('each preset changes something about the default glass', () => {
    const base = resolveGlassOptions(undefined, {});

    for (const preset of Object.values(presets)) {
      expect(resolveGlassOptions(undefined, { preset })).not.toEqual(base);
    }
  });
});
