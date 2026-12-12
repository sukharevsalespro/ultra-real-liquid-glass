import { fieldGeometry } from '../core/math/field';
import type { GlassLens, GlassLensParams, GlassLensTarget, GlassSourceElement } from '../core/webgl-seam';
import type { Box, RimOptics } from './gl';
import { createProgram, rimKey, sameBox, uploadTables } from './gl';
import { LENS_FRAGMENT } from './glsl';
import { Frost } from './frost';
import { Stage } from './stage';

/** Smallest change of the luminance (mean, darkest or brightest tenth) worth a report. */
export const LUMINANCE_STEP = 0.02;
/** Shortest interval between two readings of the luminance while things move. */
export const LUMINANCE_MS = 250;
/** Side of the grid of backdrop pixels the luminance is the mean of. */
const PROBE = 16;
/**
 * The plate under text (core/surface.ts, plateVeil): the deviation of its blur, how far it
 * reaches past the box of the text at full strength, and over how much more it fades out, CSS px.
 * The margin covers the pixels within 1 CSS px of the glyphs that WCAG counts as their
 * background; the blur calms the backdrop under the letters, so that a lighter veil holds them.
 */
export const PLATE_BLUR = 4;
const PLATE_MARGIN = 3;
export const PLATE_FADE = 12;
/** Time constant of a plate that comes, goes or changes, s. */
const PLATE_EASE = 0.12;
/** Most backdrop pixels one reading of the backdrop under text takes. */
const MOST_SAMPLES = 65536;

const UNIFORMS = [
  'u_size',
  'u_source',
  'u_tables',
  'u_frosted',
  'u_frostRegion',
  'u_picture',
  'u_layout',
  'u_canvas',
  'u_box',
  'u_shape',
  'u_bezel',
  'u_quartic',
  'u_optics',
  'u_saturation',
  'u_plate',
  'u_plateLook',
] as const;

export const rimOf = ({ width, height, radius, bezel, profile, ior, thickness }: GlassLensParams): RimOptics => ({
  profile,
  ior,
  thickness,
  bezel: fieldGeometry(width, height, radius, bezel).bezel,
});

const LINEAR = /* @__PURE__ */ Array.from({ length: 256 }, (_, byte) => {
  const value = byte / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
});

/**
 * Relative luminance of the backdrop under a glass: its mean, and its darkest and brightest
 * tenth, or, where the glass has text, the darkest and the brightest pixel that shows under the
 * text (`low`, `high`) and the same of the backdrop blurred as the plate blurs it (`soft`).
 */
export interface BackdropReading {
  mean: number;
  low: number;
  high: number;
  soft?: { low: number; high: number };
}

/** Darkest and brightest relative luminance of a part of the backdrop. */
export interface Extremes {
  low: number;
  high: number;
}

/**
 * The box round the text of a glass element, viewport px, or undefined when it has none: its
 * lines of text, less the text of glass nested in it, which has a plate of its own.
 */
export function textBox(host: HTMLElement): Box | undefined {
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.nodeValue?.trim() || node.parentElement?.closest('[data-glass-renderer]') !== host) continue;
    range.selectNodeContents(node);
    for (const line of range.getClientRects()) {
      // A visually hidden label is a box of 1 px.
      if (line.width < 2 || line.height < 2) continue;
      left = Math.min(left, line.left);
      top = Math.min(top, line.top);
      right = Math.max(right, line.right);
      bottom = Math.max(bottom, line.bottom);
    }
  }
  return left < right ? { x: left, y: top, width: right - left, height: bottom - top } : undefined;
}

/**
 * Where the backdrop that shows under `text` comes from, on a glass at `glass` (viewport px)
 * whose rim is `bezel` wide and bends the backdrop by up to `shift`, all on screen: the box of
 * the text, stretched by `shift` across a rim it lies in, within the glass and `shift` around it.
 */
