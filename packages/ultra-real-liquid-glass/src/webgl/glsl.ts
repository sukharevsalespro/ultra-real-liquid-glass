/** Most drops a group shader takes; members past it are not drawn. */
export const MAX_MEMBERS = 16;

/** Entries of a slope table, as in core/maps/lut.ts. */
export const TABLE_SIZE = 256;

/** One triangle over the whole canvas, without vertex buffers. */
export const VERTEX = `#version 300 es
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0);
}`;

// The position in the canvas comes from gl_FragCoord rather than from an interpolated varying:
// across a triangle three times the canvas, software rasterisers interpolate a varying with an
// error of a few hundredths of a pixel, which bilinear filtering turns into a faint shadow of
// every sharp line of the backdrop.
const HEADER = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 u_size;
out vec4 color;

// The fragment as a fraction of the canvas, from its top left corner.
vec2 canvasUv() {
  return vec2(gl_FragCoord.x / u_size.x, 1.0 - gl_FragCoord.y / u_size.y);
}
`;

/**
 * edgeField of core/math/field.ts, line for line, so that the shader bends the backdrop along
 * the same contours as the SVG maps: x across the bezel (0 on the outline, 1 where the flat
 * middle begins), the unit vector into the shape, and the distance to the outline along the
 * field's ray, negative outside. `span` is what that distance is divided by for x: the bezel
 * along the sides, longer in a corner whose radius is below the bezel, where the field stretches.
 */
const FIELD = `
const float HALF_PI = 1.5707963267948966;
const float QUARTER_PI = 0.7853981633974483;

vec4 edgeField(vec2 p, vec2 halfSize, float radius, float fieldRadius, float bezel, bool quartic, out float span) {
  float ax = abs(p.x);
  float ay = abs(p.y);
  float qx = ax - halfSize.x + fieldRadius;
  float qy = ay - halfSize.y + fieldRadius;
  float ux = 1.0;
  float uy = 0.0;
  float contour;
  float along;
  float depth;
  float reach;
  span = bezel;
  if (qx <= 0.0 || qy <= 0.0) {
    float fromSideX = halfSize.x - ax;
    float fromSideY = halfSize.y - ay;
    if (fromSideX < fromSideY) {
      depth = fromSideX / bezel;
      reach = fromSideX;
      contour = qx;
      along = qy;
    } else {
      depth = fromSideY / bezel;
      reach = fromSideY;
      ux = 0.0;
      uy = 1.0;
      contour = qy;
      along = HALF_PI * qy - qx;
    }
  } else {
    float rho;
    if (quartic) {
      float qx2 = qx * qx;
      float qy2 = qy * qy;
      rho = sqrt(sqrt(qx2 * qx2 + qy2 * qy2));
      vec2 g = normalize(vec2(qx2 * qx, qy2 * qy));
      ux = g.x;
      uy = g.y;
    } else {
      rho = length(vec2(qx, qy));
      ux = qx / rho;
      uy = qy / rho;
    }
    float inset = fieldRadius - radius;
    float s = fieldRadius / rho;
    if (inset > 0.0) {
      s = fieldRadius / max(qx, qy);
      if (min(qx, qy) * s > inset) {
        float r2 = radius * radius;
        for (int i = 0; i < 5; i++) {
          float vx = s * qx - inset;
          float vy = s * qy - inset;
          float vx2 = vx * vx;
          float vy2 = vy * vy;
          s -= quartic
            ? (vx2 * vx2 + vy2 * vy2 - r2 * r2) / (4.0 * (vx2 * vx * qx + vy2 * vy * qy))
            : (vx2 + vy2 - r2) / (2.0 * (vx * qx + vy * qy));
        }
      }
    }
    reach = (s - 1.0) * rho;
    span = s * rho - fieldRadius + bezel;
    depth = reach / span;
    contour = rho;
    along = rho * atan(qy, qx);
    float rounding = 0.5 - radius / fieldRadius;
    if (!quartic && inset > 0.0 && rounding > 0.0 && reach > 0.0) {
      float a = qx / fieldRadius;
      float b = qy / fieldRadius;
      float u = max(a, b);
      for (int i = 0; i < 6; i++) {
        float cube = u * u * u;
        float curve = u * (0.5 - rounding * cube);
        float centre = u - curve;
        if (i < 1 && min(a, b) <= centre) break;
        float slope = 0.5 - 4.0 * rounding * cube;
        u += ((a - centre) * (a - centre) + (b - centre) * (b - centre) - curve * curve) / (2.0 * ((1.0 - slope) * (a + b - 2.0 * centre) + curve * slope));
        depth = 1.0 - min(u, 1.0);
        span = reach / max(depth, 1e-6);
      }
    }
  }
  float kernel = QUARTER_PI * contour;
  float arc = HALF_PI * contour;
  if (!quartic && contour > 1e-6 && along > -kernel && along < arc + kernel) {
    float sideX = 2.0 * (halfSize.x - fieldRadius);
    float sideY = 2.0 * (halfSize.y - fieldRadius);
    float turn = arc;
    for (int k = 0; k < 6; k++) {
      float u = k == 0 ? along
        : k == 1 ? along - arc
        : k == 2 ? -sideY - along
        : k == 3 ? -sideY - along - arc
        : k == 4 ? 2.0 * arc + sideX - along
        : arc + sideX - along;
      float ramp = max(u, 0.0);
      if (u > -kernel && u < kernel) {
        float v = (u + kernel) / (2.0 * kernel);
        ramp = 2.0 * kernel * v * v * v * v * (v * v - 3.0 * v + 2.5);
      }
      turn += (k == 0 || k == 3 || k == 5) ? ramp : -ramp;
    }
    ux = cos(turn / contour);
    uy = sin(turn / contour);
  }
  return vec4(depth, p.x < 0.0 ? ux : -ux, p.y < 0.0 ? uy : -uy, reach);
}
`;

/**
 * The optics shared by the lens and the group: the slope of the profile from its table, Snell's
 * law, the backdrop picture with frost, and saturation.
 */
const OPTICS = `
uniform mediump sampler2D u_source;
// Tables across the bezel (gl.ts, rimTables): slopes of the profile, then fringe weights.
uniform highp sampler2D u_tables;
// The backdrop blurred by frost (frost.ts), and the rectangle of the source it covers, in its uv.
uniform mediump sampler2D u_frosted;
uniform vec4 u_frostRegion;
// Viewport rectangle of the picture the source shows.
uniform vec4 u_picture;

