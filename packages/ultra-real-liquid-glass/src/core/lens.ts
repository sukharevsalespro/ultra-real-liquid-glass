import { acquireGlassFilter, filterKey, releaseGlassFilter } from './filter';
import { acquireGlassMap, lobeStops, planGlassMaps, releaseGlassMap } from './maps/index';
import type { GlassMap, GlassMapPlan, GlassOptics, LobeStop, MapSpec } from './maps/index';
import type { ResolvedGlassOptions } from './options';
import { clipsSquircle } from './renderer';
import type { GlassLensParams } from './webgl-seam';

type Optics = Pick<
  ResolvedGlassOptions,
  'radius' | 'shape' | 'bezel' | 'profile' | 'ior' | 'thickness' | 'dispersion' | 'quality'
>;

/**
 * The maps for a glass of a measured size. On top of {@link planGlassMaps} it applies two
 * limits that depend on the element:
 *
 * - the rim never bends the backdrop further than the middle of the short side. Past that, the
 *   edge would show what lies beyond the opposite edge, outside the box, where a backdrop
 *   filter has nothing to read;
 * - a profile that bends outwards (concave) gets a lens layer larger than the outline by what
 *   it reads there (docs/RESEARCH.md §4.2, item 16).
 */
export function planLens(
  options: Optics,
  width: number,
  height: number,
  dpr: number,
): GlassMapPlan {
  const optics: GlassOptics = {
    width,
    height,
    dpr,
    radius: options.radius,
    // Without `corner-shape` the element is clipped to circular corners, and so are the maps.
    shape: options.shape === 'squircle' && clipsSquircle() ? 'squircle' : 'round',
    bezel: options.bezel,
    profile: options.profile,
    ior: options.ior,
    thickness: options.thickness,
    dispersion: options.dispersion,
    quality: options.quality,
  };
  let plan = planGlassMaps(optics);
  const reach = Math.min(width, height) / 2;
  if (plan.maxDisplacement > reach) {
    optics.thickness = (plan.displacement.thickness * reach) / plan.maxDisplacement;
    plan = planGlassMaps(optics);
  }
  if (plan.outwardReach > 0) {
    plan = planGlassMaps({ ...optics, margin: Math.ceil(plan.outwardReach) + 1 });
  }
  return plan;
}

/**
 * The quality the SVG filter is built at: `auto` takes the light filter of `low` (a displacement
 * map of 1 map px per CSS px, lights at 2, one pass, no softened fold, no colour fringe); the full
 * one is `high` only. Chromium runs the backdrop filter of every glass in view again on every
 * frame anything on the page changes, and the full filter cost both real devices of the owner
 * their frame rate (08.12.2026): the shop's desktop gave under 40 frames a second at full quality
 * and 60 at `low`, the phone likewise (26 at full quality over the playground).
 *
 * A denser map for `auto` was measured and left out (CI, a redraw on every frame at DPR 3, 14
 * glasses): 58 frames a second at 1 map px per CSS px, 43 at 1.5, 23 at 2, 13 at 3, and 4 for the
 * whole of `high`. It makes the teeth of a line bent in a corner smaller (1–2 device px at 2
 * against 2–3 at 1) and does not remove them: one pass reads the nearest pixel, and a tenth of
 * neighbouring device pixels part by more than one beyond the slope of the lens at every
 * density. Only the blur of `high` brings that down (DECISIONS.md).
 *
 * The WebGL renderer, which is cheap, draws `auto` at full quality.
 */
export function filterQuality(quality: Optics['quality']): Optics['quality'] {
  return quality === 'auto' ? 'low' : quality;
}

/**
 * Whether the filter bends each colour channel in a pass of its own: where the optics part them
 * at all, and for `high` only. The fringe triples the passes of the filter over the whole box.
 */
export function disperses(plan: GlassMapPlan, quality: Optics['quality']): boolean {
  return plan.channelScales[0] !== plan.channelScales[2] && quality === 'high';
}

export function lensParams(
  plan: GlassMapPlan,
  options: Pick<ResolvedGlassOptions, 'dispersion' | 'frost' | 'saturation' | 'quality'>,
  dpr: number,
): GlassLensParams {
  const { width, height, radius, shape, bezel, profile, ior, thickness } = plan.displacement;
  return {
    width,
    height,
    radius,
    shape,
    bezel,
    profile,
    ior,
    thickness,
    dpr,
    dispersion: options.dispersion,
    frost: options.frost,
    saturation: options.saturation,
    quality: options.quality,
  };
}

/** Everything a glass of one size holds on to: its maps and, for the SVG renderer, its filter. */
export interface GlassAssets {
  plan: GlassMapPlan;
  /** Undefined when no filter was asked for. */
  filterId: string | undefined;
  light: GlassMap;
  band: GlassMap;
  /** Where the colour stops of the highlight go and which normal each stands for. */
  stops: LobeStop[];
  /** Gives the maps and the filter back to their caches. Safe to call more than once. */
  release(): void;
}

export interface FilterRequest {
  /** The tree the filter has to live in for `url(#id)` to find it. */
  root: Document | ShadowRoot;
  dispersed: boolean;
  /** Soften the squeezed parts of the rim; off for `quality: 'low'`. */
  soft: boolean;
  frost: number;
}

function decoded(url: string): Promise<unknown> {
  const image = new Image();
  image.src = url;
  return typeof image.decode === 'function' ? image.decode().catch(() => undefined) : Promise.resolve();
}

/**
 * Renders the maps of a plan and, given a filter request, builds the SVG filter around the
 * displacement map. The filter is created only after its maps have been decoded once, so the
 * element can keep its previous filter until the new one has something to show
 * (docs/RESEARCH.md §4.2, item 11).
 */
export async function loadGlassAssets(
  plan: GlassMapPlan,
  filter: FilterRequest | undefined,
): Promise<GlassAssets> {
  const specs: MapSpec[] = [plan.light, plan.band];
  if (filter) specs.push(plan.displacement);
  if (filter?.soft) specs.push(plan.aux);
  const maps = specs.map((spec) => acquireGlassMap(spec));
  let filterKeyHeld: string | undefined;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    for (const spec of specs) releaseGlassMap(spec);
    if (filterKeyHeld !== undefined && filter) releaseGlassFilter(filterKeyHeld, filter.root);
  };

  try {
    const [light, band, displacement, aux] = await Promise.all(maps);
    let filterId: string | undefined;
    if (filter && displacement) {
      await Promise.all([decoded(displacement.url), aux && decoded(aux.url)]);
      const spec = {
        plan,
        mapUrl: displacement.url,
        auxUrl: aux?.url,
        dispersed: filter.dispersed && aux !== undefined,
        frost: filter.frost,
      };
      filterId = acquireGlassFilter(spec, filter.root);
      filterKeyHeld = filterKey(spec);
    }
    return { plan, filterId, light, band, stops: lobeStops(plan.light), release };
  } catch (error) {
    release();
    throw error;
  }
}