export function textRegion(text: Box, glass: Box, bezel: number, shift: number): Box {
  const acrossX =
    text.x < glass.x + bezel || text.x + text.width > glass.x + glass.width - bezel ? shift : 0;
  const acrossY =
    text.y < glass.y + bezel || text.y + text.height > glass.y + glass.height - bezel ? shift : 0;
  const left = Math.max(text.x - acrossX, glass.x - shift);
  const top = Math.max(text.y - acrossY, glass.y - shift);
  const right = Math.min(text.x + text.width + acrossX, glass.x + glass.width + shift);
  const bottom = Math.min(text.y + text.height + acrossY, glass.y + glass.height + shift);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Furthest a rim bends the backdrop, CSS px: thickness · tan(90° − θt) at its steepest. */
export const furthestShift = ({ thickness, ior }: GlassLensParams): number =>
  thickness * Math.sqrt(Math.max(ior * ior - 1, 0));

/**
 * Darkest and brightest relative luminance of the picture under `region` (viewport px), read on
 * the CPU at `density` samples per viewport px, at most MOST_SAMPLES of them. At the density of
 * the screen a sample is what one device pixel of the lens shows; at one sample per a few px it
 * is about what the backdrop blurred by that much shows.
 */
export function readExtremes(
  surface: HTMLCanvasElement,
  source: GlassSourceElement,
  picture: Box,
  natural: [number, number],
  region: Box,
  density: number,
): Extremes | undefined {
  const scaleX = natural[0] / picture.width;
  const scaleY = natural[1] / picture.height;
  const left = Math.max(0, (region.x - picture.x) * scaleX);
  const top = Math.max(0, (region.y - picture.y) * scaleY);
  const right = Math.min(natural[0], (region.x + region.width - picture.x) * scaleX);
  const bottom = Math.min(natural[1], (region.y + region.height - picture.y) * scaleY);
  if (!(right - left >= 1 && bottom - top >= 1)) return undefined;
  const width = (right - left) / scaleX;
  const height = (bottom - top) / scaleY;
  const step = Math.min(density, Math.sqrt(MOST_SAMPLES / (width * height)));
  const columns = Math.max(1, Math.round(width * step));
  const rows = Math.max(1, Math.round(height * step));
  if (surface.width < columns || surface.height < rows) {
    surface.width = Math.max(surface.width, columns);
    surface.height = Math.max(surface.height, rows);
  }
  const context = surface.getContext('2d', { willReadFrequently: true });
  if (!context) return undefined;
  context.imageSmoothingQuality = 'high';
  context.clearRect(0, 0, columns, rows);
  context.drawImage(source, left, top, right - left, bottom - top, 0, 0, columns, rows);
  const { data } = context.getImageData(0, 0, columns, rows);
  let low = 1;
  let high = 0;
  for (let at = 0; at < data.length; at += 4) {
    const value = 0.2126 * LINEAR[data[at]] + 0.7152 * LINEAR[data[at + 1]] + 0.0722 * LINEAR[data[at + 2]];
    if (value < low) low = value;
    if (value > high) high = value;
  }
  return { low, high };
}

/**
 * What shows under the text of a glass at `glass` on screen (viewport px; `scale` screen px per
 * CSS px of the glass): the extremes of the backdrop pixel by pixel and as the plate blurs it,
 * and where the plate goes, as fractions of the glass's box (left, top, right, bottom). Undefined
 * where the glass has no text.
 */
export function readText(
  host: HTMLElement,
  glass: Box,
  scale: number,
  params: GlassLensParams,
  bezel: number,
  surface: HTMLCanvasElement,
  source: GlassSourceElement,
  picture: Box,
  natural: [number, number],
): { fine: Extremes; soft: Extremes; plate: [number, number, number, number] } | undefined {
  const text = textBox(host);
  if (!text || !(glass.width > 0 && glass.height > 0)) return undefined;
  const region = textRegion(text, glass, bezel * scale, furthestShift(params) * scale);
  // Frost already blurs what shows under the text: read it no finer than that.
  const blur = params.frost * scale;
  const fine = readExtremes(surface, source, picture, natural, region, Math.min(params.dpr, 3, blur > 0 ? 1 / blur : 3));
  const soft = readExtremes(surface, source, picture, natural, region, 1 / Math.max(PLATE_BLUR * scale, blur));
  if (!fine || !soft) return undefined;
  const margin = PLATE_MARGIN * scale;
  return {
    fine,
    soft,
    plate: [
      (text.x - margin - glass.x) / glass.width,
      (text.y - margin - glass.y) / glass.height,
      (text.x + text.width + margin - glass.x) / glass.width,
      (text.y + text.height + margin - glass.y) / glass.height,
    ],
  };
}

/**
 * The plate under the text of one glass, as drawn: its veil eases towards what the core asked for
 * (`veil`, `light`) and its blur comes and goes with it, so that a plate never jumps in as the
 * glass moves across the backdrop.
 */
export class Plate {
  veil = 0;
  light = false;
  /** Eased: how much of the blur and of the veil is drawn. */
  amount = 0;
  shown = 0;
  /** Where the plate goes, as fractions of the glass's box: left, top, right, bottom. */
  box: [number, number, number, number] = [0, 0, 0, 0];

  /** Steps the easing by `delta` s; true while it moves. */
  step(delta: number): boolean {
    const target = this.veil > 0 ? 1 : 0;
    if (this.amount === target && this.shown === this.veil) return false;
    const blend = 1 - Math.exp(-delta / PLATE_EASE);
    this.amount += (target - this.amount) * blend;
    this.shown += (this.veil - this.shown) * blend;
    if (Math.abs(target - this.amount) < 0.004 && Math.abs(this.veil - this.shown) < 0.002) {
      this.amount = target;
      this.shown = this.veil;
    }
    return true;
  }
}

/**
 * Relative luminance of the part of the picture under `region` (viewport px), read on the CPU
 * from a 16 × 16 copy. Read back from the GPU instead, each reading waited for every draw queued
 * before it: 2.3 ms a reading in the CI container, 20 ms a frame with ten glasses moving.
 *
 * Besides the mean it gives the 10th and the 90th percentile of the 256 samples. Text has to
 * hold against the parts of the backdrop that are worst for it, not against their average: the
 * mean of a dark slate with a bright slice through it asks for white text, which then sits on
 * the slice at 1.3:1 (review).
 */
export function readBackdrop(
  context: CanvasRenderingContext2D,
  source: GlassSourceElement,
  picture: Box,
  natural: [number, number],
  region: Box,
): BackdropReading | undefined {
  const scaleX = natural[0] / picture.width;
  const scaleY = natural[1] / picture.height;
  const left = Math.max(0, (region.x - picture.x) * scaleX);
  const top = Math.max(0, (region.y - picture.y) * scaleY);
  const right = Math.min(natural[0], (region.x + region.width - picture.x) * scaleX);
  const bottom = Math.min(natural[1], (region.y + region.height - picture.y) * scaleY);
  if (!(right - left >= 1 && bottom - top >= 1)) return undefined;
  context.clearRect(0, 0, PROBE, PROBE);
  context.drawImage(source, left, top, right - left, bottom - top, 0, 0, PROBE, PROBE);
  const { data } = context.getImageData(0, 0, PROBE, PROBE);
  const samples = new Float32Array(PROBE * PROBE);
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const at = 4 * i;
    samples[i] = 0.2126 * LINEAR[data[at]] + 0.7152 * LINEAR[data[at + 1]] + 0.0722 * LINEAR[data[at + 2]];
    sum += samples[i];
  }
  samples.sort();
  return {
    mean: sum / samples.length,
    low: samples[Math.floor(0.1 * samples.length)],
    high: samples[Math.ceil(0.9 * samples.length) - 1],
  };
}