// A table at x, linearly between its 256 entries, as the core reads its tables.
float tableAt(float x, int row) {
  float at = clamp(x, 0.0, 1.0) * ${(TABLE_SIZE - 1).toFixed(1)};
  int index = min(int(at), ${TABLE_SIZE - 2});
  float a = texelFetch(u_tables, ivec2(index, row), 0).r;
  float b = texelFetch(u_tables, ivec2(index + 1, row), 0).r;
  return mix(a, b, at - float(index));
}

// refractionOffset of core/math/snell.ts: thickness · tan(θi − θt), 0 past total reflection.
float refractionOffset(float slope, float ior, float thickness) {
  float incidence = atan(slope);
  float sine = sin(incidence) / ior;
  return abs(sine) > 1.0 ? 0.0 : thickness * tan(incidence - asin(sine));
}

vec2 pictureUv(vec2 viewport) {
  return (viewport - u_picture.xy) / u_picture.zw;
}

// The backdrop at uv: sharp, or \`frost\` of the way to the blurred copy.
vec4 backdrop(vec2 uv, vec2 dx, vec2 dy, float frost) {
  vec4 blurred = textureLod(u_frosted, (uv - u_frostRegion.xy) / u_frostRegion.zw, 0.0);
  if (frost >= 1.0) return blurred;
  vec4 sharp = textureGrad(u_source, uv, dx, dy);
  return frost > 0.0 ? mix(sharp, blurred, frost) : sharp;
}

// 1 inside the picture, 0 a device pixel outside it: there the page shows through unbent.
float inPicture(vec2 uv, vec2 devicePerUv) {
  vec2 inside = min(uv, 1.0 - uv) * devicePerUv;
  return clamp(min(inside.x, inside.y) + 0.5, 0.0, 1.0);
}

// The saturate() matrix of CSS Filter Effects; linear, so it applies to premultiplied colour.
vec3 saturateColour(vec3 c, float s) {
  mat3 m = mat3(
    0.213 + 0.787 * s, 0.213 - 0.213 * s, 0.213 - 0.213 * s,
    0.715 - 0.715 * s, 0.715 + 0.285 * s, 0.715 - 0.715 * s,
    0.072 - 0.072 * s, 0.072 - 0.072 * s, 0.072 + 0.928 * s);
  return m * c;
}

