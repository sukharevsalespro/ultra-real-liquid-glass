import type { GlassPreset } from './options';

// This module has no runtime imports on purpose: the presets are exported from the main entry
// outside the 'use client' boundary, so a Server Component can read and spread them.

/** Sharp, untinted and without a halo behind text; the optics do the work. Not for text over busy backdrops. */
export const clear: GlassPreset = { frost: 0, tint: 0.03, minTint: 0, saturation: 1.15 };

/**
 * A blurred, milkier pane for text-heavy surfaces. Dispersion would only smear into the blur, and
 * the blur already separates text from the backdrop, so the halo behind text is light.
 */
export const frosted: GlassPreset = {
  frost: 14,
  tint: 0.22,
  minTint: 0.15,
  saturation: 1.6,
  dispersion: 0,
  specular: 0.6,
};

/**
 * A deep lens: a rim as wide as half a card, the softer squircle shoulder that bends over most of
 * it, and a visible colour fringe. Thickness 40 keeps one map level under a device pixel up to
 * DPR 3, so the rim is not dithered; on controls lower than 96 px the bezel is the whole half.
 */
export const thick: GlassPreset = {
  bezel: 48,
  thickness: 40,
  profile: 'squircle',
  dispersion: 0.18,
  elevation: 1.4,
};

/** A thin sheet that barely bends; for large panels. */
export const subtle: GlassPreset = {
  bezel: 10,
  thickness: 8,
  dispersion: 0.05,
  specular: 0.5,
  elevation: 0.5,
};
