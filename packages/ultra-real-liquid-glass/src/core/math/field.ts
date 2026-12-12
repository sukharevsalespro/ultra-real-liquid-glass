/** Corner outline: circular arcs, or superellipses as drawn by CSS `corner-shape: squircle`. */
export type GlassShape = 'round' | 'squircle';

export interface FieldGeometry {
  halfW: number;
  halfH: number;
  /** Corner radius of the outline, limited to half the short side. */
  radius: number;
  /** Bezel width, limited to half the short side. */
  bezel: number;
  /** Corner radius of the contours the bezel follows: max(radius, bezel). */
  fieldRadius: number;
}

export function fieldGeometry(
  width: number,
  height: number,
  radius: number,
  bezel: number,
): FieldGeometry {
  const half = Math.min(width, height) / 2;
  const outline = Math.min(Math.max(radius, 0), half);
  // A zero-width bezel would divide by zero in the field; this is far below one map pixel.
  const band = Math.min(Math.max(bezel, 1e-3), half);
  return {
    halfW: width / 2,
    halfH: height / 2,
    radius: outline,
    bezel: band,
    fieldRadius: Math.min(Math.max(outline, band), half),
  };
}

/**
 * Bezel coordinates of a point of a rounded shape centred at the origin, in CSS px:
 *   out[0]  position across the bezel: 0 on the outline, 1 where the flat middle begins,
 *           negative outside the shape;
 *   out[1], out[2]  unit vector pointing into the shape;
 *   out[3]  distance to the outline along the ray the field follows, negative outside. It is
 *           the Euclidean distance for circular corners that are at least as wide as the bezel.
 *
 * The contours in a corner are concentric around the centre of a corner of `fieldRadius`, which
 * is never smaller than the bezel. The true distance field of a tighter corner folds along the
 * diagonal once it is deeper than the radius, and the refracted image creases along that fold
 * (docs/prior-generation/OWNER-FEEDBACK.md, versions 2 and 6). When the outline is tighter than
 * the field, the position is stretched along each ray, so that it is still 0 exactly on the
 * outline and the direction keeps turning smoothly.
 *
 * Stretched alone, every contour of such a corner is the outline scaled down: as tight as the
 * outline, a right angle for radius 0. The position across the bezel then broke along the
 * diagonal, and the refracted image with it, for a radius up to about an eighth of the bezel
 * (review: a V in every line of a grid seen through the corner of a card with radius 0–8 and a
 * bezel of 56). Below half the field radius the contours therefore round off with depth: the
 * contour at u (1 on the outline, 0 at the corner centre, in field radii) has straight sides at
 * u and a corner of radius u·(½ − Δ·u³), Δ = ½ − radius/fieldRadius, which is the outline at
 * u = 1 and grows rounder inwards; the position is 1 − u. The contours stay nested (their arcs
 * move outwards as u grows), the outline and the distance to it (`out[3]`) are the same as before.
 * Circular corners only: a superellipse corner keeps its own contours.
 *
 * The direction of circular corners is not the radial one. Along a contour the radial direction
 * turns at a rate of 1/ρ on the arc and 0 on the straight side, and that jump makes the
 * refracted image change its stretch abruptly along the line where arc and side meet: straight
 * lines of the backdrop kink there (owner's conclusion 2, smoothness in the corners). The turn
 * rate is therefore smoothed along the contour with a smootherstep kernel of half-width π/4·ρ,
 * which spills onto the straight sides: the total turn is unchanged, the rate never exceeds
 * 1/ρ (so the image folds nowhere it did not fold before), a full circle stays exactly radial,
 * and the direction is off the outline normal by at most 0.156·π/4 rad (7°), at the joints.
 *
 * With `quartic` the corners are superellipses |x|⁴ + |y|⁴ = r⁴ (CSS `corner-shape: squircle`);
 * their direction field already turns from rest where the corner meets the straight side.
 *
 * Self-contained on purpose: the map worker is built from this function's source text, so the
 * body must not reference anything declared outside it, and must not declare inner functions.
 */