// The bent, dispersed, frosted and saturated backdrop at a viewport point shifted by \`shift\`
// viewport px, for a canvas of \`density\` device px per viewport px; \`frost\` is the share of the
// blurred backdrop, 0..1.
//
// Dispersion: red and blue are seen \`spread\` of the shift nearer and further than green, as
// channelScales of the core (the caller has weighted the spread by the fringe table). It is
// taken to first order, as the core's filter takes it: the difference between the red (blue)
// and the green image is read from a copy softened over FRINGE_SOFTEN CSS px and added to the
// sharp image. Read sharp, a parting of a fifth of a pixel turned every dark line on light paper
// into a one-pixel line of pure colour along each edge, and the fold of the image, which
// magnifies without bound, into wide single-colour bands: pixels with a channel spread of 48 or
// more over the grid card at DPR 3 were 25 437 without the fringe table, 6 701 with it, and are
// 0 this way (e2e/tests/webgl-refraction.spec.ts). At dispersion 0.25 the magnified stripes of
// the fold (some 10 px into a default rim) still came out yellow and brown (review: 470 pixels
// with a spread of 48 or more at DPR 3, SVG 0): there the spread is cut by the magnification
// along the shift, so that no fringe is wider on screen than where nothing is magnified; the
// soft copy spans FRINGE_SOFTEN CSS px of the backdrop rather than of the screen, of which it
// was a sliver; and the difference is held to what a softened picture can show.
//
// No Fresnel reflection is mixed in: reflecting a mean colour of the surroundings, it drew a
// grey line all round the outline, independent of the light, even without thickness (review;
// owner's conclusion 3: no line of its own). The reflection of the light is the highlight.
const float FRINGE_SOFTEN = 5.0;

vec4 refracted(vec2 point, vec2 shift, float spread, float frost, float saturation, float density) {
  vec2 seen = point + shift;
  vec2 uv = pictureUv(seen);
  vec2 dx = dFdx(uv);
  vec2 dy = dFdy(uv);
  vec4 c = backdrop(uv, dx, dy, frost);
  vec2 along = shift / max(length(shift), 1e-6);
  // Backdrop px per screen px along the shift: 1 unmagnified, 0 at the fold.
  float magnified = min(1.0, length((dx * along.x + dy * along.y) * u_picture.zw) * density);
  spread *= magnified;
  float soften = FRINGE_SOFTEN * density / max(magnified, 0.01);
  vec2 softX = dx * soften;
  vec2 softY = dy * soften;
  vec4 soft = textureGrad(u_source, uv, softX, softY);
  // A picture softened as a Gaussian of σ = FRINGE_SOFTEN / 2 changes by at most 1 / (σ√2π) per
  // px. The mip levels the copy is read from are boxes of 2ⁿ texels, which leave a pattern of
  // that period as sharp as it was (the stripes of the stand), and the difference across such an
  // edge is held to what the softened picture allows.
  float most = length(shift * spread) / (0.5 * FRINGE_SOFTEN * 2.5066283);
  c.r += clamp(textureGrad(u_source, pictureUv(seen - shift * spread), softX, softY).r - soft.r, -most, most);
  c.b += clamp(textureGrad(u_source, pictureUv(seen + shift * spread), softX, softY).b - soft.b, -most, most);
  c.rgb = clamp(saturateColour(c.rgb, saturation), 0.0, c.a);
  vec2 devicePerUv = 1.0 / max(abs(dx) + abs(dy), vec2(1e-6));
  return c * inPicture(uv, devicePerUv);
}

// The plate under text (lens.ts, Plate) at q, CSS px of the glass from its top left: 1 over
// \`box\` (left, top, right, bottom), fading out over \`fade\` past it, round at the corners.
float plateMask(vec2 q, vec4 box, float fade) {
  vec2 e = abs(q - 0.5 * (box.xy + box.zw)) - 0.5 * (box.zw - box.xy);
  return 1.0 - smoothstep(0.0, fade, length(max(e, 0.0)) + min(max(e.x, e.y), 0.0));
}

