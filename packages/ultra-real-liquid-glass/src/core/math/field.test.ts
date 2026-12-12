import { describe, expect, it } from 'vitest';
import type { FieldGeometry } from './field';
import { edgeField, fieldGeometry } from './field';
import { profileSlope } from './profiles';
import { refractionOffset } from './snell';

interface Sample {
  t: number;
  dx: number;
  dy: number;
  distance: number;
}

function sample(geometry: FieldGeometry, x: number, y: number, quartic = false): Sample {
  const out = [0, 0, 0, 0];
  edgeField(
    x,
    y,
    geometry.halfW,
    geometry.halfH,
    geometry.radius,
    geometry.fieldRadius,
    geometry.bezel,
    quartic,
    out,
  );
  return { t: out[0], dx: out[1], dy: out[2], distance: out[3] };
}

/**
 * The exact distance from a point inside a rounded rectangle to its outline (the textbook
 * signed distance of a rounded box, negated): the oracle the field is compared with.
 */
function exactDepth(x: number, y: number, halfW: number, halfH: number, radius: number): number {
  const qx = Math.abs(x) - halfW + radius;
  const qy = Math.abs(y) - halfH + radius;
  return radius - Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - Math.min(Math.max(qx, qy), 0);
}

/** Inward unit normal of the exact distance field, by central differences. */
function exactDirection(
  x: number,
  y: number,
  halfW: number,
  halfH: number,
  radius: number,
): [number, number] {
  const step = 1e-4;
  const gx = exactDepth(x + step, y, halfW, halfH, radius) - exactDepth(x - step, y, halfW, halfH, radius);
  const gy = exactDepth(x, y + step, halfW, halfH, radius) - exactDepth(x, y - step, halfW, halfH, radius);
  const length = Math.hypot(gx, gy);
  return [gx / length, gy / length];
}

function degreesBetween(ax: number, ay: number, bx: number, by: number): number {
  return (Math.acos(Math.min(1, Math.max(-1, ax * bx + ay * by))) * 180) / Math.PI;
}

describe('fieldGeometry', () => {
  it('keeps a corner that is wider than the bezel', () => {
    expect(fieldGeometry(200, 100, 30, 20)).toEqual({
      halfW: 100,
      halfH: 50,
      radius: 30,
      bezel: 20,
      fieldRadius: 30,
    });
  });

  it('widens the contours of a corner that is tighter than the bezel', () => {
    expect(fieldGeometry(200, 120, 8, 32)).toMatchObject({ radius: 8, bezel: 32, fieldRadius: 32 });
  });

  it('limits radius and bezel to half the short side', () => {
    expect(fieldGeometry(40, 60, 50, 30)).toMatchObject({ radius: 20, bezel: 20, fieldRadius: 20 });
    expect(fieldGeometry(40, 60, -5, 10)).toMatchObject({ radius: 0, bezel: 10, fieldRadius: 10 });
  });

  it('never returns a bezel of zero width', () => {
    const { bezel, fieldRadius } = fieldGeometry(40, 60, 0, 0);
    expect(bezel).toBeGreaterThan(0);
    expect(bezel).toBeLessThan(0.01);
    expect(fieldRadius).toBe(bezel);
  });
});

