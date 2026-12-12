import { describe, expect, it } from 'vitest';
import { edgeField } from '../math/field';
import type { DisplacementMapSpec, LightMapSpec, MapSpec } from './plan';
import type { RasterJob } from './raster';
import { rasterJob, rasterizeRows } from './raster';

const PILL: DisplacementMapSpec = {
  kind: 'displacement',
  width: 200,
  height: 100,
  radius: 30,
  shape: 'round',
  bezel: 20,
  margin: 0,
  profile: 'convex',
  density: 2,
  ior: 1.5,
  thickness: 20,
  dither: false,
};

interface Rendered {
  job: RasterJob;
  pixels: Uint8ClampedArray;
  at: (col: number, row: number) => number[];
}

function render(spec: MapSpec): Rendered {
  const job = rasterJob(spec);
  const pixels = new Uint8ClampedArray(job.width * job.height * 4);
  rasterizeRows(job, edgeField, pixels, 0, job.height);
  return {
    job,
    pixels,
    at: (col, row) => Array.from(pixels.subarray((row * job.width + col) * 4, (row * job.width + col) * 4 + 4)),
  };
}

/** thickness · tan(θi − θt) for the convex profile, written out independently of the library. */
function convexDisplacement(t: number, thickness: number, ior: number): number {
  const u = 1 - Math.max(t, 0.02);
  const incidence = Math.atan(u ** 3 / (1 - u ** 4) ** 0.75);
  return thickness * Math.tan(incidence - Math.asin(Math.sin(incidence) / ior));
}

const MAX = 16.734411;
const SCALE = (MAX * 255) / 127;
const LEVEL = SCALE / 255;
const decode = (byte: number) => SCALE * (byte / 255 - 0.5);