// The veil of a plate over the premultiplied colour c: \`look\` holds its opacity and its colour
// (0 black, 1 white).
vec4 veiled(vec4 c, vec4 look, float mask) {
  c.rgb = mix(c.rgb, vec3(look.y) * c.a, look.x * mask);
  return c;
}
`;

/**
 * One glass: the canvas covers its box (a device pixel more, see GridCanvas), and the lens layer
 * of the core cuts it to the outline.
 */
export const LENS_FRAGMENT = `${HEADER}${FIELD}${OPTICS}
// Size of the glass in CSS px without transforms; viewport rectangles of the bitmap as shown and
// of the box of the glass.
uniform vec2 u_layout;
uniform vec4 u_canvas;
uniform vec4 u_box;
// Half width, half height, radius and radius of the field's corners (fieldGeometry), bezel.
uniform vec4 u_shape;
uniform float u_bezel;
uniform bool u_quartic;
// ior, thickness, spread of the colour channels, frost in CSS px.
uniform vec4 u_optics;
uniform float u_saturation;
// The plate under the text: its box in CSS px of the glass (left, top, right, bottom), and its
// veil, the veil's colour, the share of the blurred backdrop and the fade (lens.ts).
uniform vec4 u_plate;
uniform vec4 u_plateLook;

void main() {
  vec2 point = u_canvas.xy + canvasUv() * u_canvas.zw;
  vec2 scale = u_box.zw / u_layout;
  vec2 q = (point - u_box.xy) / scale;
  float span;
  vec4 field = edgeField(q - 0.5 * u_layout, u_shape.xy, u_shape.z, u_shape.w, u_bezel, u_quartic, span);
  float slope = tableAt(field.x, 0);
  float spread = u_optics.z * tableAt(field.x, 1);
  float shift = refractionOffset(slope, u_optics.x, u_optics.y);
  float plate = plateMask(q, u_plate, u_plateLook.w);
  vec4 c = refracted(point, field.yz * shift * scale, spread, u_optics.w > 0.0 ? 1.0 : plate * u_plateLook.z, u_saturation, u_size.x / u_canvas.z);
  color = veiled(c, u_plateLook, plate);
}
`;

/**
 * Drops of a group merged by a cubic smooth maximum of their fields' distances (the union of
 * the shapes): S = max(a, b) + h³k/6 with h = max(k − |a − b|, 0)/k. It is C2, so the merged
 * outline and its normals have no crease, and the drops join once they are closer than k/3. Its
 * gradient is (1 − h²/2)∇a + (h²/2)∇b for a ≥ b; the same weights blend the optics of the drops
 * and the span of their fields (so that a drop alone is the single lens, corners included), and
 * the slope of the profile is scaled by |∇S|, which falls below 1 in the bridge, where the merged
 * surface is flatter than either drop.
 */
export const GROUP_FRAGMENT = `${HEADER}${FIELD}${OPTICS}
#define MAX_MEMBERS ${MAX_MEMBERS}
// Size of the group's canvas in CSS px without transforms; viewport rectangles of its bitmap as
// shown and of its box.
uniform vec2 u_layout;
uniform vec4 u_canvas;
uniform vec4 u_box;
uniform int u_count;
// Per drop, in CSS px of the canvas: centre and half size; radius, field radius, bezel, quartic;
// ior, thickness, spread, frost; saturation.
uniform vec4 u_rects[MAX_MEMBERS];
uniform vec4 u_shapes[MAX_MEMBERS];
uniform vec4 u_optics[MAX_MEMBERS];
uniform float u_saturations[MAX_MEMBERS];
uniform float u_reach;
uniform vec2 u_light;
uniform float u_specular;
uniform float u_dpr;
// Frost of the blurred copy: the strongest of the drops, or the blur of the plates under their
// text; the others take a share of it.
uniform float u_frost;
// The outer shadow of the drops, as a box-shadow (group.tsx): offset down, deviation of the
// Gaussian, spread taken off the shape, CSS px; opacity.
uniform vec4 u_shadow;
// Per drop, the plate under its text as in the lens (lens.ts): its box in CSS px of the canvas
// (left, top, right, bottom); its veil, the veil's colour, the share of the blur and the fade.
uniform vec4 u_plates[MAX_MEMBERS];
uniform vec4 u_plateLooks[MAX_MEMBERS];

// lobeAlpha of core/maps/light.ts.
float lobe(float facing, float back) {
  float square = facing * facing;
  return facing > 0.0 ? square * square * square * square : back * square * square * square;
}

// The error function, Abramowitz and Stegun 7.1.26 (error under 1.5e-7).
float erf(float x) {
  float t = 1.0 / (1.0 + 0.3275911 * abs(x));
  float y = 1.0 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-x * x);
  return x < 0.0 ? -y : y;
}