describe('edgeField on a corner at least as wide as the bezel', () => {
  const geometry = fieldGeometry(200, 100, 30, 20);

  it('measures from the nearest straight side and points away from it', () => {
    expect(sample(geometry, 10, -45)).toEqual({ t: 5 / 20, dx: 0, dy: 1, distance: 5 });
    expect(sample(geometry, 0, 44)).toEqual({ t: 6 / 20, dx: 0, dy: -1, distance: 6 });
    // The middle of a short side, where both corners spill their turn onto it and cancel.
    const middle = sample(geometry, 97, 0);
    expect(middle.t).toBe(3 / 20);
    expect(middle.distance).toBe(3);
    expect(middle.dx).toBeCloseTo(-1, 12);
    expect(middle.dy).toBeCloseTo(0, 12);
  });

  it('tilts the normal of a straight side towards a nearby corner, by a few degrees', () => {
    // 10 px from the joint with the corner of y > 0, within the spill of its turn.
    const near = sample(geometry, -97, 10);
    expect(near).toMatchObject({ t: 3 / 20, distance: 3 });
    expect(near.dy).toBeLessThan(0);
    expect(degreesBetween(near.dx, near.dy, 1, 0)).toBeGreaterThan(0.2);
    expect(degreesBetween(near.dx, near.dy, 1, 0)).toBeLessThan(7.1);
  });

  it('is radial around the corner centre', () => {
    // The corner centre is (70, 20); (85, 35) is 15·√2 from it, so 30 − 21.2132 from the arc.
    const at = sample(geometry, 85, 35);
    expect(at.distance).toBeCloseTo(8.786797, 6);
    expect(at.t).toBeCloseTo(8.786797 / 20, 6);
    expect(at.dx).toBeCloseTo(-Math.SQRT1_2, 12);
    expect(at.dy).toBeCloseTo(-Math.SQRT1_2, 12);
  });

  it('equals the exact distance field everywhere in the bezel, and its gradient within 7.03°', () => {
    let compared = 0;
    let exact = 0;
    for (let x = -99.5; x < 100; x += 1.5) {
      for (let y = -49.5; y < 50; y += 1.5) {
        const depth = exactDepth(x, y, 100, 50, 30);
        if (depth <= 0 || depth >= 20) continue;
        const at = sample(geometry, x, y);
        const [gx, gy] = exactDirection(x, y, 100, 50, 30);
        expect(at.distance).toBeCloseTo(depth, 9);
        expect(at.t).toBeCloseTo(depth / 20, 9);
        const off = degreesBetween(at.dx, at.dy, gx, gy);
        expect(off).toBeLessThan(7.04);
        if (off < 0.01) exact++;
        compared++;
      }
    }
    expect(compared).toBeGreaterThan(2000);
    // Away from the corners, along the long sides, it is the gradient itself.
    expect(exact).toBeGreaterThan(compared / 3);
  });

  it('is negative outside the outline', () => {
    expect(sample(geometry, 103, 0)).toMatchObject({ t: -3 / 20, distance: -3 });
    // Past the corner arc along its diagonal.
    const beyond = sample(geometry, 70 + 25, 20 + 25);
    expect(beyond.distance).toBeCloseTo(30 - 25 * Math.SQRT2, 9);
    expect(beyond.t).toBeLessThan(0);
  });

  it('mirrors with the shape', () => {
    const a = sample(geometry, 88, 37);
    expect(sample(geometry, -88, 37)).toEqual({ ...a, dx: -a.dx });
    expect(sample(geometry, 88, -37)).toEqual({ ...a, dy: -a.dy });
  });
});