describe('displacement map', () => {
  const map = render(PILL);

  it('is rendered at the requested density', () => {
    expect(map.job.width).toBe(400);
    expect(map.job.height).toBe(200);
  });

  it('leaves the middle neutral: 128 in red and green, no mask', () => {
    expect(map.at(200, 100)).toEqual([128, 128, 0, 255]);
    expect(map.at(60, 100)).toEqual([128, 128, 0, 255]);
    expect(map.at(200, 45)).toEqual([128, 128, 0, 255]);
  });

  it('is opaque everywhere', () => {
    let translucent = 0;
    for (let i = 3; i < map.pixels.length; i += 4) if (map.pixels[i] !== 255) translucent++;
    expect(translucent).toBe(0);
  });

  it('encodes 128 + round(127 · d / max) across a straight side', () => {
    // Bytes worked out by hand from the formula of the brief for pixel centres 0.25, 1.75,
    // 2.75, 4.75 and 7.75 px inside the left side.
    expect(map.at(0, 100)[0]).toBe(255);
    expect(map.at(3, 100)[0]).toBe(201);
    expect(map.at(5, 100)[0]).toBe(181);
    expect(map.at(9, 100)[0]).toBe(157);
    expect(map.at(15, 100)[0]).toBe(141);
  });

  it('decodes with scale · (c / 255 − 0.5) to the displacement within one level', () => {
    for (let col = 0; col < 40; col++) {
      const [red, green] = map.at(col, 100);
      const expected = convexDisplacement((col + 0.5) / 2 / 20, 20, 1.5);
      // The extra tenth of a level is the linear interpolation of the 256-sample table.
      expect(Math.abs(decode(red) - expected)).toBeLessThanOrEqual(LEVEL * 1.1);
      expect(Math.abs(decode(green))).toBeLessThanOrEqual(LEVEL);
    }
  });

  it('would lose half of the displacement with scale = max', () => {
    const expected = convexDisplacement(0.25 / 20, 20, 1.5);
    expect(MAX * (map.at(0, 100)[0] / 255 - 0.5)).toBeLessThan(expected * 0.52);
  });

  it('points into the shape on every side', () => {
    expect(map.at(2, 100)[0]).toBeGreaterThan(128);
    expect(map.at(397, 100)[0]).toBeLessThan(128);
    expect(map.at(200, 2)[1]).toBeGreaterThan(128);
    expect(map.at(200, 197)[1]).toBeLessThan(128);
    expect(map.at(2, 100)[1]).toBe(128);
    expect(map.at(200, 2)[0]).toBe(128);
  });

  it('is mirror symmetric', () => {
    const { width, height } = map.job;
    const broken: string[] = [];
    for (let row = 0; row < height; row++) {
      for (let col = 0; col < width; col++) {
        const [red, green, blue] = map.at(col, row);
        const [leftRight, sameGreen, sameBlue] = map.at(width - 1 - col, row);
        const [sameRed, topBottom] = map.at(col, height - 1 - row);
        // The component across the axis flips around 128, everything else is unchanged.
        const mirrored =
          red + leftRight === 256 &&
          sameGreen === green &&
          sameBlue === blue &&
          sameRed === red &&
          green + topBottom === 256;
        if (!mirrored) broken.push(`${col},${row}`);
      }
    }
    expect(broken).toEqual([]);
  });

  it('displaces equally along x and y on the diagonal of a corner', () => {
    for (const k of [12, 16, 20, 25, 30]) {
      const [red, green] = map.at(k, k);
      expect(red).toBe(green);
      expect(red).toBeGreaterThan(128);
    }
  });

  it('repeats the outline value outside the outline, for the antialiased rim of the layer', () => {
    // 127 · cos 45° = 89.8, on top of 128.
    expect(map.at(0, 0)).toEqual([218, 218, 255, 255]);
  });

  it('masks the bezel in blue: full where the backdrop moves, fading out before the middle', () => {
    expect(map.at(0, 100)[2]).toBe(255);
    expect(map.at(20, 100)[2]).toBe(255);
    expect(map.at(39, 100)[2]).toBe(0);
    let previous = 255;
    let partial = 0;
    for (let col = 0; col < 200; col++) {
      const blue = map.at(col, 100)[2];
      expect(blue).toBeLessThanOrEqual(previous);
      if (blue > 0 && blue < 255) partial++;
      previous = blue;
    }
    expect(partial).toBeGreaterThan(0);
  });

  it('masks fully every pixel whose red or green byte is not 128', () => {
    // A mask that only filled up at a larger displacement would blend moved and unmoved
    // backdrop into a double image along the inner side of the bezel.
    let unmasked = 0;
    let fading = 0;
    for (let i = 0; i < map.pixels.length; i += 4) {
      const moved = map.pixels[i] !== 128 || map.pixels[i + 1] !== 128;
      if (moved && map.pixels[i + 2] !== 255) unmasked++;
      if (!moved && map.pixels[i + 2] > 0) fading++;
    }
    expect(unmasked).toBe(0);
    expect(fading).toBeGreaterThan(1000);
  });

  it('renders row by row to the same result', () => {
    const { job } = map;
    const sliced = new Uint8ClampedArray(map.pixels.length);
    for (let row = 0; row < job.height; row += 13) {
      rasterizeRows(job, edgeField, sliced, row, Math.min(row + 13, job.height));
    }
    expect(Buffer.from(sliced.buffer).equals(Buffer.from(map.pixels.buffer))).toBe(true);
  });
});

describe('displacement map of a concave rim', () => {
  // The profile of the brief that reads the backdrop from outside the outline, with the margin
  // planLens gives it for that.
  const concave = render({ ...PILL, profile: 'concave', margin: 18 });
  const left = (depth: number) => concave.at(Math.floor((18 + depth) * 2), 136);

  it('points out of the shape: bytes below 128 on the left side, above on the right', () => {
    for (const depth of [0.25, 1.75, 4.75, 7.75]) {
      expect(left(depth)[0], `depth ${depth}`).toBeLessThan(128);
      expect(left(depth)[1]).toBe(128);
    }
    expect(left(0.25)[0]).toBe(1);
    expect(concave.at(concave.job.width - 1 - 36, 136)[0]).toBe(255);
  });

  it('masks the rim fully in blue, so the filter does not leave the backdrop untouched', () => {
    for (const depth of [0.25, 4.75, 9.75]) expect(left(depth)[2]).toBe(255);
    expect(concave.at(236, 136)).toEqual([128, 128, 0, 255]);
  });

  it('repeats the outline value over the margin outside the outline', () => {
    for (const col of [0, 10, 35]) expect(concave.at(col, 136)).toEqual(left(0.25));
  });

  it('mirrors the convex map byte for byte', () => {
    const convex = render({ ...PILL, margin: 18 });
    for (const [col, row] of [
      [36, 118],
      [40, 118],
      [50, 50],
      [218, 40],
    ]) {
      const [red, green, blue] = concave.at(col, row);
      const [convexRed, convexGreen, convexBlue] = convex.at(col, row);
      expect(red + convexRed).toBe(256);
      expect(green + convexGreen).toBe(256);
      expect(blue).toBe(convexBlue);
    }
  });
});

