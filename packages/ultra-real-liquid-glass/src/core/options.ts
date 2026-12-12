import type { GlassQuality } from './maps/plan';
import { GLASS_DEFAULTS as OPTICS_DEFAULTS } from './math/defaults';
import type { GlassShape } from './math/field';
import type { GlassProfile } from './math/profiles';
import type { GlassRenderer } from './renderer';
import type { GlassSource } from './webgl-seam';

/**
 * Which way the content on the glass is coloured: dark text (`light`) or light text (`dark`).
 * Over a backdrop the WebGL renderer measures, the backdrop decides instead (see `minTint`).
 */
export type GlassTheme = 'light' | 'dark' | 'auto';

export interface GlassOptions {
  /** Corner radius in CSS px; set as `border-radius` and limited to half the short side. */
  radius?: number;
  /** Circular corners, or superellipse corners where the browser has `corner-shape`. */
  shape?: GlassShape;
  /** Width of the curved rim in CSS px. By default 0.4 of the short side, between 10 and 56. */
  bezel?: number;
  /** Cross-section of the rim. */
  profile?: GlassProfile;
  /** Index of refraction. */
  ior?: number;
  /** Depth of the glass in CSS px: how far the rim bends the backdrop. By default 0.65 of the bezel. */
  thickness?: number;
  /** Spread of the colour channels, in tenths: 0.1 moves red 1 % less and blue 1 % more. */
  dispersion?: number;
  /** Blur of the backdrop in CSS px. */
  frost?: number;
  /** Opacity of the tint over the whole glass, 0..1. White by default: glass reflects a little. */
  tint?: number;
  /** Colour of the tint of the glass body. */
  tintColor?: string;
  /**
   * Strength of the halo behind text on the glass: a soft glow around each glyph with a faint
   * stroke inside it, white around dark text (`theme: 'light'`) and black around light text
   * (`'dark'`). The glass itself stays clear. The default keeps text on the glass at WCAG AA
   * contrast over the demo backdrops; 0 removes it.
   *
   * Over a `source` the WebGL renderer measures the backdrop under the glass, and the core picks
   * the text colour (`--glass-text`, white or #111, and the colour of the glass's own text) and
   * the halo from it: the halo is then as strong as the darkest or brightest tenth of the backdrop
   * needs, none where the text holds without it, scaled by `minTint` against its default. A
   * colour the page sets on the glass (a class, an inline style) wins over the core's, and the
   * halo is then sized for that colour.
   */
  minTint?: number;
  /** Saturation of the backdrop, 1 leaves it as it is. */
  saturation?: number;
  /** Strength of the highlight on the rim, 0..1. */
  specular?: number;
  /** Direction the light comes from, in degrees clockwise from straight up; -45 is top left. */
  lightAngle?: number;
  /**
   * The light turns towards the pointer: a mouse that hovers or a finger that touches, and stays
   * where it was left; it does not move by itself. Off under `prefers-reduced-motion`, and
   * `false` keeps it at `lightAngle`.
   */
  lightFollowsPointer?: boolean;
  /** Height above the page, which scales the outer shadow; 0 removes it. */
  elevation?: number;
  /**
   * Strength of the spring response to a press and a drag; 0 keeps the glass rigid. Off under
   * `prefers-reduced-motion`.
   */
  elasticity?: number;
  /** `auto` picks by what the browser can do; a mode the browser cannot do is not forced. */
  renderer?: GlassRenderer | 'auto';
  /**
   * How much the SVG renderer spends on a frame. `auto` and `low` build the light filter: one
   * pass over a displacement map of 1 map px per CSS px, no colour fringe. `high` builds the full
   * one: maps at the density of the screen (up to 3), the squeezed parts of the rim softened and
   * the channels parted by `dispersion`. The browser runs the filter of every glass in view again
   * on every frame the page changes, and the full one cost a phone and a desktop their 60 frames
   * a second, so it is for the page to ask for. The WebGL renderer draws `auto` at full quality.
   */
  quality?: GlassQuality;
  theme?: GlassTheme;
  /** The backdrop as an image, video or canvas element; lets the WebGL renderer bend it. */
  source?: GlassSource;
  /** A set of options the other props override. */
  preset?: GlassPreset;
}

/** Plain values only, so a preset can cross from a Server Component into a client one. */
export type GlassPreset = Omit<GlassOptions, 'preset' | 'source'>;

type Optional = 'bezel' | 'thickness' | 'tintColor' | 'source';

export type ResolvedGlassOptions = Required<Omit<GlassOptions, 'preset' | Optional>> &
  Pick<GlassOptions, Optional>;

/**
 * Defaults of every option that has a fixed one. `bezel` and `thickness` follow the size of the
 * element and `tintColor` follows the theme, so they are absent here.
 */
export const GLASS_OPTION_DEFAULTS = {
  ...OPTICS_DEFAULTS,
  radius: 24,
  tint: 0.04,
  minTint: 0.6,
  specular: 0.9,
  lightAngle: -45,
  lightFollowsPointer: true,
  elevation: 1,
  elasticity: 1,
  renderer: 'auto',
  quality: 'auto',
  theme: 'light',
} as const satisfies Omit<ResolvedGlassOptions, Optional>;

function defined<T extends object>(values: T | undefined): Partial<T> {
  const result: Partial<T> = {};
  if (values) {
    for (const key of Object.keys(values) as (keyof T)[]) {
      if (values[key] !== undefined) result[key] = values[key];
    }
  }
  return result;
}

/**
 * Lays `next` over `base`: the preset of `next` first, then its own options. An option that is
 * undefined never overrides, so `<Glass {...props} />` with optional props keeps the preset.
 */
export function mergeGlassOptions(base: GlassOptions | undefined, next: GlassOptions): GlassOptions {
  const { preset, ...own } = next;
  return { ...defined(base), ...defined(preset), ...defined(own) };
}

const atLeastZero = (value: number): number => Math.max(0, value);
const unit = (value: number): number => Math.min(1, Math.max(0, value));

/** Defaults, then what the provider set, then the preset, then the element's own options. */
export function resolveGlassOptions(
  inherited: GlassOptions | undefined,
  own: GlassOptions,
): ResolvedGlassOptions {
  const merged: ResolvedGlassOptions = {
    ...GLASS_OPTION_DEFAULTS,
    ...mergeGlassOptions(inherited, own),
  };
  return {
    ...merged,
    radius: atLeastZero(merged.radius),
    dispersion: atLeastZero(merged.dispersion),
    frost: atLeastZero(merged.frost),
    saturation: atLeastZero(merged.saturation),
    elevation: atLeastZero(merged.elevation),
    elasticity: atLeastZero(merged.elasticity),
    tint: unit(merged.tint),
    minTint: unit(merged.minTint),
    specular: unit(merged.specular),
  };
}
