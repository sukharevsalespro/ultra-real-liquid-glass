import { describe, expect, it } from 'vitest';
import type { FieldGeometry, GlassShape } from '../math/field';
import { edgeField, fieldGeometry } from '../math/field';
import type { GlassProfile } from '../math/profiles';
import type { LobeStop } from './light';
import { lobeAlpha, lobeGradient, lobeStops } from './light';
import type { LightMapSpec } from './plan';

interface Light {
  x: number;
  y: number;
  back?: number;
}

function spec(
  width: number,
  height: number,
  radius: number,
  bezel: number,
  shape: GlassShape = 'round',
  profile: GlassProfile = 'convex',
): LightMapSpec {
  return { kind: 'light', width, height, radius, shape, bezel, margin: 0, profile, density: 2 };
}

/** The alpha lobeGradient gives a stop. */
function alphaOf(stop: LobeStop, light: Light): number {
  return lobeAlpha(stop.x * light.x + stop.y * light.y, light.back ?? 0);
}

/** CSS angle of a point seen from the centre of the box: 0 is up, clockwise, in degrees. */
function angleOf(x: number, y: number): number {
  return ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360;
}

/**
 * What the conic gradient paints at a point, as a browser computes it: the alpha of white
 * interpolated linearly in angle between the two neighbouring stops.
 */
function lobeAt(stops: LobeStop[], x: number, y: number, light: Light): number {
  const angle = angleOf(x, y);
  const next = stops.findIndex((stop) => stop.position >= angle);
  if (next === 0) return alphaOf(stops[0], light);
  if (next < 0) return alphaOf(stops[stops.length - 1], light);
  const from = stops[next - 1];
  const to = stops[next];
  const share = (angle - from.position) / (to.position - from.position);
  return alphaOf(from, light) * (1 - share) + alphaOf(to, light) * share;
}

function field(geometry: FieldGeometry, quartic: boolean, x: number, y: number): number[] {
  const out = [0, 0, 0, 0];
  edgeField(x, y, geometry.halfW, geometry.halfH, geometry.radius, geometry.fieldRadius, geometry.bezel, quartic, out);
  return out;
}

/**
 * The point on the ray from the centre at the given CSS angle that lies `depth` px inside the
 * outline, by bisection.
 */
function rimPoint(
  geometry: FieldGeometry,
  quartic: boolean,
  degrees: number,
  depth: number,
): [number, number] {
  const angle = (degrees * Math.PI) / 180;
  const dx = Math.sin(angle);
  const dy = -Math.cos(angle);
  let inside = 0;
  let outside = geometry.halfW + geometry.halfH;
  for (let i = 0; i < 60; i++) {
    const middle = (inside + outside) / 2;
    if (field(geometry, quartic, middle * dx, middle * dy)[3] > depth) inside = middle;
    else outside = middle;
  }
  return [inside * dx, inside * dy];
}

/** Largest difference between the painted lobe and the lobe of the field's normal, at a depth. */
function worstError(shape: LightMapSpec, depth: number): number {
  const geometry = fieldGeometry(shape.width, shape.height, shape.radius, shape.bezel);
  const quartic = shape.shape === 'squircle';
  const stops = lobeStops(shape);
  let worst = 0;
  for (let degrees = 0.25; degrees < 360; degrees += 0.5) {
    const [x, y] = rimPoint(geometry, quartic, degrees, depth);
    const [, inwardX, inwardY] = field(geometry, quartic, x, y);
    for (const light of LIGHTS) {
      const expected = lobeAlpha(-inwardX * light.x - inwardY * light.y, 0);
      worst = Math.max(worst, Math.abs(lobeAt(stops, x, y, light) - expected));
    }
  }
  return worst;
}

const SHAPES: Record<string, LightMapSpec> = {
  pill: spec(220, 64, 32, 19.2),
  'card with a corner tighter than its bezel': spec(260, 180, 24, 32),
  'almost square panel': spec(160, 150, 6, 30),
  circle: spec(64, 64, 32, 19.2),
  'long pill': spec(300, 44, 22, 13.2),
  squircle: spec(200, 160, 60, 32, 'squircle'),
  'squircle with a corner tighter than its bezel': spec(200, 160, 12, 32, 'squircle'),
};
const CARD = SHAPES['card with a corner tighter than its bezel'];

