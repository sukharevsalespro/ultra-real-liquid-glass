import type { edgeField } from '../math/field';
import { fieldGeometry } from '../math/field';
import { auxLuts, bandLut, displacementLut, lightLut, lutPeak } from './lut';
import type { MapSpec } from './plan';

/** Everything the rasteriser needs, in a form that survives structured cloning into a worker. */
export interface RasterJob {
  /**
   * `shift`: displacement in R and G, mask of the rim in B. `aux`: `lut` split by the normal into
   * R and G, `lut2` in B. `alpha`: white with `lut` in alpha.
   */
  mode: 'shift' | 'aux' | 'alpha';
  /** Size of the map in map pixels. */
  width: number;
  height: number;
  /** CSS px per map pixel along each axis. */
  stepX: number;
  stepY: number;
  /** Centre of the shape, in CSS px from the top left corner of the map. */
  centerX: number;
  centerY: number;
  halfW: number;
  halfH: number;
  radius: number;
  fieldRadius: number;
  bezel: number;
  quartic: boolean;
  /** Across the bezel: displacement as a fraction of its peak, a weight, or a strength. */
  lut: Float32Array;
  /** The second weight of an `aux` map; empty otherwise. */
  lut2: Float32Array;
  /**
   * Byte value per unit of the table: 255 for weights and alpha; 510 · 127 for the mask of the
   * bezel, which is full from half a level of displacement.
   */
  gain: number;
  /** Depth in CSS px past which the table no longer changes a byte; nothing deeper is computed. */
  band: number;
  dither: boolean;
}

export function rasterJob(spec: MapSpec): RasterJob {
  const geometry = fieldGeometry(spec.width, spec.height, spec.radius, spec.bezel);
  const cssWidth = spec.width + 2 * spec.margin;
  const cssHeight = spec.height + 2 * spec.margin;
  const width = Math.max(1, Math.round(cssWidth * spec.density));
  const height = Math.max(1, Math.round(cssHeight * spec.density));

  const mode = spec.kind === 'displacement' ? 'shift' : spec.kind === 'aux' ? 'aux' : 'alpha';
  let lut: Float32Array;
  let lut2: Float32Array = new Float32Array(0);
  // Where the displacement no longer changes a byte nothing is computed; the weights of the
  // filter matter only where there is displacement, so they share its band.
  let visible: Float32Array;
  if (!('ior' in spec)) {
    lut = spec.kind === 'light' ? lightLut(spec.profile, geometry.bezel, cssWidth / width) : bandLut();
    visible = lut;
  } else {
    const shift = displacementLut(spec.profile, spec.ior, spec.thickness);
    const peak = lutPeak(shift);
    if (spec.kind === 'aux') {
      ({ blur: lut, dispersion: lut2 } = auxLuts(shift, geometry.bezel));
    } else {
      lut = shift;
    }
    if (peak > 0) for (let i = 0; i < shift.length; i++) shift[i] /= peak;
    visible = shift;
  }
  const gain = spec.kind === 'displacement' ? 510 * 127 : 255;
  const visibleGain = mode === 'alpha' ? 255 : 510 * 127;
  let lastVisible = 0;
  for (let i = 0; i < visible.length; i++) {
    if (Math.abs(visible[i]) * visibleGain >= 0.5) lastVisible = i;
  }

  return {
    mode,
    width,
    height,
    stepX: cssWidth / width,
    stepY: cssHeight / height,
    centerX: cssWidth / 2,
    centerY: cssHeight / 2,
    ...geometry,
    quartic: spec.shape === 'squircle',
    lut,
    lut2,
    gain,
    band: geometry.bezel * Math.min(1, (lastVisible + 1) / (visible.length - 1)),
    dither: spec.kind === 'displacement' && spec.dither,
  };
}

/**
 * Writes rows [rowStart, rowEnd) of a map into RGBA `pixels`.
 *
 * Displacement map: R and G hold the x and y displacement as 128 + round(127 · d / max), B is
 * the mask of the bezel, A is 255. The mask is 255 wherever the displacement is half a level or
 * more, that is wherever a byte can differ from 128, and fades to 0 across the pixels that
 * round to 128: what the filter blends there is the backdrop with itself. The middle is
 * (128, 128, 0, 255) and is never computed. Pixels outside the outline repeat the value on it,
 * so the antialiased rim of the clipped layer is refracted too.
 *
 * Weights (`aux`): the blur weight split into R (along x) and G (along y), the colour spread in
 * B, A is 255; the middle is (0, 0, 0, 255).
 *
 * Light maps: white, with the strength of the specular rim in alpha.
 *
 * Self-contained on purpose: the map worker is built from this function's source text, so the
 * body must not reference anything declared outside it, and must not declare inner functions.
 * The field arrives as an argument for the same reason.
 */
