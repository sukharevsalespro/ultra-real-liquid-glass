import { edgeField, fieldGeometry } from '../math/field';
import { EDGE_CLAMP, profileSlope } from '../math/profiles';
import type { LightMapSpec } from './plan';

/**
 * Intervals between the stops of a corner. A circular corner turns its normal evenly, and the
 * lobe interpolated over 10° is within 0.03 of cos⁸. In a superellipse corner the normal hardly
 * turns near the sides and turns by 8.5° over 3° of arc at the diagonal, so it takes more stops.
 * Every stop is written and parsed again on every frame of a moving light.
 */
const ROUND_STEPS = 9;
const QUARTIC_STEPS = 30;
/** Depth in CSS px at which the stops are placed: the middle of the bright line of the map. */
const LINE_DEPTH = 0.4;

/** A colour stop of the highlight: its angle around the centre and the normal it shows there. */
export interface LobeStop {
  /** CSS angle around the centre of the box, clockwise from the top, in degrees. */
  position: number;
  /** Unit normal of the surface the stop stands for, x to the right and y down. */
  x: number;
  y: number;
}

/**
 * Where to place the colour stops of the highlight gradient of a glass, and which surface
 * normal each one stands for.
 *
 * The highlight is a conic gradient around the centre of the box, masked by a light map that
 * holds the strength of the rim. Every ray from the centre crosses the rim once, so a stop
 * placed at the angle of a rim point colours the rim there, and it is given the normal that the
 * direction field of the maps has at that point: constant along most of a straight side,
 * turning through a quarter in each corner and, for circular corners, starting to turn a little
 * before the corner (see edgeField). The match is closest in the middle of the bright line
 * (within 0.035 of full brightness, the interpolation between stops) and drifts to either side
 * of it, most where the ray from the centre grazes the rim, at the ends of the straight sides of
 * a long pill: up to 0.05 across the line of a 220 × 64 pill and 0.12 for a 600 × 56 bar
 * (light.test.ts).
 *
 * A concave rim tilts inwards where it meets the outline, so the side away from the light is the
 * one that catches it: its normals are reversed.
 *
 * A single gradient on purpose. Assembling the rim from a piece per corner and per side is exact
 * at any depth, but the pieces have to meet: with sized tiles, and equally with full-size
 * gradients cut by hard stops, Chromium 159 left a dark or a doubled device pixel at the joints
 * at pixel ratios of 1.25, 1.5 and 2.625, which shows as a notch in a line one pixel wide.
 */
export function lobeStops(spec: LightMapSpec): LobeStop[] {
  const { halfW, halfH, radius, bezel, fieldRadius } = fieldGeometry(
    spec.width,
    spec.height,
    spec.radius,
    spec.bezel,
  );
  const quartic = spec.shape === 'squircle';
  const facing = profileSlope(spec.profile, EDGE_CLAMP) < 0 ? 1 : -1;
  const steps = quartic ? QUARTIC_STEPS : ROUND_STEPS;
  // How far a circular corner spills its turn onto the straight sides at the depth of the line.
  const spill = quartic ? 0 : (Math.PI / 4) * (fieldRadius - LINE_DEPTH);
  const out = [0, 0, 0, 0];
  const stops: LobeStop[] = [];
  let previous = -Infinity;

  const add = (x: number, y: number) => {
    edgeField(x, y, halfW, halfH, radius, fieldRadius, bezel, quartic, out);
    // atan2 returns -180..180 and the stops run clockwise from the top: unwrap the left half.
    let position = (Math.atan2(x, -y) * 180) / Math.PI;
    if (position < previous - 180) position += 360;
    if (position <= previous) return;
    previous = position;
    stops.push({ position, x: facing * out[1], y: facing * out[2] });
  };

  for (let quadrant = 0; quadrant < 4; quadrant++) {
    const signX = quadrant < 2 ? 1 : -1;
    const signY = quadrant === 0 || quadrant === 3 ? -1 : 1;
    const centreX = signX * (halfW - fieldRadius);
    const centreY = signY * (halfH - fieldRadius);
    // Clockwise, the corner of quadrant 0 starts on the top side and ends on the right one.
    const startsOnTop = quadrant % 2 === 0;
    const before = startsOnTop ? halfW - fieldRadius : halfH - fieldRadius;
    const after = startsOnTop ? halfH - fieldRadius : halfW - fieldRadius;
    // A stop on a straight side, `along` px from this corner's joint towards the side's middle.
    const line = (along: number, onTop: boolean) =>
      onTop
        ? add(signX * (halfW - fieldRadius - along), signY * (halfH - LINE_DEPTH))
        : add(signX * (halfW - LINE_DEPTH), signY * (halfH - fieldRadius - along));

    for (const share of [1, 0.5]) {
      if (spill * share < before) line(spill * share, startsOnTop);
    }
    for (let step = 0; step <= steps; step++) {
      // Position within the corner as a polar angle around its centre.
      const polar = (Math.PI / 2) * (step / steps);
      const gauge =
        quartic && step > 0 && step < steps
          ? (Math.cos(polar) ** 4 + Math.sin(polar) ** 4) ** 0.25
          : 1;
      const direction = (Math.PI / 2) * quadrant + polar;
      const dx = Math.sin(direction);
      const dy = -Math.cos(direction);
      // The field reports how far the outline is along its ray; asked just off the corner
      // centre, that is the whole way. The stop goes a little short of it, into the line.
      const near = 1e-3;
      edgeField(centreX + near * dx, centreY + near * dy, halfW, halfH, radius, fieldRadius, bezel, quartic, out);
      const reach = near + out[3] / gauge - LINE_DEPTH;
      add(centreX + reach * dx, centreY + reach * dy);
    }
    for (const share of [0.5, 1]) {
      if (spill * share < after) line(spill * share, !startsOnTop);
    }
  }
  return stops;
}

