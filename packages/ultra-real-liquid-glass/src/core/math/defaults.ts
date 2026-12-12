/**
 * Defaults taken from docs/RESEARCH.md §6.5, except the dispersion and the size of the rim.
 * `frost` and `saturation` are not used by the maps; they live here so that every default of
 * the glass has one source.
 *
 * Dispersion is half of what the research suggested: red and blue 2 % apart, about the spread
 * of flint glass. At 4 % a thin line of the backdrop seen through the steepest part of a 32 px
 * rim came apart into single-colour copies, a cyan or yellow hairline along a whole side of
 * the glass (seen over the grid backdrop of the test stand at a pixel ratio of 3).
 */
export const GLASS_DEFAULTS = {
  profile: 'convex',
  shape: 'round',
  ior: 1.5,
  dispersion: 0.1,
  frost: 0,
  saturation: 1.2,
} as const;

/**
 * 0.4 of the short side, between 10 and 56 px. The research suggested 0.3 and at most 32 px,
 * and on screen that rim was too narrow to read as thick glass: the bend sat in the outer
 * 4–12 px with a 7.8-fold squeeze in the first CSS px. The accepted probe of the previous
 * generation bent the backdrop over 0.36 of the short side.
 */
export function defaultBezel(width: number, height: number): number {
  return Math.min(56, Math.max(10, 0.4 * Math.min(width, height)));
}

/**
 * Glass about two thirds as thick as its bezel is wide: a wide, shallow rim. The backdrop moves
 * by up to 0.84 · thickness at the outline (convex profile, ior 1.5, see EDGE_CLAMP), 0.54 of the
 * bezel, and with the 56 px cap of the bezel one level of the 8-bit map stays at 0.73 of a
 * device pixel at DPR 3.
 */
export function defaultThickness(bezel: number): number {
  return 0.65 * bezel;
}
