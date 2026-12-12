/**
 * `scale` for feDisplacementMap when a map byte c encodes a displacement d as
 * c = 128 + round(127 · d / max). The filter shifts by scale · (c / 255 − 0.5), so the full
 * ±127 levels reach ±max only with scale = max · 255 / 127, not with scale = max.
 */
export function displacementScale(maxDisplacement: number): number {
  return (maxDisplacement * 255) / 127;
}

/**
 * Scales of the red, green and blue passes. `dispersion` is the spread in tenths: 0.2 moves
 * red 2 % less and blue 2 % more than green, the order of real glass.
 */
export function channelScales(scale: number, dispersion: number): [number, number, number] {
  const spread = 0.1 * dispersion;
  return [scale * (1 - spread), scale, scale * (1 + spread)];
}

/**
 * Device pixels the backdrop jumps between two adjacent map levels. Chromium's
 * feDisplacementMap reads the nearest pixel without interpolation, so above 1 every level
 * of the 8-bit map becomes a visible step (docs/RESEARCH.md §3.3, §6.4).
 */
export function quantizationStep(scale: number, dpr: number): number {
  return (Math.abs(scale) * dpr) / 255;
}

export function isWithinQuantizationBudget(scale: number, dpr: number): boolean {
  return quantizationStep(scale, dpr) <= 1;
}