// What a CSS box-shadow of blur 2σ covers at p: a box of half size h with corners of radius r,
// centred at the origin, blurred by a Gaussian of deviation σ. Across each row of the box the
// Gaussian integrates in closed form (erf); down the rows, six samples over its ±3σ.
float boxShadow(vec2 p, vec2 h, float r, float sigma) {
  float from = max(-h.y, p.y - 3.0 * sigma);
  float to = min(h.y, p.y + 3.0 * sigma);
  if (to <= from || abs(p.x) > h.x + 3.0 * sigma) return 0.0;
  float stride = (to - from) / 6.0;
  float k = 0.7071067811865476 / sigma;
  float sum = 0.0;
  for (int i = 0; i < 6; i++) {
    float y = from + (float(i) + 0.5) * stride;
    float corner = max(abs(y) - h.y + r, 0.0);
    float w = h.x - r + sqrt(max(r * r - corner * corner, 0.0));
    float d = (p.y - y) / sigma;
    sum += exp(-0.5 * d * d) * (erf((p.x + w) * k) - erf((p.x - w) * k));
  }
  return sum * stride * 0.19947114020071635 / sigma;
}

void main() {
  vec2 point = u_canvas.xy + canvasUv() * u_canvas.zw;
  vec2 scale = u_box.zw / u_layout;
  vec2 p = (point - u_box.xy) / scale;
  float merged = -1e9;
  vec2 gradient = vec2(0.0);
  float weights[MAX_MEMBERS];
  float spans[MAX_MEMBERS];
  for (int i = 0; i < MAX_MEMBERS; i++) {
    weights[i] = 0.0;
    spans[i] = 1.0;
    if (i >= u_count) continue;
    vec4 shape = u_shapes[i];
    float span;
    vec4 field = edgeField(p - u_rects[i].xy, u_rects[i].zw, shape.x, shape.y, shape.z, shape.w > 0.5, span);
    spans[i] = span;
    if (i == 0) {
      merged = field.w;
      gradient = field.yz;
      weights[0] = 1.0;
      continue;
    }
    float h = max(u_reach - abs(merged - field.w), 0.0) / u_reach;
    float keep = merged >= field.w ? 1.0 - 0.5 * h * h : 0.5 * h * h;
    merged = max(merged, field.w) + h * h * h * u_reach / 6.0;
    gradient = keep * gradient + (1.0 - keep) * field.yz;
    for (int j = 0; j < MAX_MEMBERS; j++) {
      if (j < i) weights[j] *= keep;
    }
    weights[i] = 1.0 - keep;
  }

  float bezel = 0.0;
  float span = 0.0;
  float thickness = 0.0;
  float ior = 0.0;
  float spread = 0.0;
  float frost = 0.0;
  float saturation = 0.0;
  for (int i = 0; i < MAX_MEMBERS; i++) {
    float w = weights[i];
    bezel += w * u_shapes[i].z;
    span += w * spans[i];
    ior += w * u_optics[i].x;
    thickness += w * u_optics[i].y;
    spread += w * u_optics[i].z;
    frost += w * u_optics[i].w;
    saturation += w * u_saturations[i];
  }
  // Across the bezel as edgeField has it: a drop alone bends its corners as the single lens does
  // (merged / bezel made the bezel of a corner rounded below it some 19 % short on the diagonal).
  float x = merged / span;
  float slope = 0.0;
  float edgeSlope = 0.0;
  float fringe = 0.0;
  for (int i = 0; i < MAX_MEMBERS; i++) {
    if (weights[i] > 0.0) {
      slope += weights[i] * tableAt(x, i);
      edgeSlope += weights[i] * tableAt(0.0, i);
      fringe += weights[i] * tableAt(x, MAX_MEMBERS + i);
    }
  }
  spread *= fringe;
  float steepness = length(gradient);
  vec2 inward = gradient / max(steepness, 1e-6);
  slope *= steepness;

  float shift = refractionOffset(slope, ior, thickness);
  // The plates under the text of the drops: blurred backdrop, then their veils.
  float blurred = u_frost > 0.0 ? frost / u_frost : 0.0;
  float masks[MAX_MEMBERS];
  for (int i = 0; i < MAX_MEMBERS; i++) {
    masks[i] = 0.0;
    if (i >= u_count || u_plateLooks[i].z <= 0.0) continue;
    masks[i] = plateMask(p, u_plates[i], u_plateLooks[i].w);
    blurred = max(blurred, masks[i] * u_plateLooks[i].z);
  }
  vec4 c = refracted(point, inward * shift * scale, spread, blurred, saturation, u_size.x / u_canvas.z);
  for (int i = 0; i < MAX_MEMBERS; i++) {
    if (masks[i] > 0.0) c = veiled(c, u_plateLooks[i], masks[i]);
  }

  // The highlight of the merged outline, as the core draws it on a single glass: a line at the
  // outline (a device pixel, fading over 1.5 CSS px), Fresnel's grazing factor of the same normal
  // and a faint glow, times the lobe (n·l)⁸ towards the light and 0.5·(−n·l)⁶ away from it; and
  // the soft band across the bezel, lit on both sides. A concave rim faces the other way.
  // The line and the glow face as the outline's normal does, the gradient normalised: the outline
  // of the bridge's neck has |∇S| of 0.3–0.5, and (|∇S| n·l)⁸ put its highlight out (review). The
  // band deep in the bridge keeps the unnormalised gradient: in the saddle the gradient vanishes
  // while its direction flips, and normalised it drew a seam of light down the joined drops.
  float depth = merged;
  float cosine = inversesqrt(1.0 + slope * slope);
  float line = clamp(1.0 - max(0.0, depth - 1.0 / u_dpr) / 1.5, 0.0, 1.0);
  float glow = clamp(1.0 - depth / min(7.0, bezel), 0.0, 1.0);
  float strength = min(1.0, max(pow(1.0 - cosine, 5.0), line * line) + 0.14 * glow * glow);
  float across = abs(x - 0.45) / 0.3;
  float band = across < 1.0 ? 0.08 * (1.0 + cos(3.141592653589793 * across)) : 0.0;
  float side = edgeSlope < 0.0 ? 1.0 : -1.0;
  float lit = u_specular * strength * lobe(side * dot(inward, u_light), 0.5);
  float banded = u_specular * band * lobe(side * dot(gradient, u_light), 1.0);
  c = c * (1.0 - lit) + c.a * lit;
  c = c * (1.0 - banded) + c.a * banded;

  // Antialiased merged outline, from the distance in device px.
  float outline = merged / max(steepness, 0.25) * scale.x * u_dpr;
  float cover = clamp(outline + 0.5, 0.0, 1.0);
  color = c * cover;
  // The outer shadow, under the glass and seen only past it: the box-shadow the core gives a
  // single glass (core/surface.ts), cast by each drop and joined as overlapping shadows join,
  // 1 − Π(1 − s). An erf edge of the merged field drew small round drops half again as dark as
  // that box-shadow and stopped short (review): a Gaussian of a disc of about σ is far from the
  // erf of its distance. Bridges cast none of their own; the drops' shadows lie under them.
  if (u_shadow.w > 0.0 && cover < 1.0) {
    float clear = 1.0;
    for (int i = 0; i < MAX_MEMBERS; i++) {
      if (i >= u_count) break;
      vec2 h = max(u_rects[i].zw - u_shadow.z, 0.0);
      float r = min(max(u_shapes[i].x - u_shadow.z, 0.0), min(h.x, h.y));
      clear *= 1.0 - boxShadow(p - u_rects[i].xy - vec2(0.0, u_shadow.x), h, r, max(u_shadow.y, 0.5));
    }
    color += vec4(0.0, 0.0, 0.0, u_shadow.w * (1.0 - clear) * (1.0 - cover));
  }
}
`;

/**
 * One pass of the separable Gaussian of frost.ts: from `u_input` at mip level `u_lod`, the
 * rectangle `u_region` of its uv mapped onto the target, 2·u_taps + 1 taps `u_step` apart.
 */
export const BLUR_FRAGMENT = `${HEADER}
uniform mediump sampler2D u_input;
uniform vec4 u_region;
uniform vec2 u_step;
uniform float u_lod;
uniform float u_sigma;
uniform int u_taps;

void main() {
  vec2 at = u_region.xy + gl_FragCoord.xy / u_size * u_region.zw;
  vec4 sum = textureLod(u_input, at, u_lod);
  float total = 1.0;
  for (int k = 1; k <= 48; k++) {
    if (k > u_taps) break;
    float weight = exp(-0.5 * float(k * k) / (u_sigma * u_sigma));
    sum += weight * (textureLod(u_input, at + float(k) * u_step, u_lod) + textureLod(u_input, at - float(k) * u_step, u_lod));
    total += 2.0 * weight;
  }
  color = sum / total;
}
`;