describe('displacement map of a lip', () => {
  const lip = render({ ...PILL, profile: 'lip', thickness: 40 });
  const red = (depth: number) => lip.at(Math.floor(depth * 2), 100)[0];

  it('bends inwards on the ridge and outwards in the dish behind it', () => {
    expect(red(1)).toBeGreaterThan(128);
    expect(red(4)).toBeGreaterThan(128);
    // The ridge is at 0.29 of the bezel, 5.8 px.
    expect(red(7)).toBeLessThan(128);
    expect(red(10)).toBeLessThan(128);
    expect(lip.at(Math.floor(10 * 2), 100)[2]).toBe(255);
  });
});

describe('weights map', () => {
  const aux = render({ ...PILL, kind: 'aux' });
  const shift = render(PILL);

  it('holds the blur weight in red and green and the colour spread in blue, opaque, black in the middle', () => {
    expect(aux.job.mode).toBe('aux');
    expect(aux.at(200, 100)).toEqual([0, 0, 0, 255]);
    let translucent = 0;
    for (let i = 3; i < aux.pixels.length; i += 4) if (aux.pixels[i] !== 255) translucent++;
    expect(translucent).toBe(0);
    // At the outline the picture is squeezed: blurred, no spread.
    expect(aux.at(1, 100)[2]).toBe(0);
    // Further in the channels part.
    expect(Math.max(...Array.from({ length: 40 }, (_, col) => aux.at(col, 100)[2]))).toBeGreaterThan(200);
  });

  it('splits the blur by the normal: along x on a side, along y on the top, half and half on the diagonal', () => {
    // 0.75 px inside the left side and the top, fully blurred, and only across the outline.
    const [leftX, leftY] = aux.at(1, 100);
    const [topX, topY] = aux.at(200, 1);
    expect(leftX).toBeGreaterThan(250);
    expect(leftY).toBeLessThan(3);
    expect(topX).toBeLessThan(3);
    expect(topY).toBeGreaterThan(250);
    // On the diagonal of a corner, as deep: the filter lays the y copy at half over the x copy.
    const [cornerX, cornerY] = aux.at(18, 18);
    expect(cornerX).toBeGreaterThan(245);
    expect(Math.abs(cornerY - 128)).toBeLessThan(8);
  });

  it('is black past the band in which the displacement map has a mask', () => {
    const lastMasked = Array.from({ length: 200 }, (_, col) => col).filter((col) => shift.at(col, 100)[2] > 0).pop() ?? 0;
    expect(lastMasked).toBeGreaterThan(20);
    for (let col = lastMasked + 2; col < 200; col++) expect(aux.at(col, 100)).toEqual([0, 0, 0, 255]);
  });
});