describe('edgeField on a corner tighter than the bezel', () => {
  // Radius 8 under a 32 px bezel: the exact distance field folds along the corner diagonal
  // wherever it is deeper than 8 px, which is most of the bezel.
  const geometry = fieldGeometry(200, 120, 8, 32);
  const centre = { x: 100 - 32, y: 60 - 32 };
  const onDiagonal = (along: number, across: number) => ({
    x: centre.x + (along + across) * Math.SQRT1_2,
    y: centre.y + (along - across) * Math.SQRT1_2,
  });

  it('turns smoothly between neighbouring pixels across the corner diagonal', () => {
    let foldsInExactField = 0;
    for (let along = 8; along <= 40; along += 0.5) {
      const a = onDiagonal(along, -0.5);
      const b = onDiagonal(along, 0.5);
      const fieldA = sample(geometry, a.x, a.y);
      const fieldB = sample(geometry, b.x, b.y);
      if (fieldA.t <= 0 || fieldA.t >= 1) continue;

      // One pixel apart, 8 px or more from the centre of the turn: at most 1/8 rad.
      expect(degreesBetween(fieldA.dx, fieldA.dy, fieldB.dx, fieldB.dy)).toBeLessThan(7.2);
      expect(Math.abs(fieldA.t - fieldB.t)).toBeLessThan(1e-9);

      const exactA = exactDirection(a.x, a.y, 100, 60, 8);
      const exactB = exactDirection(b.x, b.y, 100, 60, 8);
      if (degreesBetween(exactA[0], exactA[1], exactB[0], exactB[1]) > 80) foldsInExactField++;
    }
    // The same pairs of pixels do straddle a fold of the exact field, so the test looks at the
    // place where the previous generation creased.
    expect(foldsInExactField).toBeGreaterThan(20);
  });

  it('does not turn at all along the diagonal', () => {
    for (let along = 2; along <= 40; along += 1) {
      const at = onDiagonal(along, 0);
      const { dx, dy } = sample(geometry, at.x, at.y);
      expect(dx).toBeCloseTo(-Math.SQRT1_2, 12);
      expect(dy).toBeCloseTo(-Math.SQRT1_2, 12);
    }
  });

  it('has no crease in the bezel coordinate where the exact distance has one', () => {
    const step = 0.01;
    for (const along of [10, 16, 22, 28]) {
      const [before, at, after] = [-step, 0, step].map((across) => onDiagonal(along, across));
      const bend =
        (sample(geometry, before.x, before.y).t -
          2 * sample(geometry, at.x, at.y).t +
          sample(geometry, after.x, after.y).t) *
        geometry.bezel;
      const exactBend =
        exactDepth(before.x, before.y, 100, 60, 8) -
        2 * exactDepth(at.x, at.y, 100, 60, 8) +
        exactDepth(after.x, after.y, 100, 60, 8);
      // A crease bends by step·√2; a smooth field by the order of step².
      expect(Math.abs(exactBend)).toBeGreaterThan(0.014);
      expect(Math.abs(bend)).toBeLessThan(1e-4);
    }
  });

  it('is zero exactly on the outline, on the arc and on the straight sides', () => {
    for (let degrees = 0; degrees <= 90; degrees += 2.5) {
      const angle = (degrees * Math.PI) / 180;
      const on = sample(geometry, 92 + 8 * Math.cos(angle), 52 + 8 * Math.sin(angle));
      expect(Math.abs(on.t)).toBeLessThan(1e-9);
      expect(Math.abs(on.distance)).toBeLessThan(1e-8);
    }
    for (const y of [30, 40, 50]) expect(Math.abs(sample(geometry, 100, y).t)).toBeLessThan(1e-12);
    for (const x of [70, 80, 90]) expect(Math.abs(sample(geometry, x, 60).t)).toBeLessThan(1e-12);
  });

  it('changes sign across the outline and reaches 1 at the centre of the turn', () => {
    const angle = Math.PI / 5;
    const inside = sample(geometry, 92 + 7.5 * Math.cos(angle), 52 + 7.5 * Math.sin(angle));
    const outside = sample(geometry, 92 + 8.5 * Math.cos(angle), 52 + 8.5 * Math.sin(angle));
    expect(inside.t).toBeGreaterThan(0);
    expect(inside.t).toBeLessThan(0.05);
    expect(outside.t).toBeLessThan(0);
    expect(sample(geometry, centre.x + 0.01, centre.y + 0.01).t).toBeCloseTo(1, 2);
  });

  it('joins the straight sides without a step', () => {
    for (const y of [29, 35, 45]) {
      const below = sample(geometry, centre.x - 1e-7, y);
      const above = sample(geometry, centre.x + 1e-7, y);
      expect(above.t).toBeCloseTo(below.t, 6);
      expect(degreesBetween(above.dx, above.dy, below.dx, below.dy)).toBeLessThan(1e-4);
    }
  });
});

describe('edgeField with superellipse corners', () => {
  it('is zero on the outline |x|⁴ + |y|⁴ = r⁴ when the corner is as wide as the bezel', () => {
    const geometry = fieldGeometry(200, 120, 40, 24);
    for (let degrees = 0; degrees <= 90; degrees += 5) {
      const angle = (degrees * Math.PI) / 180;
      const on = sample(
        geometry,
        60 + 40 * Math.sqrt(Math.cos(angle)),
        20 + 40 * Math.sqrt(Math.sin(angle)),
        true,
      );
      expect(Math.abs(on.t)).toBeLessThan(1e-12);
    }
  });

  it('is zero on the outline when the corner is tighter than the bezel', () => {
    const geometry = fieldGeometry(200, 120, 12, 32);
    for (let degrees = 0; degrees <= 90; degrees += 2.5) {
      const angle = (degrees * Math.PI) / 180;
      const on = sample(
        geometry,
        88 + 12 * Math.sqrt(Math.cos(angle)),
        48 + 12 * Math.sqrt(Math.sin(angle)),
        true,
      );
      expect(Math.abs(on.t)).toBeLessThan(1e-9);
    }
  });

  it('points along the normal of the superellipse', () => {
    // On x⁴ + y⁴ = r⁴ the outward normal is proportional to (x³, y³).
    const geometry = fieldGeometry(200, 120, 40, 24);
    const at = sample(geometry, 60 + 30, 20 + 15, true);
    const length = Math.hypot(30 ** 3, 15 ** 3);
    expect(at.dx).toBeCloseTo(-(30 ** 3) / length, 12);
    expect(at.dy).toBeCloseTo(-(15 ** 3) / length, 12);
  });

  it('leaves a straight side without turning, like the circular corner now does', () => {
    const geometry = fieldGeometry(200, 120, 40, 24);
    const quartic = sample(geometry, 60 + 30, 20 + 1, true);
    expect(degreesBetween(quartic.dx, quartic.dy, -1, 0)).toBeLessThan(0.01);
  });
});

