import { useSyncExternalStore } from 'react';
import { clear, frosted, subtle, thick } from 'ultra-real-liquid-glass';
import type { GlassOptions } from 'ultra-real-liquid-glass';

const NUMBERS = [
  'radius',
  'bezel',
  'ior',
  'thickness',
  'dispersion',
  'frost',
  'tint',
  'minTint',
  'saturation',
  'specular',
  'lightAngle',
  'elevation',
  'elasticity',
] as const;
const WORDS = ['shape', 'profile', 'renderer', 'quality', 'theme', 'tintColor'] as const;
const PRESETS = { clear, frosted, subtle, thick };

export const FIGURES = {
  pill: { width: 200, height: 56, radius: 28 },
  circle: { width: 96, height: 96, radius: 48 },
  card: { width: 240, height: 160, radius: 28 },
} as const;

export interface HarnessParams {
  scene: string;
  figure: keyof typeof FIGURES;
  /** Render the backdrop alone, for a reference shot of what lies under the glass. */
  bare: boolean;
  /** Remove the inner shade, so that the colours in the rim are the backdrop's and nothing else. */
  unshaded: boolean;
  label: string;
  options: GlassOptions;
}

function subscribe(listener: () => void): () => void {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

const address = () => location.search + location.hash;

/**
 * Reads the stand's settings from the address: `?harness=<scene>&figure=pill&dispersion=0…`.
 * The same keys after `#` override the query and apply without a reload, which is how a test
 * changes one option of a mounted glass.
 */
export function useHarnessParams(): HarnessParams {
  const current = useSyncExternalStore(subscribe, address);
  const [query, hash = ''] = current.split('#');
  const values = new URLSearchParams(query);
  for (const [key, value] of new URLSearchParams(hash)) values.set(key, value);

  const options: Record<string, unknown> = {};
  for (const key of NUMBERS) {
    const value = values.get(key);
    if (value !== null) options[key] = Number(value);
  }
  for (const key of WORDS) {
    const value = values.get(key);
    if (value !== null) options[key] = value;
  }
  if (values.has('lightFollowsPointer')) options.lightFollowsPointer = values.get('lightFollowsPointer') !== '0';
  const preset = values.get('preset');
  if (preset && preset in PRESETS) options.preset = PRESETS[preset as keyof typeof PRESETS];

  const figure = values.get('figure');
  return {
    scene: values.get('harness') ?? 'gallery',
    figure: figure && figure in FIGURES ? (figure as keyof typeof FIGURES) : 'pill',
    bare: values.has('bare'),
    unshaded: values.has('unshaded'),
    label: values.get('label') ?? '',
    options: options as GlassOptions,
  };
}