/** Whether a new reading differs enough from the last one reported to be reported. */
export const worthReporting = (last: BackdropReading | undefined, reading: BackdropReading): boolean =>
  !last ||
  !last.soft !== !reading.soft ||
  (['mean', 'low', 'high'] as const).some((key) => Math.abs(reading[key] - last[key]) >= LUMINANCE_STEP) ||
  (reading.soft !== undefined &&
    last.soft !== undefined &&
    (Math.abs(reading.soft.low - last.soft.low) >= LUMINANCE_STEP ||
      Math.abs(reading.soft.high - last.soft.high) >= LUMINANCE_STEP));

/**
 * One reading under a glass for the core: the whole glass, and its text where it has any; the
 * plate box, if any, goes to `plate`.
 */
export function readUnder(
  probe: CanvasRenderingContext2D,
  surface: HTMLCanvasElement,
  host: HTMLElement,
  glass: Box,
  scale: number,
  params: GlassLensParams,
  bezel: number,
  source: GlassSourceElement,
  picture: Box,
  natural: [number, number],
  plate: Plate,
): BackdropReading | undefined {
  const reading = readBackdrop(probe, source, picture, natural, glass);
  if (!reading) return undefined;
  const text = readText(host, glass, scale, params, bezel, surface, source, picture, natural);
  if (!text) return reading;
  plate.box = text.plate;
  return { mean: reading.mean, low: text.fine.low, high: text.fine.high, soft: text.soft };
}

