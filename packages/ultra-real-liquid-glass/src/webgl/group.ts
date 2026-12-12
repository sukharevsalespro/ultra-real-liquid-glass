import { warnOnce } from '../core/maps/plan';
import { fieldGeometry } from '../core/math/field';
import { lightVector } from '../core/pointer-light';
import type { GlassGroupLens, GlassGroupMember, GlassGroupTarget } from '../core/webgl-seam';
import type { Box } from './gl';
import { clearCanvas, createProgram, rimKey, sameBox, uploadTables } from './gl';
import { GROUP_FRAGMENT, MAX_MEMBERS } from './glsl';
import type { BackdropReading } from './lens';
import { LUMINANCE_MS, PLATE_BLUR, PLATE_FADE, Plate, probeContext, readUnder, rimOf, worthReporting } from './lens';
import { Frost } from './frost';
import { Stage } from './stage';

const GROUP_UNIFORMS = [
  'u_size',
  'u_source',
  'u_tables',
  'u_frosted',
  'u_frostRegion',
  'u_frost',
  'u_picture',
  'u_layout',
  'u_canvas',
  'u_box',
  'u_count',
  'u_rects',
  'u_shapes',
  'u_optics',
  'u_saturations',
  'u_reach',
  'u_light',
  'u_specular',
  'u_dpr',
  'u_shadow',
  'u_plates',
  'u_plateLooks',
] as const;

type Options = Pick<GlassGroupTarget, 'smoothness' | 'lightAngle' | 'specular' | 'shadow'>;

/** Steps in CSS px by which the canvas reaches past the group's box, and how much it may overreach before it shrinks. */
const REACH_STEP = 16;
const REACH_SLACK = 32;

/**
 * How far past the box round the drops the group draws anything, CSS px, top, right, bottom and
 * left: the merged outline bulges at most smoothness / 2 past the drops, and the shadow spreads
 * 2.5 deviations past its shape (beyond that it darkens by less than a level).
 */
function drawnReach({ smoothness, shadow }: Options): [number, number, number, number] {
  const bulge = smoothness / 2 + 2;
  const side = shadow ? 1.25 * shadow.blur - shadow.spread : 0;
  const offset = shadow?.offset ?? 0;
  return [Math.max(bulge, side - offset), Math.max(bulge, side), Math.max(bulge, side + offset), Math.max(bulge, side)];
}

function sameArray(a: Float32Array, b: Float32Array): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

const sameMembers = (a: readonly GlassGroupMember[], b: readonly GlassGroupMember[]): boolean =>
  a.length === b.length && a.every((member, i) => member.host === b[i].host && member.params === b[i].params);

/**
 * One canvas over a `<GlassGroup>`: the drops as one surface whose outline is the cubic smooth
 * maximum of their fields (see GROUP_FRAGMENT), refracted like a single lens and lit along the
 * merged outline, with the shadow of the drops and the plates under their text. The rectangles
 * of the members are read on every frame something moves, since springs move them by transform.
 *
 * The canvas covers the group's box and, where the drops come near its edge, reaches past it as
 * far as the outline and the shadow are drawn (drawnReach), in steps of REACH_STEP: a canvas cut
 * at the box cut the shadow and the bridges there, and a group laid out as a row of buttons had
 * no shadow at all, only a grey box with straight edges (review).
 *
 * `update` with the same members (the same hosts and params objects) and a new `lightAngle`
 * only turns the highlight: no upload of the backdrop, no new observers, so a light that follows
 * the pointer can be fed to it on every frame.
 */
