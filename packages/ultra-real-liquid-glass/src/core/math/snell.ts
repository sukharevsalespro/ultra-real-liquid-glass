/**
 * Angle between the refracted ray and the surface normal, in radians, for a ray entering a
 * medium of the given relative index. NaN when there is no refracted ray: past the critical
 * angle of an index below 1 (total internal reflection) or for an index that is not positive.
 */
export function refractionAngle(incidence: number, ior: number): number {
  if (!(ior > 0)) return NaN;
  const sine = Math.sin(incidence) / ior;
  return Math.abs(sine) > 1 ? NaN : Math.asin(sine);
}

/**
 * How far a ray that travels straight down lands from its entry point after crossing glass of
 * the given thickness, when the surface there has the given slope: thickness · tan(θi − θt).
 * Positive towards the rising side of the surface. Zero when the ray is totally reflected.
 */
export function refractionOffset(slope: number, ior: number, thickness: number): number {
  const incidence = Math.atan(slope);
  const refracted = refractionAngle(incidence, ior);
  return Number.isNaN(refracted) ? 0 : thickness * Math.tan(incidence - refracted);
}