const TOP_LEFT: Light = { x: -Math.SQRT1_2, y: -Math.SQRT1_2 };
const LIGHTS: Light[] = [TOP_LEFT, { x: 1, y: 0 }, { x: Math.sin(3.5), y: -Math.cos(3.5) }];

describe('lobeStops', () => {
  const pill = lobeStops(SHAPES.pill);

  it('runs once round the box, clockwise from the top', () => {
    for (const shape of Object.values(SHAPES)) {
      const stops = lobeStops(shape);
      expect(stops.length).toBeGreaterThanOrEqual(36);
      expect(stops.length).toBeLessThanOrEqual(128);
      expect(stops[0].position).toBeGreaterThanOrEqual(0);
      expect(stops[stops.length - 1].position).toBeLessThanOrEqual(360);
      for (let i = 1; i < stops.length; i++) expect(stops[i].position).toBeGreaterThan(stops[i - 1].position);
      for (const stop of stops) expect(Math.hypot(stop.x, stop.y)).toBeCloseTo(1, 9);
    }
  });

  it('starts on the top side of the pill, where its corner begins to turn the normal', () => {
    // The top side of a 220 × 64 pill ends 78 px right of the centre and 32 px above it. A
    // circular corner spills its turn π/4 · 31.6 px onto the side, measured on the line 0.4 px
    // inside the outline: the first stop stands there with the plain normal of the side.
    const spill = (Math.PI / 4) * 31.6;
    expect(pill[0].position).toBeCloseTo((Math.atan2(78 - spill, 31.6) * 180) / Math.PI, 3);
    expect(pill[0].x).toBeCloseTo(0, 9);
    expect(pill[0].y).toBeCloseTo(-1, 9);
    // Where the arc begins the normal has already turned by 7°.
    const joint = pill.find((stop) => Math.abs(stop.position - (Math.atan2(78, 31.6) * 180) / Math.PI) < 1e-3);
    expect(joint).toBeDefined();
    expect((Math.atan2(joint?.x ?? 0, -(joint?.y ?? 0)) * 180) / Math.PI).toBeCloseTo(7.03, 1);
    // The right side has no straight part, so the corner ends level with the centre.
    expect(pill.find((stop) => Math.abs(stop.position - 90) < 1e-3)?.x).toBeCloseTo(1, 9);
  });

  it('gives every stop the outward normal of the field at the rim point it is placed on', () => {
    for (const shape of Object.values(SHAPES)) {
      const geometry = fieldGeometry(shape.width, shape.height, shape.radius, shape.bezel);
      const quartic = shape.shape === 'squircle';
      for (const stop of lobeStops(shape)) {
        const [x, y] = rimPoint(geometry, quartic, stop.position, 0.4);
        const [, inwardX, inwardY] = field(geometry, quartic, x, y);
        expect(Math.abs(stop.x + inwardX)).toBeLessThan(0.01);
        expect(Math.abs(stop.y + inwardY)).toBeLessThan(0.01);
      }
    }
  });

  it('reverses the normals of a concave rim, which tilts inwards at the outline', () => {
    const convex = lobeStops(CARD);
    const concave = lobeStops({ ...CARD, profile: 'concave' });
    expect(concave.map((stop) => stop.position)).toEqual(convex.map((stop) => stop.position));
    concave.forEach((stop, index) => {
      expect(stop.x).toBeCloseTo(-convex[index].x, 12);
      expect(stop.y).toBeCloseTo(-convex[index].y, 12);
    });
    // Light from the top left catches the bottom right of a concave rim and not the top left.
    expect(lobeAt(concave, 0, 89, TOP_LEFT)).toBeCloseTo(0.0625, 3);
    expect(lobeAt(concave, 129, 89, TOP_LEFT)).toBeGreaterThan(0.9);
    expect(lobeAt(concave, 0, -89, TOP_LEFT)).toBe(0);
    // A lip meets the outline as a dome, like convex.
    expect(lobeStops({ ...CARD, profile: 'lip' })).toEqual(convex);
  });

  it('is zero on the sides turned away from the light and at a right angle to it', () => {
    const stops = lobeStops(CARD);
    // Light from the top left: the bottom and the right side look away.
    expect(lobeAt(stops, 0, 89, TOP_LEFT)).toBe(0);
    expect(lobeAt(stops, 40, 89, TOP_LEFT)).toBe(0);
    expect(lobeAt(stops, 129, 0, TOP_LEFT)).toBe(0);
    expect(lobeAt(stops, 129, -30, TOP_LEFT)).toBe(0);
    // Light from the right: the top and the bottom are edge on, the left looks away.
    const fromRight: Light = { x: 1, y: 0 };
    expect(lobeAt(stops, 0, -89, fromRight)).toBeCloseTo(0, 12);
    expect(lobeAt(stops, -40, 89, fromRight)).toBeCloseTo(0, 12);
    expect(lobeAt(stops, -129, 10, fromRight)).toBe(0);
    expect(lobeAt(stops, 129, 10, fromRight)).toBeCloseTo(1, 12);
  });

  it('is the eighth power of cos on the sides towards the light: a straight side 45° off it stays dark', () => {
    const stops = lobeStops(CARD);
    // 45° to the top and to the left side: 1/16 of the peak, where the square left a half.
    expect(lobeAt(stops, 0, -89, TOP_LEFT)).toBeCloseTo(0.0625, 3);
    expect(lobeAt(stops, -70, -89, TOP_LEFT)).toBeCloseTo(0.0625, 3);
    expect(lobeAt(stops, -129, 20, TOP_LEFT)).toBeCloseTo(0.0625, 3);
    // 30° to the top side: cos⁸(30°).
    expect(lobeAt(stops, 0, -89, { x: -0.5, y: -Math.sqrt(0.75) })).toBeCloseTo(0.75 ** 4, 3);
    // The corner that faces the light carries the peak.
    const [cornerX, cornerY] = rimPoint(fieldGeometry(CARD.width, CARD.height, CARD.radius, CARD.bezel), false, 303.8, 0.4);
    expect(lobeAt(stops, cornerX, cornerY, TOP_LEFT)).toBeGreaterThan(0.96);
  });

  for (const [name, shape] of Object.entries(SHAPES)) {
    it(`follows the normal of the map's direction field all the way round the rim (${name})`, () => {
      // In the middle of the bright line, 0.4 px inside the outline, the error is that of
      // interpolating linearly between the stops: 0.039 at most (pill), 5 levels of 128.
      expect(worstError(shape, 0.4)).toBeLessThan(0.04);
    });

    it(`is dark from one stop past the terminator (${name})`, () => {
      const geometry = fieldGeometry(shape.width, shape.height, shape.radius, shape.bezel);
      const quartic = shape.shape === 'squircle';
      const stops = lobeStops(shape);
      let leaks = 0;
      let dark = 0;
      for (let degrees = 0.5; degrees < 360; degrees += 1) {
        const [x, y] = rimPoint(geometry, quartic, degrees, 0.4);
        const [, inwardX, inwardY] = field(geometry, quartic, x, y);
        for (const light of LIGHTS) {
          // cos 108°: a face turned away by more than the 17° at most between two stops.
          if (-inwardX * light.x - inwardY * light.y > -0.31) continue;
          dark++;
          if (lobeAt(stops, x, y, light) !== 0) leaks++;
        }
      }
      expect(leaks).toBe(0);
      expect(dark).toBeGreaterThan(300);
    });
  }

  it('drifts across the line where the ray from the centre grazes the rim', () => {
    // On the outline and 1 px inside it, the two edges of the bright line.
    for (const depth of [0, 1]) {
      expect(worstError(SHAPES.circle, depth)).toBeLessThan(0.035);
      expect(worstError(CARD, depth)).toBeLessThan(0.05);
      expect(worstError(SHAPES.pill, depth)).toBeLessThan(0.07);
      // 300 × 44: the ray meets the end of the straight side at 8°.
      expect(worstError(SHAPES['long pill'], depth)).toBeLessThan(0.12);
    }
    // A 600 × 56 bar, where it is 5°.
    expect(worstError(spec(600, 56, 28, 16.8), 0)).toBeLessThan(0.12);
  });

  it('depends on the outline only, not on margin or density', () => {
    const base = lobeStops(SHAPES.pill);
    expect(lobeStops({ ...SHAPES.pill, margin: 12, density: 3 })).toEqual(base);
    expect(lobeStops({ ...SHAPES.pill, width: 240 })).not.toEqual(base);
    expect(lobeStops({ ...SHAPES.pill, shape: 'squircle' })).not.toEqual(base);
  });

  it('spaces the stops of a superellipse corner by position and gives each its own normal', () => {
    // On a square whose corners fill it, the corner centre is the centre of the box, so the
    // angle of a stop is its position in the corner.
    const round = lobeStops(spec(100, 100, 50, 30));
    const squircle = lobeStops(spec(100, 100, 50, 30, 'squircle'));
    round.slice(0, 10).forEach((stop, step) => expect(stop.position).toBeCloseTo(10 * step, 9));
    squircle.slice(0, 31).forEach((stop, step) => expect(stop.position).toBeCloseTo(3 * step, 9));
    // The normal of x⁴ + y⁴ = 1 at 30° is at atan(tan³ 30°) = 10.89°, where a circle has 30°.
    expect([round[3].x, round[3].y].map((value) => Number(value.toFixed(3)))).toEqual([0.5, -0.866]);
    expect([squircle[10].x, squircle[10].y].map((value) => Number(value.toFixed(3)))).toEqual([0.189, -0.982]);
    // 3° before the diagonal the normal is 8.9° before it: atan(tan³ 42°) = 36.13°.
    expect([squircle[14].x, squircle[14].y].map((value) => Number(value.toFixed(3)))).toEqual([0.59, -0.808]);
  });
});

