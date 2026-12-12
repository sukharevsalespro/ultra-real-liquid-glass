import { GLASS_DEFAULTS, clear, frosted, subtle, thick } from 'ultra-real-liquid-glass';
import { GROUPS } from '../../../packages/ultra-real-liquid-glass/src/tuning-controls';
import type { Tunable } from '../../../packages/ultra-real-liquid-glass/src/tuning-controls';
import type { GlassOptions, GlassPreset, GlassTheme } from 'ultra-real-liquid-glass';

export const PRESETS = { clear, frosted, thick, subtle } as const satisfies Record<string, GlassPreset>;
export type PresetName = keyof typeof PRESETS;

export { GROUPS };
export type { ChoiceControl, ColorControl, Control, NumberControl, ToggleControl, Tunable } from '../../../packages/ultra-real-liquid-glass/src/tuning-controls';

/** The order of the props in the copied JSX: the order of the panel. */
export const TUNABLE_KEYS = GROUPS.flatMap(({ controls }) => controls.map(({ key }) => key));

/** Captions on frosted plates inside the glass: as the scene suits (over text, yes), always, never. */
export type Plates = 'auto' | 'on' | 'off';

export interface PanelState {
  preset: PresetName | null;
  /** Options set by hand, over the preset. `theme` unset means "whatever suits the scene". */
  own: Tunable;
  plates: Plates;
}

export const INITIAL_PANEL: PanelState = { preset: null, own: {}, plates: 'auto' };

/** What the glass uses for `key` when the panel leaves it alone: the preset's value or the default. */
function baseValue<K extends keyof Tunable>(state: PanelState, key: K, sceneTheme: GlassTheme): Tunable[K] {
  const preset: Tunable | undefined = state.preset ? PRESETS[state.preset] : undefined;
  if (preset?.[key] !== undefined) return preset[key];
  if (key === 'theme') return sceneTheme as Tunable[K];
  return (GLASS_DEFAULTS as Tunable)[key];
}

export function effectiveValue<K extends keyof Tunable>(state: PanelState, key: K, sceneTheme: GlassTheme): Tunable[K] {
  return state.own[key] ?? baseValue(state, key, sceneTheme);
}

/** The options every glass of the stage receives. */
export function glassOptions(state: PanelState, sceneTheme: GlassTheme): GlassOptions {
  return {
    ...(state.preset && { preset: PRESETS[state.preset] }),
    ...state.own,
    theme: effectiveValue(state, 'theme', sceneTheme),
  };
}