/**
 * Alpha of the highlight for a normal that makes `facing` = n·l with the light: (n·l)⁸ towards
 * the light and `back` · (−n·l)⁶ away from it. A rim of glass is a sharp mirror: the highlight
 * gathers where the normal points at the light, on the arcs of the corners, as on Apple's glass.
 * With the square of the previous version a straight side 45° off the light kept half the peak
 * and the far side 0.4 of it, a light line all the way round (review; owner's v3 and v5).
 */
export function lobeAlpha(facing: number, back: number): number {
  const square = facing * facing;
  return facing > 0 ? (square * square) ** 2 : back * square * square * square;
}

/** White at each of the 256 alphas a byte can hold: a short colour, quick to write and to parse. */
const WHITE = /* @__PURE__ */ Array.from({ length: 256 }, (_, alpha) => `#ffffff${alpha.toString(16).padStart(2, '0')}`);
const angles = /* @__PURE__ */ new WeakMap<LobeStop[], string[]>();

/**
 * Value for the `background-image` of a highlight layer under the light coming from (x, y),
 * the unit vector from the glass towards the light, x to the right and y down. Each stop gets
 * white with the alpha of {@link lobeAlpha}: no stop at a right angle to the light is ever lit,
 * so there is no line all the way round (owner's conclusion 3). A stop between two dark ones
 * is left out; the gradient is dark there either way.
 *
 * The alphas are bytes, not calc() over custom properties: a moving light rewrites this one
 * property on the two highlight layers of every glass in view on every frame, and the browser
 * resolves no variables in a gradient of many stops for it (review: 10 glasses at 3.9 ms of
 * style recalculation per update with variables). The string is built and parsed in the frame,
 * so it is kept short.
 */
export function lobeGradient(stops: LobeStop[], x: number, y: number, back: number): string {
  let positions = angles.get(stops);
  if (!positions) {
    positions = stops.map((stop) => `${stop.position.toFixed(1)}deg`);
    angles.set(stops, positions);
  }
  const byte = (i: number) =>
    i >= 0 && i < stops.length ? Math.round(255 * lobeAlpha(stops[i].x * x + stops[i].y * y, back)) : -1;
  let css = '';
  let previous = -1;
  let current = byte(0);
  for (let i = 0; i < stops.length; i++) {
    const next = byte(i + 1);
    if (current !== 0 || previous !== 0 || next !== 0) css += `${css ? ',' : ''}${WHITE[current]} ${positions[i]}`;
    previous = current;
    current = next;
  }
  return `conic-gradient(${css || 'transparent 0deg,transparent 360deg'})`;
}
