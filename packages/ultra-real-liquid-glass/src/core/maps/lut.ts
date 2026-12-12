import type { GlassProfile } from '../math/profiles';
import { EDGE_CLAMP, profileSlope } from '../math/profiles';
import { refractionOffset } from '../math/snell';

/** Samples across the bezel, from the outline (index 0) to the flat middle (last index). */
export const LUT_SIZE = 256;

const LINE_FADE_PX = 1.5;
const GLOW_PX = 7;
const GLOW = 0.14;
const FILTER_TAPS = 8;
const BAND = 0.16;
const BAND_CENTRE = 0.45;
const BAND_HALF = 0.3;
/** Stretch at which the blur starts to take over towards the outline, and where it is whole. */
const SQUEEZE_FROM = 1.4;
const SQUEEZE_TO = 2.6;
/**
 * Stretch at which it starts towards the fold of the image, and where it is whole. On the side of
 * the middle it starts earlier: from 0.35 there the band magnified at the fold ended in a jump of
 * 173 levels between two device pixels over the grid at DPR 3 (WebGL: 138). On the side of the
 * outline the mirrored band between the fold and the squeeze stays sharp.
 */
const FOLD_FROM = 0.35;
const FOLD_FROM_INSIDE = 0.7;
const FOLD_TO = 0.1;
/**
 * Half-width in CSS px over which the blur weight eases in and out. Over a fraction of a pixel,
 * as before, the fold read as a grey band with a hard outline (review, grid at DPR 3).
 */
const EASE_PX = 2;
/** Fraction of the bezel over which the colour channels start to part. */
const FRINGE_FROM = 0.04;
const FRINGE_TO = 0.12;

/** Displacement in CSS px across the bezel; positive values point into the shape. */
export function displacementLut(
  profile: GlassProfile,
  ior: number,
  thickness: number,
): Float32Array {
  const lut = new Float32Array(LUT_SIZE);
  for (let i = 0; i < LUT_SIZE; i++) {
    lut[i] = refractionOffset(profileSlope(profile, i / (LUT_SIZE - 1)), ior, thickness);
  }
  return lut;
}

export function lutPeak(lut: Float32Array): number {
  let peak = 0;
  for (const value of lut) peak = Math.max(peak, Math.abs(value));
  return peak;
}

/**
 * How far past the outline the displacement reaches, in CSS px: a surface that falls towards
 * the middle (concave, the dish of a lip) bends rays outwards, and a pixel `depth` px inside the
 * shape then reads the backdrop `-offset - depth` px outside it. Zero for a dome.
 */
export function outwardReach(lut: Float32Array, bezel: number): number {
  let reach = 0;
  for (let i = 0; i < lut.length; i++) {
    reach = Math.max(reach, -lut[i] - (i / (lut.length - 1)) * bezel);
  }
  return reach;
}

/**
 * Strength of the specular line across the bezel, 0..1, before the facing term.
 *
 * Full over the first device pixel and gone 1.5 CSS px further in, so the line is as sharp as
 * the screen allows at any pixel ratio and as wide as the one measured on iOS (fades within
 * about 1.2 px, docs/RESEARCH.md §1.4). Where the dome drops steeply enough, Schlick's grazing
 * factor (1 − cos θ)⁵ of the same surface normal the refraction uses takes over: the glass turns
 * into a mirror there. A faint glow continues a few px inwards.
 *
 * `footprint` is the size of one map pixel in CSS px, which is also the device pixel the line
 * is sharp to: the profile is averaged over it, because a point sample of a line this thin
 * flickers along a curved outline.
 */
export function lightLut(profile: GlassProfile, bezel: number, footprint: number): Float32Array {
  const lut = new Float32Array(LUT_SIZE);
  const glowWidth = Math.min(GLOW_PX, bezel);
  for (let i = 0; i < LUT_SIZE; i++) {
    let sum = 0;
    for (let tap = 0; tap < FILTER_TAPS; tap++) {
      const depth = Math.min(
        bezel,
        Math.max(0, (i / (LUT_SIZE - 1)) * bezel + footprint * ((tap + 0.5) / FILTER_TAPS - 0.5)),
      );
      const slope = profileSlope(profile, depth / bezel);
      const grazing = (1 - 1 / Math.sqrt(1 + slope * slope)) ** 5;
      const line = Math.max(0, 1 - Math.max(0, depth - footprint) / LINE_FADE_PX) ** 2;
      const glow = Math.max(0, 1 - depth / glowWidth) ** 2;
      sum += Math.max(grazing, line) + GLOW * glow;
    }
    lut[i] = Math.min(1, sum / FILTER_TAPS);
  }
  return lut;
}