export function edgeField(
  x: number,
  y: number,
  halfW: number,
  halfH: number,
  radius: number,
  fieldRadius: number,
  bezel: number,
  quartic: boolean,
  out: number[],
): void {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const qx = ax - halfW + fieldRadius;
  const qy = ay - halfH + fieldRadius;
  // Outward direction in the quadrant of positive x and y, and the place of the point on the
  // contour through it: the contour's radius around the corner centre and the arc length from
  // the joint with the vertical side, negative along that side.
  let ux = 1;
  let uy = 0;
  let contour: number;
  let along: number;

  if (qx <= 0 || qy <= 0) {
    const fromSideX = halfW - ax;
    const fromSideY = halfH - ay;
    if (fromSideX < fromSideY) {
      out[0] = fromSideX / bezel;
      out[3] = fromSideX;
      contour = qx;
      along = qy;
    } else {
      out[0] = fromSideY / bezel;
      out[3] = fromSideY;
      ux = 0;
      uy = 1;
      contour = qy;
      along = 1.5707963267948966 * qy - qx;
    }
  } else {
    let rho: number;
    if (quartic) {
      const qx2 = qx * qx;
      const qy2 = qy * qy;
      rho = Math.sqrt(Math.sqrt(qx2 * qx2 + qy2 * qy2));
      const gx = qx2 * qx;
      const gy = qy2 * qy;
      const g = Math.sqrt(gx * gx + gy * gy);
      ux = gx / g;
      uy = gy / g;
    } else {
      rho = Math.sqrt(qx * qx + qy * qy);
      ux = qx / rho;
      uy = qy / rho;
    }

    // The ray from the corner centre through the point leaves the outline at s·q.
    const inset = fieldRadius - radius;
    let s = fieldRadius / rho;
    if (inset > 0) {
      s = fieldRadius / Math.max(qx, qy);
      if (Math.min(qx, qy) * s > inset) {
        // The ray ends on the corner arc rather than on a straight side. Newton's method from
        // the bounding box: the arc equation is convex and increasing along the ray, so the
        // iterates approach the crossing from outside and cannot overshoot.
        const r2 = radius * radius;
        for (let i = 0; i < 5; i++) {
          const vx = s * qx - inset;
          const vy = s * qy - inset;
          const vx2 = vx * vx;
          const vy2 = vy * vy;
          s -= quartic
            ? (vx2 * vx2 + vy2 * vy2 - r2 * r2) / (4 * (vx2 * vx * qx + vy2 * vy * qy))
            : (vx2 + vy2 - r2) / (2 * (vx * qx + vy * qy));
        }
      }
    }

    const reach = (s - 1) * rho;
    out[0] = reach / (s * rho - fieldRadius + bezel);
    out[3] = reach;
    contour = rho;
    along = rho * Math.atan2(qy, qx);
    const rounding = 0.5 - radius / fieldRadius;
    if (!quartic && inset > 0 && rounding > 0 && reach > 0) {
      // The contour through the point, by Newton's method from the square one through it.
      const a = qx / fieldRadius;
      const b = qy / fieldRadius;
      let u = Math.max(a, b);
      for (let i = 0; i < 6; i++) {
        const cube = u * u * u;
        const curve = u * (0.5 - rounding * cube);
        const centre = u - curve;
        // On a straight side of its contour the point keeps the stretched position.
        if (i < 1 && Math.min(a, b) <= centre) break;
        const slope = 0.5 - 4 * rounding * cube;
        u += ((a - centre) ** 2 + (b - centre) ** 2 - curve * curve) / (2 * ((1 - slope) * (a + b - 2 * centre) + curve * slope));
        out[0] = 1 - Math.min(u, 1);
      }
    }
  }

  const kernel = 0.7853981633974483 * contour;
  const arc = 1.5707963267948966 * contour;
  if (!quartic && contour > 1e-6 && along > -kernel && along < arc + kernel) {
    // turn·ρ = Ψ(s) − Ψ(s − A) for this corner's arc [0, A], plus the same for the mirrored
    // arcs beyond either straight side (their spill matters on sides shorter than the kernel),
    // where Ψ is the integral of the smootherstep step from −kernel to +kernel.
    const sideX = 2 * (halfW - fieldRadius);
    const sideY = 2 * (halfH - fieldRadius);
    let turn = arc;
    for (let k = 0; k < 6; k++) {
      const u =
        k === 0
          ? along
          : k === 1
            ? along - arc
            : k === 2
              ? -sideY - along
              : k === 3
                ? -sideY - along - arc
                : k === 4
                  ? 2 * arc + sideX - along
                  : arc + sideX - along;
      let ramp = u > 0 ? u : 0;
      if (u > -kernel && u < kernel) {
        const v = (u + kernel) / (2 * kernel);
        ramp = 2 * kernel * v * v * v * v * (v * v - 3 * v + 2.5);
      }
      turn += k === 0 || k === 3 || k === 5 ? ramp : -ramp;
    }
    ux = Math.cos(turn / contour);
    uy = Math.sin(turn / contour);
  }
  // 0 − u rather than −u: a side normal then has +0, not −0, across it.
  out[1] = x < 0 ? ux : 0 - ux;
  out[2] = y < 0 ? uy : 0 - uy;
}
