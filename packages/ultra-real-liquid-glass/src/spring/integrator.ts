export interface SpringConfig {
  /** Pull towards the target per unit of distance. */
  stiffness: number;
  /** Drag per unit of velocity. */
  damping: number;
  mass: number;
}

/**
 * Advances a damped spring towards `target` by `dt` seconds and returns the new position and
 * velocity. The step is the exact solution of m·x″ + c·x′ + k·x = 0 over the interval, in its
 * under-, critically or over-damped form, not a numerical integration: any dt lands where the
 * physics puts it, energy never grows, and a frame of 0.1 s or a stalled tab of several seconds
 * cannot make the spring explode as an explicit Euler step does past dt = 2/ω.
 */
export function stepSpring(
  position: number,
  velocity: number,
  target: number,
  dt: number,
  { stiffness, damping, mass }: SpringConfig,
): [position: number, velocity: number] {
  const m = Math.max(mass, 1e-6);
  const w2 = Math.max(stiffness, 0) / m;
  // Decay rate ζω₀ and the discriminant of the characteristic equation r² + 2ar + ω₀² = 0.
  const a = Math.max(damping, 0) / (2 * m);
  const d = a * a - w2;
  const x = position - target;
  const v = velocity;
  let nx: number;
  let nv: number;
  if (Math.abs(d) <= 1e-9 * Math.max(w2, a * a, 1e-12)) {
    const e = Math.exp(-a * dt);
    const b = v + a * x;
    nx = e * (x + b * dt);
    nv = e * (v - a * b * dt);
  } else if (d < 0) {
    const wd = Math.sqrt(-d);
    const e = Math.exp(-a * dt);
    const c = Math.cos(wd * dt);
    const s = Math.sin(wd * dt);
    nx = e * (x * c + ((v + a * x) / wd) * s);
    nv = e * (v * c - ((a * v + w2 * x) / wd) * s);
  } else {
    // The slow root as ω₀²/r₂ rather than −a + √d, which cancels to nothing when a ≫ ω₀.
    const r2 = -a - Math.sqrt(d);
    const r1 = w2 / r2;
    const c2 = (v - r1 * x) / (r2 - r1);
    const c1 = x - c2;
    const e1 = Math.exp(r1 * dt);
    const e2 = Math.exp(r2 * dt);
    nx = c1 * e1 + c2 * e2;
    nv = r1 * c1 * e1 + r2 * c2 * e2;
  }
  return [target + nx, nv];
}

/** Lowest damping ratio of a spring given by the user: at 0.05 a swing is 0.73 of the one before. */
const MIN_DAMPING_RATIO = 0.05;

/**
 * The spring a user asked for, made to come to rest: a stiffness or mass that is not a positive
 * finite number, or a damping that is not a finite number of at least 0, takes the value of
 * `fallback`, and the damping is raised to {@link MIN_DAMPING_RATIO} of critical. Without that an
 * undamped spring never rests and the frame loop never stops (review: damping 0 and stiffness NaN
 * ran past 100 000 frames).
 */
export function restingSpring(given: Partial<SpringConfig>, fallback: SpringConfig): SpringConfig {
  const positive = (value: number | undefined, otherwise: number) =>
    value !== undefined && Number.isFinite(value) && value > 0 ? value : otherwise;
  const stiffness = positive(given.stiffness, fallback.stiffness);
  const mass = positive(given.mass, fallback.mass);
  const damping =
    given.damping !== undefined && Number.isFinite(given.damping) && given.damping >= 0 ? given.damping : fallback.damping;
  return { stiffness, mass, damping: Math.max(damping, 2 * MIN_DAMPING_RATIO * Math.sqrt(stiffness * mass)) };
}

/** Whether a spring this close to its target and this slow can be snapped to it unseen. */
export function springAtRest(offset: number, velocity: number, tolerance = 5e-4): boolean {
  return Math.abs(offset) < tolerance && Math.abs(velocity) < tolerance * 10;
}