/**
 * A soft band across the middle of the bezel, peaking at 0.45 of it and gone by 0.15 and 0.75,
 * at 0.16 of the line. Lit on the side facing the light and, as much, on the far side: there
 * it stands for light that has crossed the glass and leaves through the far slope, which keeps
 * the far side bright instead of shaded (owner's v4 and v5 were rejected for dark outlines).
 */
export function bandLut(): Float32Array {
  const lut = new Float32Array(LUT_SIZE);
  for (let i = 0; i < LUT_SIZE; i++) {
    const from = Math.abs(i / (LUT_SIZE - 1) - BAND_CENTRE) / BAND_HALF;
    lut[i] = from < 1 ? (BAND * (1 + Math.cos(Math.PI * from))) / 2 : 0;
  }
  return lut;
}

/**
 * Weights for the filter across the bezel, from a displacement table in CSS px:
 *
 *   blur        how much of the image is taken from a backdrop blurred along the normal. Along
 *               the normal the backdrop seen at depth δ comes from δ + d(δ), stretched by
 *               |1 + d′(δ)|. Chromium's feDisplacementMap reads the nearest pixel, so where
 *               that is well above 1 (squeezed towards the outline) fine detail aliases into
 *               dots and dashes, and where it nears 0 (magnified at the fold) single pixels
 *               grow into blocks. Both get the blurred backdrop, easing in and out over a few
 *               px; the rest stays sharp.
 *   dispersion  where the colour channels may part: not in the squeezed band at the outline,
 *               where a 1 % spread of a 30 px shift is a whole device pixel of a picture squeezed
 *               five-fold, i.e. single-colour copies; and not where the image is blurred.
 */
export function auxLuts(
  displacement: Float32Array,
  bezel: number,
): { blur: Float32Array; dispersion: Float32Array } {
  const sample = bezel / (LUT_SIZE - 1);
  const raw = new Float32Array(LUT_SIZE);
  const ease = (t: number) => {
    const clamped = Math.min(1, Math.max(0, t));
    return clamped * clamped * (3 - 2 * clamped);
  };
  for (let i = 0; i < LUT_SIZE; i++) {
    const below = displacement[Math.max(0, i - 1)];
    const above = displacement[Math.min(LUT_SIZE - 1, i + 1)];
    const signed = 1 + (above - below) / (2 * sample);
    const stretch = Math.abs(signed);
    // Positive on the side of the middle, negative where the image is mirrored.
    const from = signed > 0 ? FOLD_FROM_INSIDE : FOLD_FROM;
    raw[i] = Math.max(
      ease((stretch - SQUEEZE_FROM) / (SQUEEZE_TO - SQUEEZE_FROM)),
      ease((from - stretch) / (from - FOLD_TO)),
    );
  }
  // Inside EDGE_CLAMP the table holds still (a plain shift), but the pixels there sample the
  // squeezed picture just behind it.
  const first = Math.ceil(EDGE_CLAMP * (LUT_SIZE - 1)) + 1;
  for (let i = 0; i < first; i++) raw[i] = raw[first];
  // Widened by half the ease, so that a full weight stays full, then eased with a raised cosine:
  // a hard step from sharp to blurred reads as a line of its own.
  const reach = Math.max(1, Math.round(EASE_PX / sample));
  const wide = new Float32Array(LUT_SIZE);
  for (let i = 0; i < LUT_SIZE; i++) {
    for (let j = Math.max(0, i - (reach >> 1)); j <= Math.min(LUT_SIZE - 1, i + (reach >> 1)); j++) {
      wide[i] = Math.max(wide[i], raw[j]);
    }
  }
  const blur = new Float32Array(LUT_SIZE);
  const dispersion = new Float32Array(LUT_SIZE);
  for (let i = 0; i < LUT_SIZE; i++) {
    let sum = 0;
    let weight = 0;
    for (let j = -reach; j <= reach; j++) {
      const tap = 1 + Math.cos((Math.PI * j) / (reach + 1));
      sum += tap * wide[Math.min(LUT_SIZE - 1, Math.max(0, i + j))];
      weight += tap;
    }
    blur[i] = sum / weight;
    const t = Math.min(1, Math.max(0, (i / (LUT_SIZE - 1) - FRINGE_FROM) / (FRINGE_TO - FRINGE_FROM)));
    dispersion[i] = t * t * (3 - 2 * t) * (1 - blur[i]);
  }
  return { blur, dispersion };
}