/** Angle of the inward direction, in radians, along a contour that crosses a corner joint. */
function turnAcrossJoint(geometry: FieldGeometry, depth: number, offsets: number[]): number[] {
  // The top side of the shape meets the corner of positive x where x = halfW − fieldRadius.
  const joint = geometry.halfW - geometry.fieldRadius;
  return offsets.map((offset) => {
    const at = sample(geometry, joint + offset, -(geometry.halfH - depth));
    return Math.atan2(-at.dx, at.dy);
  });
}

describe('edgeField at the joint of a circular corner and a straight side', () => {
  // The case measured in review: 300 × 200, corners of 32 px, bezel 32.
  const geometry = fieldGeometry(300, 200, 32, 32);

  it('turns at the same rate on both sides of the joint', () => {
    for (const depth of [0.5, 4, 10, 24]) {
      const step = 0.05;
      const [a, b, c, d] = turnAcrossJoint(geometry, depth, [-0.1 - step, -0.1, 0.1, 0.1 + step]);
      const before = (b - a) / step;
      const after = (d - c) / step;
      // The radial field jumps here from 0 to 1/ρ, ρ being the radius of the contour.
      const jump = 1 / (geometry.fieldRadius - depth);
      expect(Math.abs(after - before), `depth ${depth}`).toBeLessThan(0.1 * jump);
      expect(after).toBeGreaterThan(0);
    }
  });

  it('keeps the stretch of the refracted image along a contour continuous', () => {
    // The backdrop seen at a point is the point moved by d along the inward direction. Along a
    // contour of constant depth the image is stretched by |dS/dτ| = |1 − d·dθ/dτ|; with the
    // radial field it jumped at the joint from 1.00 to 0.11 at a depth of 0.5 px.
    const thickness = 32;
    for (const depth of [0.5, 4, 10]) {
      const d = refractionOffset(profileSlope('convex', depth / geometry.bezel), 1.5, thickness);
      const step = 1e-3;
      const stretch = (offset: number) => {
        const [a, b] = turnAcrossJoint(geometry, depth, [offset - step, offset + step]);
        return 1 - (d * (b - a)) / (2 * step);
      };
      expect(Math.abs(stretch(0.1) - stretch(-0.1)), `depth ${depth}`).toBeLessThan(0.02);
    }
  });

  it('is off the outline normal by at most 7.03°, and not at all on the far parts of a side', () => {
    let worst = 0;
    for (let x = -149.5; x <= 149.5; x += 0.5) {
      const at = sample(geometry, x, -99);
      const qx = Math.abs(x) - 150 + 32;
      const normal: [number, number] = qx > 0 ? [-Math.sign(x) * qx, 31] : [0, 1];
      const length = Math.hypot(normal[0], normal[1]);
      const off = degreesBetween(at.dx, at.dy, normal[0] / length, normal[1] / length);
      worst = Math.max(worst, off);
      if (Math.abs(x) < 150 - 32 - 0.7854 * 31 - 0.5) expect(off).toBeLessThan(1e-9);
    }
    // 0.156·π/4 rad at the joints, from the integral of the smootherstep.
    expect(worst).toBeLessThan(7.04);
    expect(worst).toBeGreaterThan(6.5);
  });

  it('leaves a circle exactly radial', () => {
    const circle = fieldGeometry(96, 96, 48, 40);
    for (let degrees = 0; degrees < 360; degrees += 7) {
      const angle = (degrees * Math.PI) / 180;
      const at = sample(circle, 30 * Math.cos(angle), 30 * Math.sin(angle));
      expect(at.dx).toBeCloseTo(-Math.cos(angle), 12);
      expect(at.dy).toBeCloseTo(-Math.sin(angle), 12);
    }
  });
});

describe('edgeField direction', () => {
  it('has unit length inside and outside the shape, for both corner shapes', () => {
    const geometry = fieldGeometry(160, 90, 12, 30);
    for (const quartic of [false, true]) {
      for (let x = -90; x <= 90; x += 3.7) {
        for (let y = -55; y <= 55; y += 3.3) {
          const { dx, dy, t } = sample(geometry, x, y, quartic);
          expect(Math.hypot(dx, dy)).toBeCloseTo(1, 12);
          expect(Number.isFinite(t)).toBe(true);
        }
      }
    }
  });
});