/** A 2D context of PROBE × PROBE px for {@link readBackdrop}, or null where the browser gives none. */
export function probeContext(): CanvasRenderingContext2D | null {
  const surface = document.createElement('canvas');
  surface.width = PROBE;
  surface.height = PROBE;
  return surface.getContext('2d', { willReadFrequently: true });
}

/**
 * Draws the backdrop of one glass, bent by its rim, into the canvas the core rendered for it. The
 * geometry is the core's own: the field of core/math/field.ts ported to the shader, the slope of
 * the profile sampled as the core samples it, Snell's law, and the shift along the field's
 * normal. Unlike the 8-bit SVG map, the shift is exact and the backdrop is filtered, so there is
 * no quantisation budget and nothing to dither.
 *
 * Under the text of the glass it draws the plate the core asks for (`plate`): the backdrop
 * blurred by PLATE_BLUR and veiled, at full strength over the lines of text and fading out around
 * them. What it reads for the core is what shows there: the darkest and the brightest pixel under
 * the text, sharp and blurred (readUnder).
 *
 * The context belongs to this lens alone, so its program, textures and constant uniforms are set
 * once; a frame of movement sets the rectangles and draws.
 */
export function mountGlassLens(target: GlassLensTarget, initial: GlassLensParams): GlassLens | null {
  const { canvas, source } = target;
  const stage = Stage.create(canvas, source, target.lost);
  if (!stage) return null;
  const gl = stage.gl;
  const lens = createProgram(gl, LENS_FRAGMENT, UNIFORMS);
  const tables = gl.createTexture();
  const frost = new Frost(gl);
  const free = () => {
    if (gl.isContextLost()) return;
    if (lens) gl.deleteProgram(lens.program);
    gl.deleteTexture(tables);
    frost.dispose();
  };
  if (!lens || !tables || !frost.ready) {
    free();
    stage.release();
    return null;
  }
  const u = lens.uniforms;
  gl.useProgram(lens.program);
  gl.uniform1i(u.u_source, 0);
  gl.uniform1i(u.u_tables, 1);
  gl.uniform1i(u.u_frosted, 2);
  gl.uniform4f(u.u_frostRegion, 0, 0, 1, 1);

  let params = initial;
  let rim = '';
  const apply = () => {
    const geometry = fieldGeometry(params.width, params.height, params.radius, params.bezel);
    if (rimKey(rimOf(params)) !== rim) {
      rim = rimKey(rimOf(params));
      uploadTables(gl, tables, [rimOf(params)], 1);
    }
    stage.grid.size(params.width, params.height, params.dpr);
    gl.uniform2f(u.u_layout, params.width, params.height);
    gl.uniform4f(u.u_shape, geometry.halfW, geometry.halfH, geometry.radius, geometry.fieldRadius);
    gl.uniform1f(u.u_bezel, geometry.bezel);
    gl.uniform1i(u.u_quartic, params.shape === 'squircle' ? 1 : 0);
    gl.uniform4f(u.u_optics, params.ior, params.thickness, params.quality === 'low' ? 0 : 0.1 * params.dispersion, params.frost);
    gl.uniform1f(u.u_saturation, params.saturation);
  };
  apply();

  // The box of the glass on screen, and where the bitmap of the canvas is shown (GridCanvas).
  let rect: Box | undefined;
  let bitmap: Box | undefined;
  let drawnRect: Box | undefined;
  let drawnBitmap: Box | undefined;
  let drawnPicture: Box | undefined;
  let texels: [number, number] = [0, 0];
  let luminanceDue = false;
  let measuredAt = -Infinity;
  let reported: BackdropReading | undefined;
  let probe: CanvasRenderingContext2D | null | undefined;
  const surface = document.createElement('canvas');
  let pending: ReturnType<typeof setTimeout> | 0 = 0;
  const plate = new Plate();
  let easedAt = -Infinity;

  const readLuminance = () => {
    pending = 0;
    if (!rect || !drawnPicture || stage.isReleased) return;
    if (probe === undefined) probe = probeContext();
    if (!probe) return;
    const scale = rect.width / params.width;
    const bezel = fieldGeometry(params.width, params.height, params.radius, params.bezel).bezel;
    const reading = readUnder(probe, surface, target.host, rect, scale, params, bezel, source, drawnPicture, texels, plate);
    if (!reading) return;
    if (worthReporting(reported, reading)) {
      reported = reading;
      target.reportLuminance(reading.mean, { low: reading.low, high: reading.high, soft: reading.soft });
    }
  };

  const started = stage.start(
    {
      measure() {
        const now = performance.now();
        const eased = plate.step(Math.min(0.1, (now - easedAt) / 1000));
        easedAt = now;
        const next = stage.grid.place();
        if (sameBox(rect, next.box) && sameBox(bitmap, next.bitmap)) return eased;
        rect = next.box;
        bitmap = next.bitmap;
        return true;
      },
      draw(picture) {
        if (!rect || !bitmap || rect.width <= 0 || rect.height <= 0) return;
        const size: [number, number] = [stage.backdrop.width, stage.backdrop.height];
        const pictureMoved = !sameBox(drawnPicture, picture) || size[0] !== texels[0] || size[1] !== texels[1];
        // Frost blurs the whole glass; without it the plate under the text has a blur of its own.
        const blur = params.frost > 0 ? params.frost : plate.amount > 0 ? PLATE_BLUR : 0;
        if (blur > 0) {
          // Blurred over the canvas and as far around it as the rim and the kernel reach.
          const scale = rect.width / params.width;
          const reach = (params.thickness + 3 * blur) * scale;
          const area = { x: rect.x - reach, y: rect.y - reach, width: rect.width + 2 * reach, height: rect.height + 2 * reach };
          const region = frost.render(stage.backdrop.texture, stage.backdrop.texels, picture, area, blur * scale);
          gl.useProgram(lens.program);
          gl.uniform4f(u.u_frostRegion, region.x, region.y, region.width, region.height);
        }
        const [left, top, right, bottom] = plate.box;
        gl.uniform4f(u.u_plate, left * params.width, top * params.height, right * params.width, bottom * params.height);
        gl.uniform4f(u.u_plateLook, plate.shown * plate.amount, plate.light ? 0 : 1, plate.amount, PLATE_FADE);
        if (pictureMoved) {
          drawnPicture = picture;
          texels = size;
          gl.uniform4f(u.u_picture, picture.x, picture.y, picture.width, picture.height);
        }
        if (!sameBox(drawnRect, rect)) {
          drawnRect = rect;
          gl.uniform4f(u.u_box, rect.x, rect.y, rect.width, rect.height);
        }
        if (!sameBox(drawnBitmap, bitmap)) {
          drawnBitmap = bitmap;
          gl.uniform4f(u.u_canvas, bitmap.x, bitmap.y, bitmap.width, bitmap.height);
        }
        // The bitmap may have been resized since the last draw (GridCanvas.fit).
        gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
        gl.uniform2f(u.u_size, gl.drawingBufferWidth, gl.drawingBufferHeight);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        luminanceDue = true;
      },
      settle(drew) {
        // While the glass moves, at most every LUMINANCE_MS; then once more when it has stopped.
        // The reading runs after the frame: the report makes the core restyle the glass, and
        // between the lenses of one frame that would make each of them lay out the page anew.
        const now = performance.now();
        if (!luminanceDue || pending || (drew && now - measuredAt < LUMINANCE_MS)) return;
        luminanceDue = false;
        measuredAt = now;
        pending = setTimeout(readLuminance, 0);
      },
    },
    [target.host, canvas],
  );
  if (!started) {
    free();
    return null;
  }

  return {
    update(next) {
      if (stage.isReleased) return;
      params = next;
      apply();
      stage.invalidate();
    },
    plate(veil, light) {
      if (stage.isReleased || (veil === plate.veil && light === plate.light)) return;
      plate.veil = veil;
      plate.light = light;
      easedAt = performance.now();
      stage.redraw();
    },
    dispose() {
      clearTimeout(pending);
      free();
      stage.release();
    },
  };
}