export function mountGlassGroup(target: GlassGroupTarget, initial: readonly GlassGroupMember[]): GlassGroupLens | null {
  const { container, canvas, source } = target;
  const stage = Stage.create(canvas, source, target.lost);
  if (!stage) return null;
  const gl = stage.gl;
  const program = createProgram(gl, GROUP_FRAGMENT, GROUP_UNIFORMS);
  const tables = gl.createTexture();
  const frost = new Frost(gl);
  const free = () => {
    if (gl.isContextLost()) return;
    if (program) gl.deleteProgram(program.program);
    gl.deleteTexture(tables);
    frost.dispose();
  };
  if (!program || !tables || !frost.ready) {
    free();
    stage.release();
    return null;
  }

  const u = program.uniforms;
  gl.useProgram(program.program);
  gl.uniform1i(u.u_source, 0);
  gl.uniform1i(u.u_tables, 1);
  gl.uniform1i(u.u_frosted, 2);
  gl.uniform4f(u.u_frostRegion, 0, 0, 1, 1);

  let members: readonly GlassGroupMember[] = [];
  let options: Options = target;
  const applyOptions = () => {
    const [lightX, lightY] = lightVector(options.lightAngle);
    // Drops closer than `smoothness` flow together: the smooth maximum joins them below k/3.
    gl.uniform1f(u.u_reach, Math.max(3 * options.smoothness, 1e-3));
    gl.uniform2f(u.u_light, lightX, lightY);
    gl.uniform1f(u.u_specular, options.specular);
    const shadow = options.shadow;
    gl.uniform4f(u.u_shadow, shadow?.offset ?? 0, (shadow?.blur ?? 0) / 2, shadow?.spread ?? 0, shadow?.opacity ?? 0);
  };
  applyOptions();
  const rects = new Float32Array(4 * MAX_MEMBERS);
  const shapes = new Float32Array(4 * MAX_MEMBERS);
  const optics = new Float32Array(4 * MAX_MEMBERS);
  const saturations = new Float32Array(MAX_MEMBERS);
  const plateBoxes = new Float32Array(4 * MAX_MEMBERS);
  const plateLooks = new Float32Array(4 * MAX_MEMBERS);
  const next = {
    rects: new Float32Array(rects.length),
    shapes: new Float32Array(shapes.length),
    optics: new Float32Array(optics.length),
    plateBoxes: new Float32Array(plateBoxes.length),
    plateLooks: new Float32Array(plateLooks.length),
  };
  const plates = new Map<HTMLElement, Plate>();
  const plateOf = (host: HTMLElement) => {
    let plate = plates.get(host);
    if (!plate) plates.set(host, (plate = new Plate()));
    return plate;
  };
  let easedAt = -Infinity;
  // How far the canvas reaches past the group's box, CSS px: top, right, bottom, left.
  let reach = [0, 0, 0, 0];
  // The box of the group's canvas on screen, and where its bitmap is shown (GridCanvas).
  let rect: Box | undefined;
  // The box round the drops on screen, viewport CSS px: only it is shaded.
  let bounds: Box | undefined;
  let bitmap: Box | undefined;
  let offsets = [0, 0];
  let layout = [0, 0];
  let dpr = 0;

  // The backdrop under each drop, read and reported as the single lens does (lens.ts), so that
  // each drop gets its text colour and halo from what lies under it.
  let drawnPicture: Box | undefined;
  let luminanceDue = false;
  let measuredAt = -Infinity;
  let pending: ReturnType<typeof setTimeout> | 0 = 0;
  let probe: CanvasRenderingContext2D | null | undefined;
  const surface = document.createElement('canvas');
  const reported = new WeakMap<HTMLElement, BackdropReading>();
  const readLuminance = () => {
    pending = 0;
    const report = target.reportLuminance;
    if (!report || !drawnPicture || stage.isReleased) return;
    if (probe === undefined) probe = probeContext();
    if (!probe) return;
    const texels: [number, number] = [stage.backdrop.width, stage.backdrop.height];
    for (const { host, params } of members) {
      const r = host.getBoundingClientRect();
      const glass = { x: r.x, y: r.y, width: r.width, height: r.height };
      const bezel = fieldGeometry(params.width, params.height, params.radius, params.bezel).bezel;
      const scale = r.width / params.width || 1;
      const reading = readUnder(probe, surface, host, glass, scale, params, bezel, source, drawnPicture, texels, plateOf(host));
      if (!reading || !worthReporting(reported.get(host), reading)) continue;
      reported.set(host, reading);
      report(host, reading.mean, { low: reading.low, high: reading.high, soft: reading.soft });
    }
  };

  const setMembers = (list: readonly GlassGroupMember[]) => {
    if (list.length > MAX_MEMBERS) {
      warnOnce(`ultra-real-liquid-glass: a GlassGroup draws at most ${MAX_MEMBERS} drops; the rest are left out.`);
    }
    const rims = (all: readonly GlassGroupMember[]) => all.map(({ params }) => rimKey(rimOf(params))).join('|');
    const kept = list.slice(0, MAX_MEMBERS);
    if (rims(kept) !== rims(members)) {
      uploadTables(gl, tables, kept.map(({ params }) => rimOf(params)), MAX_MEMBERS);
    }
    members = kept;
    for (const host of plates.keys()) if (!members.some((member) => member.host === host)) plates.delete(host);
    stage.watch([container, canvas, ...members.map(({ host }) => host)]);
  };

  /**
   * Reaches the canvas past the group's box as far as the drops at `around` (viewport px) need
   * (drawnReach), a step at a time, and no further than the viewport shows: a drop placed far
   * off screen would otherwise stretch the canvas over all the page between. True when its box
   * changed.
   */
  const fitReach = (around: { left: number; top: number; right: number; bottom: number }): boolean => {
    const box = container.getBoundingClientRect();
    const scale = box.width / (container.offsetWidth || box.width || 1) || 1;
    const drawn = drawnReach(options).map((value) => value * scale);
    const need = [
      box.top - Math.max(around.top - drawn[0], 0),
      Math.min(around.right + drawn[1], innerWidth) - box.right,
      Math.min(around.bottom + drawn[2], innerHeight) - box.bottom,
      box.left - Math.max(around.left - drawn[3], 0),
    ].map((past) => Math.ceil(Math.max(0, past / scale) / REACH_STEP) * REACH_STEP);
    const style = canvas.style;
    if (
      style.left === `${-reach[3]}px` &&
      need.every((value, side) => value <= reach[side] && value >= reach[side] - REACH_SLACK)
    ) {
      return false;
    }
    reach = need;
    const [top, right, bottom, left] = reach;
    Object.assign(canvas.style, {
      top: `${-top}px`,
      right: 'auto',
      bottom: 'auto',
      left: `${-left}px`,
      width: `calc(100% + ${left + right}px)`,
      height: `calc(100% + ${top + bottom}px)`,
    });
    return true;
  };
  setMembers(initial);

  const started = stage.start(
    {
      measure() {
        const now = performance.now();
        let changed = false;
        for (const plate of plates.values()) changed = plate.step(Math.min(0.1, (now - easedAt) / 1000)) || changed;
        easedAt = now;
        // The drops first: the canvas may have to reach further before it is measured.
        const found = members.map(({ host }) => host.getBoundingClientRect());
        const shown = found.filter((r) => r.width > 0 && r.height > 0);
        if (shown.length > 0) {
          changed =
            fitReach({
              left: Math.min(...shown.map((r) => r.left)),
              top: Math.min(...shown.map((r) => r.top)),
              right: Math.max(...shown.map((r) => r.right)),
              bottom: Math.max(...shown.map((r) => r.bottom)),
            }) || changed;
        }
        const ratio = window.devicePixelRatio || 1;
        if (canvas.offsetWidth !== offsets[0] || canvas.offsetHeight !== offsets[1] || ratio !== dpr) {
          dpr = ratio;
          offsets = [canvas.offsetWidth, canvas.offsetHeight];
          // offsetWidth is rounded to whole px; the bitmap is sized and placed on the exact width.
          const style = getComputedStyle(canvas);
          layout = [parseFloat(style.width) || offsets[0], parseFloat(style.height) || offsets[1]];
          stage.grid.size(layout[0], layout[1], dpr);
          gl.uniform2f(u.u_layout, layout[0], layout[1]);
          gl.uniform1f(u.u_dpr, stage.grid.density);
          changed = true;
        }
        const placed = stage.grid.place();
        const box = placed.box;
        if (!sameBox(rect, box) || !sameBox(bitmap, placed.bitmap)) {
          rect = box;
          bitmap = placed.bitmap;
          changed = true;
        }
        if (!(layout[0] > 0 && layout[1] > 0)) return changed;
        const scaleX = box.width / layout[0];
        const scaleY = box.height / layout[1];
        let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
        next.plateLooks.fill(0);
        members.forEach(({ host, params }, i) => {
          const r = found[i];
          left = Math.min(left, r.left);
          top = Math.min(top, r.top);
          right = Math.max(right, r.right);
          bottom = Math.max(bottom, r.bottom);
          const width = r.width / scaleX;
          const height = r.height / scaleY;
          // A spring scales a drop by transform: its rim, corners and depth scale with it.
          const grown = Math.sqrt((width / params.width) * (height / params.height)) || 1;
          const field = fieldGeometry(width, height, params.radius * grown, params.bezel * grown);
          next.rects.set([(r.x - box.x) / scaleX + field.halfW, (r.y - box.y) / scaleY + field.halfH, field.halfW, field.halfH], 4 * i);
          next.shapes.set([field.radius, field.fieldRadius, field.bezel, params.shape === 'squircle' ? 1 : 0], 4 * i);
          next.optics.set(
            [params.ior, params.thickness * grown, params.quality === 'low' ? 0 : 0.1 * params.dispersion, params.frost * grown],
            4 * i,
          );
          saturations[i] = params.saturation;
          const plate = plates.get(host);
          if (plate && plate.amount > 0) {
            const [x0, y0, x1, y1] = plate.box;
            next.plateBoxes.set(
              [
                (r.x + x0 * r.width - box.x) / scaleX,
                (r.y + y0 * r.height - box.y) / scaleY,
                (r.x + x1 * r.width - box.x) / scaleX,
                (r.y + y1 * r.height - box.y) / scaleY,
              ],
              4 * i,
            );
            next.plateLooks.set([plate.shown * plate.amount, plate.light ? 0 : 1, plate.amount, PLATE_FADE], 4 * i);
          }
        });
        const around = members.length > 0 ? { x: left, y: top, width: right - left, height: bottom - top } : undefined;
        if (around ? !sameBox(bounds, around) : bounds !== undefined) {
          bounds = around;
          changed = true;
        }
        for (const [fresh, was] of [
          [next.rects, rects],
          [next.shapes, shapes],
          [next.optics, optics],
          [next.plateBoxes, plateBoxes],
          [next.plateLooks, plateLooks],
        ] as const) {
          if (!sameArray(fresh, was)) {
            was.set(fresh);
            changed = true;
          }
        }
        return changed;
      },
      draw(picture) {
        if (!rect || !bitmap || members.length === 0 || !(layout[0] > 0 && layout[1] > 0)) {
          clearCanvas(gl);
          return;
        }
        // One blur for the group, as strong as its most frosted drop, or that of the plates under
        // the text of the drops; the others mix it in.
        let blur = 0;
        let depth = 0;
        for (let i = 0; i < members.length; i++) {
          depth = Math.max(depth, optics[4 * i + 1]);
          blur = Math.max(blur, optics[4 * i + 3], plateLooks[4 * i + 2] > 0 ? PLATE_BLUR : 0);
        }
        if (blur > 0) {
          const scale = rect.width / layout[0];
          const reach = (depth + 3 * blur) * scale;
          const area = { x: rect.x - reach, y: rect.y - reach, width: rect.width + 2 * reach, height: rect.height + 2 * reach };
          const region = frost.render(stage.backdrop.texture, stage.backdrop.texels, picture, area, blur * scale);
          gl.useProgram(program.program);
          gl.uniform4f(u.u_frostRegion, region.x, region.y, region.width, region.height);
        }
        gl.uniform1f(u.u_frost, blur);
        gl.uniform4f(u.u_picture, picture.x, picture.y, picture.width, picture.height);
        gl.uniform4f(u.u_canvas, bitmap.x, bitmap.y, bitmap.width, bitmap.height);
        gl.uniform4f(u.u_box, rect.x, rect.y, rect.width, rect.height);
        gl.uniform1i(u.u_count, members.length);
        gl.uniform4fv(u.u_rects, rects);
        gl.uniform4fv(u.u_shapes, shapes);
        gl.uniform4fv(u.u_optics, optics);
        gl.uniform1fv(u.u_saturations, saturations);
        gl.uniform4fv(u.u_plates, plateBoxes);
        gl.uniform4fv(u.u_plateLooks, plateLooks);
        // The bitmap may have been resized since the last draw (GridCanvas.fit).
        const width = gl.drawingBufferWidth;
        const height = gl.drawingBufferHeight;
        gl.viewport(0, 0, width, height);
        gl.uniform2f(u.u_size, width, height);
        clearCanvas(gl);
        // Only the box round the drops is shaded, with a margin past which the merged outline
        // cannot reach (the smooth maximum bulges at most smoothness / 2 past the drops). The
        // canvas spans the whole group, often the whole screen, and a pass of this shader over
        // every pixel of it cost a phone its frame rate (owner, 08.12.2026).
        if (bounds) {
          const scale = rect.width / layout[0];
          const [above, after, below, before] = drawnReach(options).map((value) => value * scale);
          const x0 = Math.max(0, Math.floor(((bounds.x - before - bitmap.x) / bitmap.width) * width));
          const x1 = Math.min(width, Math.ceil(((bounds.x + bounds.width + after - bitmap.x) / bitmap.width) * width));
          const y0 = Math.max(0, Math.floor(((bounds.y - above - bitmap.y) / bitmap.height) * height));
          const y1 = Math.min(height, Math.ceil(((bounds.y + bounds.height + below - bitmap.y) / bitmap.height) * height));
          gl.enable(gl.SCISSOR_TEST);
          gl.scissor(x0, height - y1, Math.max(0, x1 - x0), Math.max(0, y1 - y0));
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.disable(gl.SCISSOR_TEST);
        drawnPicture = picture;
        luminanceDue = true;
      },
      settle(drew) {
        // As in lens.ts: while the drops move, at most every LUMINANCE_MS, then once at rest,
        // after the frame.
        const now = performance.now();
        if (!target.reportLuminance || !luminanceDue || pending || (drew && now - measuredAt < LUMINANCE_MS)) return;
        luminanceDue = false;
        measuredAt = now;
        pending = setTimeout(readLuminance, 0);
      },
    },
    [container, canvas, ...members.map(({ host }) => host)],
  );
  if (!started) {
    free();
    return null;
  }

  return {
    update(list, changes) {
      if (stage.isReleased) return;
      options = changes;
      applyOptions();
      if (sameMembers(list, members)) {
        stage.redraw();
        return;
      }
      setMembers(list);
      stage.invalidate();
    },
    plate(member, veil, light) {
      const plate = plateOf(member);
      if (stage.isReleased || (veil === plate.veil && light === plate.light)) return;
      plate.veil = veil;
      plate.light = light;
      easedAt = performance.now();
      stage.redraw();
    },
    dispose() {
      if (pending) clearTimeout(pending);
      pending = 0;
      free();
      stage.release();
    },
  };
}
