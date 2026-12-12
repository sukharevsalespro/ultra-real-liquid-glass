import { describe, expect, it } from 'vitest';
import type { SpringConfig } from './integrator';
import { restingSpring, springAtRest, stepSpring } from './integrator';

const UNDER: SpringConfig = { stiffness: 420, damping: 16, mass: 1 };
// Damping ratio exactly 1: c = 2·√(k·m).
const CRITICAL: SpringConfig = { stiffness: 400, damping: 40, mass: 1 };
const OVER: SpringConfig = { stiffness: 400, damping: 120, mass: 1 };
const UNDAMPED: SpringConfig = { stiffness: 420, damping: 0, mass: 1 };

const energy = (x: number, v: number, { stiffness, mass }: SpringConfig) => 0.5 * mass * v * v + 0.5 * stiffness * x * x;

function run(config: SpringConfig, dt: number, steps: number, start = 1, velocity = 0, target = 0) {
  let state: [number, number] = [start, velocity];
  const path: [number, number][] = [state];
  for (let step = 0; step < steps; step++) {
    state = stepSpring(state[0], state[1], target, dt, config);
    path.push(state);
  }
  return path;
}

describe('spring integrator', () => {
  for (const [name, config] of [
    ['under-damped', UNDER],
    ['critically damped', CRITICAL],
    ['over-damped', OVER],
  ] as const) {
    it(`brings a ${name} spring to its target at 60 frames a second`, () => {
      const path = run(config, 1 / 60, 360, 0, 0, 10);
      const [x, v] = path[path.length - 1];
      expect(x).toBeCloseTo(10, 4);
      expect(v).toBeCloseTo(0, 3);
      expect(springAtRest(x - 10, v)).toBe(true);
    });

    for (const dt of [0.1, 1, 30]) {
      it(`keeps a ${name} spring finite and losing energy with steps of ${dt} s`, () => {
        const path = run(config, dt, 200, 1, 25);
        let last = Infinity;
        for (const [x, v] of path) {
          expect(Number.isFinite(x) && Number.isFinite(v)).toBe(true);
          const e = energy(x, v, config);
          expect(e).toBeLessThanOrEqual(last * (1 + 1e-12) + 1e-15);
          last = e;
        }
        expect(Math.abs(path[path.length - 1][0])).toBeLessThan(1e-6);
      });
    }

    it(`lands a ${name} spring in the same place with one long step as with many short ones`, () => {
      const [long] = run(config, 1, 1, 1, -3).slice(-1);
      const [short] = run(config, 0.001, 1000, 1, -3).slice(-1);
      expect(long[0]).toBeCloseTo(short[0], 9);
      expect(long[1]).toBeCloseTo(short[1], 8);
    });
  }

  it('makes an under-damped spring overshoot and ring down, each swing smaller', () => {
    const path = run(UNDER, 1 / 240, 600, 1);
    const peaks: number[] = [];
    for (let index = 1; index < path.length - 1; index++) {
      const [a, b, c] = [path[index - 1][0], path[index][0], path[index + 1][0]];
      if (Math.abs(b) > Math.abs(a) && Math.abs(b) >= Math.abs(c)) peaks.push(b);
    }
    expect(peaks[0]).toBeLessThan(0);
    expect(peaks.length).toBeGreaterThan(2);
    for (let index = 1; index < peaks.length; index++) {
      expect(Math.sign(peaks[index])).toBe(-Math.sign(peaks[index - 1]));
      expect(Math.abs(peaks[index])).toBeLessThan(Math.abs(peaks[index - 1]));
    }
  });

  it('never crosses the target when critically or over-damped and released from rest', () => {
    for (const config of [CRITICAL, OVER]) {
      for (const [x] of run(config, 1 / 60, 300, 1)) expect(x).toBeGreaterThanOrEqual(0);
    }
  });

  it('settles a critically damped spring faster than an over-damped one', () => {
    const settle = (config: SpringConfig) => run(config, 1 / 60, 600, 1).findIndex(([x, v]) => springAtRest(x, v));
    expect(settle(CRITICAL)).toBeLessThan(settle(OVER));
  });

  it('keeps an undamped spring swinging with constant energy, however long the step', () => {
    for (const dt of [1 / 60, 0.1, 1]) {
      const path = run(UNDAMPED, dt, 1000, 1, 5);
      const start = energy(1, 5, UNDAMPED);
      for (const [x, v] of path) expect(energy(x, v, UNDAMPED) / start).toBeCloseTo(1, 9);
    }
  });

  it('survives degenerate settings: no mass, no stiffness, no damping at all', () => {
    for (const config of [
      { stiffness: 420, damping: 16, mass: 0 },
      { stiffness: 0, damping: 16, mass: 1 },
      { stiffness: 0, damping: 0, mass: 1 },
      { stiffness: -5, damping: -5, mass: -1 },
    ]) {
      for (const [x, v] of run(config, 1, 10, 1, 2)) expect(Number.isFinite(x) && Number.isFinite(v)).toBe(true);
    }
    // Without stiffness the velocity just decays: x → x₀ + v₀·m/c.
    const [glide] = run({ stiffness: 0, damping: 4, mass: 2 }, 1, 50, 1, 2).slice(-1);
    expect(glide[0]).toBeCloseTo(2, 9);
    // With nothing at all the spring is a body in free flight.
    expect(stepSpring(1, 2, 0, 3, { stiffness: 0, damping: 0, mass: 1 })).toEqual([7, 2]);
  });

  it('makes any spring a user gives come to rest, keeping a sound one as it is', () => {
    expect(restingSpring({ stiffness: 600 }, UNDER)).toEqual({ stiffness: 600, damping: 16, mass: 1 });
    for (const given of [
      { damping: 0 },
      { damping: Number.NaN },
      { stiffness: Number.NaN },
      { stiffness: 0, damping: 0 },
      { stiffness: Number.POSITIVE_INFINITY, mass: -1 },
    ]) {
      const config = restingSpring(given, UNDER);
      expect(Object.values(config).every(Number.isFinite)).toBe(true);
      // Damping ratio of at least 0.05: the spring settles within the frames of a few seconds.
      expect(config.damping / (2 * Math.sqrt(config.stiffness * config.mass))).toBeGreaterThanOrEqual(0.05 - 1e-12);
      const settled = run(config, 1 / 60, 600, 0.05).findIndex(([x, v]) => springAtRest(x, v));
      expect(settled).toBeGreaterThan(0);
    }
  });
});