describe('displacement map: what the rasteriser skips', () => {
  // A corner wider than the bezel, superellipse and circular, and a margin around the shape.
  for (const shape of ['round', 'squircle'] as const) {
    it(`computes every pixel of the bezel and nothing else (${shape})`, () => {
      const spec: DisplacementMapSpec = { ...PILL, radius: 40, bezel: 16, margin: 6, shape };
      const { job, at } = render(spec);
      const out = [0, 0, 0, 0];
      const wrong: string[] = [];
      let inBezel = 0;
      for (let row = 0; row < job.height; row++) {
        for (let col = 0; col < job.width; col++) {
          const x = (col + 0.5) * job.stepX - job.centerX;
          const y = (row + 0.5) * job.stepY - job.centerY;
          edgeField(x, y, job.halfW, job.halfH, job.radius, job.fieldRadius, job.bezel, job.quartic, out);
          const [red, green, blue] = at(col, row);
          if (out[0] >= 1) {
            // Past the bezel: neutral, whether the pixel was visited or skipped.
            if (red !== 128 || green !== 128 || blue !== 0) wrong.push(`middle ${col},${row}`);
          } else if (out[0] <= 0.5) {
            // The outer half of the bezel, and everything outside the outline: displaced.
            if (blue !== 255 || (red === 128 && green === 128)) wrong.push(`bezel ${col},${row}`);
            inBezel++;
          }
        }
      }
      expect(wrong).toEqual([]);
      expect(inBezel).toBeGreaterThan(10000);
    });
  }

  it('places the shape inside the margin', () => {
    const { job, at } = render({ ...PILL, margin: 10 });
    expect(job.width).toBe(440);
    expect(job.height).toBe(240);
    // The left side of the shape is 10 px, or 20 map pixels, in from the left of the map.
    expect(at(20, 120)[0]).toBe(255);
    expect(at(220, 120)).toEqual([128, 128, 0, 255]);
  });
});

describe('displacement map: corner tighter than the bezel', () => {
  it('turns the displacement by a few degrees at most between neighbouring pixels', () => {
    const { job, at } = render({ ...PILL, height: 200, radius: 8, bezel: 32, thickness: 32 });
    // The direction is only meaningful where the bytes are well away from 128: with 12 levels
    // or more, rounding moves it by up to 3.4° per pixel.
    const direction = (col: number, row: number) => {
      const [red, green] = at(col, row);
      const length = Math.hypot(red - 128, green - 128);
      return length < 12 ? undefined : [(red - 128) / length, (green - 128) / length];
    };
    let largest = 0;
    let compared = 0;
    for (let row = 1; row < job.height; row++) {
      for (let col = 1; col < job.width; col++) {
        const here = direction(col, row);
        if (!here) continue;
        for (const there of [direction(col - 1, row), direction(col, row - 1)]) {
          if (!there) continue;
          const cosine = Math.min(1, here[0] * there[0] + here[1] * there[1]);
          largest = Math.max(largest, (Math.acos(cosine) * 180) / Math.PI);
          compared++;
        }
      }
    }
    expect(compared).toBeGreaterThan(40000);
    // The exact distance field of this shape folds by 90° along the corner diagonals from
    // 8 px inside the outline, where the displacement is still 23 levels.
    expect(largest).toBeLessThan(12);
  });
});

describe('dithered displacement map', () => {
  const spec: DisplacementMapSpec = { ...PILL, radius: 10, thickness: 60 };
  const plain = render(spec);
  const dithered = render({ ...spec, dither: true });
  // Rows along the straight side, away from where the corners start to turn the direction.
  const rows = Array.from({ length: 50 }, (_, i) => 75 + i);
  const max = 60 * (MAX / 20);

  it('never moves a byte by more than one level, and does move some', () => {
    let largest = 0;
    let moved = 0;
    for (let i = 0; i < plain.pixels.length; i++) {
      const difference = Math.abs(plain.pixels[i] - dithered.pixels[i]);
      largest = Math.max(largest, difference);
      if (difference > 0) moved++;
    }
    expect(largest).toBe(1);
    expect(moved).toBeGreaterThan(5000);
  });

  it('keeps the neutral middle and the mask exact', () => {
    expect(dithered.at(200, 100)).toEqual([128, 128, 0, 255]);
    let changed = 0;
    for (let i = 2; i < plain.pixels.length; i += 4) {
      if (dithered.pixels[i] !== plain.pixels[i]) changed++;
    }
    expect(changed).toBe(0);
  });

  it('averages to the unrounded displacement where plain rounding is stuck on one level', () => {
    let checked = 0;
    for (let col = 2; col < 36; col++) {
      const exact = (127 * convexDisplacement((col + 0.5) / 2 / 20, 60, 1.5)) / max;
      const fraction = exact - Math.floor(exact);
      if (fraction < 0.25 || fraction > 0.75) continue;

      const plainBytes = new Set(rows.map((row) => plain.at(col, row)[0]));
      const ditheredBytes = rows.map((row) => dithered.at(col, row)[0]);
      const mean = ditheredBytes.reduce((sum, byte) => sum + byte, 0) / rows.length - 128;

      expect(plainBytes.size).toBe(1);
      expect(new Set(ditheredBytes).size).toBe(2);
      expect(Math.abs(mean - exact)).toBeLessThan(0.12);
      checked++;
    }
    expect(checked).toBeGreaterThan(5);
  });
});