export function rasterizeRows(
  job: RasterJob,
  field: typeof edgeField,
  pixels: Uint8ClampedArray,
  rowStart: number,
  rowEnd: number,
): void {
  const width = job.width;
  const lut = job.lut;
  const lut2 = job.lut2;
  const last = lut.length - 1;
  const sample = [0, 0, 0, 0];
  const pixelsPerPx = 2 / (job.stepX + job.stepY);

  // The neutral pixel goes through a byte view, so its 32-bit value has the byte order of
  // whatever machine this runs on.
  const neutral = new Uint32Array(
    new Uint8Array(
      job.mode === 'alpha' ? [255, 255, 255, 0] : job.mode === 'aux' ? [0, 0, 0, 255] : [128, 128, 0, 255],
    ).buffer,
  )[0];
  new Uint32Array(
    pixels.buffer,
    pixels.byteOffset + rowStart * width * 4,
    (rowEnd - rowStart) * width,
  ).fill(neutral);

  for (let row = rowStart; row < rowEnd; row++) {
    const y = (row + 0.5) * job.stepY - job.centerY;
    // Only the band differs from the neutral fill: a whole row next to the top and bottom
    // sides, the corner boxes below that, two strips of band width in between.
    const fromSide = job.halfH - Math.abs(y);
    const depth =
      fromSide < job.band ? Infinity : fromSide < job.fieldRadius ? job.fieldRadius : job.band;
    const strip = Math.min(width, Math.ceil((job.centerX - job.halfW + depth) / job.stepX));

    for (let side = 0; side < 2; side++) {
      const end = side ? width : strip;
      for (let col = side ? Math.max(strip, width - strip) : 0; col < end; col++) {
        const x = (col + 0.5) * job.stepX - job.centerX;
        field(
          x,
          y,
          job.halfW,
          job.halfH,
          job.radius,
          job.fieldRadius,
          job.bezel,
          job.quartic,
          sample,
        );
        const at = Math.min(Math.max(sample[0], 0), 1) * last;
        const index = Math.min(at | 0, last - 1);
        const share = at - index;
        const value = lut[index] + (lut[index + 1] - lut[index]) * share;
        const offset = (row * width + col) * 4;

        // A Uint8ClampedArray rounds to the nearest integer and clamps on assignment.
        if (job.mode === 'alpha') {
          const coverage = Math.min(Math.max(sample[3] * pixelsPerPx + 0.5, 0), 1);
          pixels[offset + 3] = job.gain * value * coverage;
        } else if (job.mode === 'aux') {
          // The blur is split between a copy blurred along x and one blurred along y by the
          // square of each component of the normal. The filter merges them in that order, so the
          // share of the second is ny²·w, and the first gets nx²·w out of what the second leaves.
          const alongY = value * sample[2] * sample[2];
          pixels[offset] = job.gain * (alongY < 1 ? (value - alongY) / (1 - alongY) : 0);
          pixels[offset + 1] = job.gain * alongY;
          pixels[offset + 2] = job.gain * (lut2[index] + (lut2[index + 1] - lut2[index]) * share);
        } else {
          let jitterX = 0;
          let jitterY = 0;
          if (job.dither) {
            // Interleaved gradient noise (Jimenez, "Next Generation Post Processing in Call of
            // Duty: Advanced Warfare", SIGGRAPH 2014): ±half a level before rounding turns the
            // steps of an over-budget map into noise of one device pixel.
            jitterX = 0.06711056 * col + 0.00583715 * row;
            jitterX = 52.9829189 * (jitterX - Math.floor(jitterX));
            jitterX -= Math.floor(jitterX) + 0.5;
            jitterY = 0.06711056 * (col + 37) + 0.00583715 * (row + 61);
            jitterY = 52.9829189 * (jitterY - Math.floor(jitterY));
            jitterY -= Math.floor(jitterY) + 0.5;
          }
          pixels[offset] = 128 + 127 * value * sample[1] + jitterX;
          pixels[offset + 1] = 128 + 127 * value * sample[2] + jitterY;
          pixels[offset + 2] = job.gain * Math.abs(value);
        }
      }
    }
  }
}
