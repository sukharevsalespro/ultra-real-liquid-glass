export type GlassProfile = 'convex' | 'squircle' | 'concave' | 'lip';

/**
 * Closest the surface is sampled to the outline, as a fraction of the bezel. A dome meets the
 * outline vertically, so its slope is infinite at 0 and the refraction there reaches
 * tan(90° − θt). That peak sits on a line of zero width: taken as the top of the 8-bit range
 * it wastes levels on pixels that do not exist, and the outermost pixel then reads the
 * backdrop from the very extreme of the fold. At 0.02 the convex profile peaks at 0.84 of the
 * thickness instead of 1.02, about one CSS px into a bezel of 56.
 */
export const EDGE_CLAMP = 0.02;

const CONVEX_EXPONENT = 4;
// Piet Hein's superellipse. Its shoulder is softer than the quartic's, so refraction spreads over
// the whole bezel, yet the curvature still vanishes where the dome meets the flat middle; a
// circular arc (exponent 2) would leave a visible line there.
const SQUIRCLE_EXPONENT = 2.5;
const LIP_DEPTH = 0.35;

function domeHeight(x: number, exponent: number): number {
  return (1 - (1 - x) ** exponent) ** (1 / exponent);
}

function domeSlope(x: number, exponent: number): number {
  return ((1 - x) / domeHeight(x, exponent)) ** (exponent - 1);
}

/**
 * Height of the glass surface across the bezel, both in units of the bezel width: x = 0 on the
 * outline, x = 1 where the flat middle begins.
 */
export function profileHeight(profile: GlassProfile, x: number): number {
  const t = Math.min(1, Math.max(0, x));
  switch (profile) {
    case 'convex':
      return domeHeight(t, CONVEX_EXPONENT);
    case 'squircle':
      return domeHeight(t, SQUIRCLE_EXPONENT);
    case 'concave':
      return 1 - domeHeight(t, CONVEX_EXPONENT);
    case 'lip':
      // A dome that sinks by a smootherstep: a ridge near the outline, a shallow dish behind it.
      return domeHeight(t, CONVEX_EXPONENT) - LIP_DEPTH * t * t * t * (t * (6 * t - 15) + 10);
  }
}

/** dh/dx of {@link profileHeight}, sampled no closer to the outline than {@link EDGE_CLAMP}. */
export function profileSlope(profile: GlassProfile, x: number): number {
  const t = Math.min(1, Math.max(EDGE_CLAMP, x));
  switch (profile) {
    case 'convex':
      return domeSlope(t, CONVEX_EXPONENT);
    case 'squircle':
      return domeSlope(t, SQUIRCLE_EXPONENT);
    case 'concave':
      return -domeSlope(t, CONVEX_EXPONENT);
    case 'lip':
      return domeSlope(t, CONVEX_EXPONENT) - LIP_DEPTH * 30 * t * t * (1 - t) * (1 - t);
  }
}