describe('band map', () => {
  it('is white, transparent at the outline and in the middle, and lit across the bezel', () => {
    const band = render({
      kind: 'band',
      width: 200,
      height: 100,
      radius: 30,
      shape: 'round',
      bezel: 20,
      margin: 0,
      profile: 'convex',
      density: 2,
    });
    expect(band.job.mode).toBe('alpha');
    expect(band.at(0, 100)[3]).toBe(0);
    expect(band.at(200, 100)[3]).toBe(0);
    // 0.45 of a 20 px bezel: 9 px, map column 18; 0.16 of full alpha.
    expect(band.at(18, 100).slice(0, 3)).toEqual([255, 255, 255]);
    expect(Math.abs(band.at(18, 100)[3] - 0.16 * 255)).toBeLessThan(1.5);
  });
});

describe('light map', () => {
  const spec: LightMapSpec = {
    kind: 'light',
    width: 200,
    height: 100,
    radius: 30,
    shape: 'round',
    bezel: 20,
    margin: 0,
    profile: 'convex',
    density: 2,
  };
  const map = render(spec);

  it('is white with the strength of the rim in alpha', () => {
    let coloured = 0;
    let lit = 0;
    for (let i = 0; i < map.pixels.length; i += 4) {
      if (map.pixels[i] + map.pixels[i + 1] + map.pixels[i + 2] !== 765) coloured++;
      if (map.pixels[i + 3] > 0) lit++;
    }
    expect(coloured).toBe(0);
    expect(lit).toBeGreaterThan(5000);
    expect(lit).toBeLessThan(20000);
  });

  it('is transparent in the middle', () => {
    expect(map.at(200, 100)[3]).toBe(0);
    expect(map.at(100, 60)[3]).toBe(0);
  });

  it('is strongest on the outline and gone 7 px inside', () => {
    expect(map.at(0, 100)[3]).toBeGreaterThan(180);
    let previous = 255;
    for (let col = 0; col < 200; col++) {
      const alpha = map.at(col, 100)[3];
      expect(alpha).toBeLessThanOrEqual(previous);
      previous = alpha;
    }
    expect(map.at(10, 100)[3]).toBeGreaterThan(0);
    expect(map.at(16, 100)[3]).toBe(0);
  });

  it('does not depend on the direction of the side: the light is applied later', () => {
    const left = map.at(0, 100)[3];
    expect(map.at(399, 100)[3]).toBe(left);
    expect(map.at(200, 0)[3]).toBe(left);
    expect(map.at(200, 199)[3]).toBe(left);
  });

  it('is transparent outside the outline', () => {
    expect(map.at(0, 0)[3]).toBe(0);
    expect(map.at(10, 10)[3]).toBe(0);
  });

  it('covers a pixel that the outline cuts in half by half', () => {
    // A margin of half a map pixel puts the centre of the first column exactly on the outline.
    const shifted = render({ ...spec, margin: 0.25 });
    expect(shifted.job.width).toBe(401);
    expect(Math.abs(shifted.at(0, 100)[3] - 127.5 * shifted.job.lut[0])).toBeLessThanOrEqual(0.5);
    expect(shifted.at(1, 100)[3]).toBeGreaterThan(shifted.at(0, 100)[3]);
  });
});