describe('lobeGradient', () => {
  const stops = lobeStops(CARD);
  const parse = (css: string) =>
    [...css.matchAll(/#ffffff([\da-f]{2}) (-?[\d.]+)deg/g)].map(([, alpha, position]) => ({
      alpha: parseInt(alpha, 16) / 255,
      position: Number(position),
    }));

  it('is one conic gradient of white with an alpha byte per stop, without custom properties', () => {
    const css = lobeGradient(stops, TOP_LEFT.x, TOP_LEFT.y, 0.5);
    expect(css.startsWith('conic-gradient(#ffffff')).toBe(true);
    expect(css).not.toContain('var(');
    expect(css).not.toContain('calc(');
    const parsed = parse(css);
    expect(parsed.length).toBeGreaterThan(10);
    for (const entry of parsed) {
      const stop = stops.find((each) => Math.abs(each.position - entry.position) < 0.06);
      expect(stop).toBeDefined();
      if (stop) expect(Math.abs(entry.alpha - alphaOf(stop, { ...TOP_LEFT, back: 0.5 }))).toBeLessThanOrEqual(0.5 / 255);
    }
  });

  it('leaves out the stops inside a dark stretch, which change nothing', () => {
    const parsed = parse(lobeGradient(stops, TOP_LEFT.x, TOP_LEFT.y, 0));
    expect(parsed.length).toBeLessThan(stops.length * 0.75);
    expect(parsed[0].position).toBeCloseTo(stops[0].position, 1);
    expect(parsed[parsed.length - 1].position).toBeCloseTo(stops[stops.length - 1].position, 1);
    // Every stop that was left out lies between two dark ones that were kept or left out.
    for (let i = 1; i < parsed.length; i++) {
      const skipped = stops.filter((stop) => stop.position > parsed[i - 1].position + 0.06 && stop.position < parsed[i].position - 0.06);
      if (skipped.length > 0) expect([parsed[i - 1].alpha, parsed[i].alpha]).toEqual([0, 0]);
    }
    expect(lobeGradient([], 0, -1, 1)).toBe('conic-gradient(transparent 0deg,transparent 360deg)');
  });

  it('lights the far side by a narrower lobe of height `back`, so the far sides stay nearly dark', () => {
    const at = (back: number, x: number, y: number) => {
      const parsed = parse(lobeGradient(stops, TOP_LEFT.x, TOP_LEFT.y, back));
      const angle = angleOf(x, y);
      return parsed.reduce((best, entry) => (Math.abs(entry.position - angle) < Math.abs(best.position - angle) ? entry : best)).alpha;
    };
    // The middle of the bottom side, 45° from the light coming from the far side: the sixth power.
    expect(at(0, 0, 89)).toBe(0);
    expect(at(0.5, 0, 89)).toBeCloseTo(0.5 * 0.125, 2);
    expect(at(1, 0, 89)).toBeCloseTo(0.125, 2);
    expect(at(1, 0, -89)).toBeCloseTo(0.0625, 2);
    // The far corner gets the whole of `back`.
    const [cornerX, cornerY] = rimPoint(fieldGeometry(CARD.width, CARD.height, CARD.radius, CARD.bezel), false, 123.8, 0.4);
    expect(at(0.5, cornerX, cornerY)).toBeGreaterThan(0.45);
  });
});
