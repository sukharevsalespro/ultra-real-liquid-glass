import type { GlassMapPlan } from './maps/plan';

const SVG = 'http://www.w3.org/2000/svg';
/**
 * Blur of the bent image where the rim squeezes or magnifies it (see auxLuts): 1.5 device px,
 * and 1 CSS px at a pixel ratio of 1. A whole-rim blur of 0.5 px was tried before and rejected:
 * it softened the refracted contours everywhere and left the steps where they were. Not less
 * than 1 at DPR 1: Skia's software blur approximates a Gaussian by boxes of width ⌊σ·1.88 + 0.5⌋,
 * so there a deviation of 0.7 is a box of one pixel and blurs nothing (probe, Chromium 159). At
 * DPR 3, 1 CSS px greyed the magnified band at the fold more than WebGL's filtered read does.
 */
const SOFT = 1;
const SOFT_DEVICE = 1.5;
/**
 * Spread of the red and blue passes, as a fraction of the green scale. The true spread of glass
 * (1–2 %) moves a channel by a fraction of a pixel, which Chromium's nearest-pixel lookup turns
 * into a whole pixel on some rows and nothing on others: hairlines of pure colour along a side
 * (review, stripes at DPR 1). The passes are spread this much further and mixed in at
 * dispersion / spread, a finite difference over several pixels: the same fringe to first order,
 * and a rounding error scaled down with it.
 */
const FRINGE_SPREAD = 0.2;
/**
 * The finite difference shows less colour than WebGL's exact read at the same dispersion: at the
 * default 0.1, over text and stripes at DPR 3, a channel spread of at most 27 and 16 against 42
 * and 34, which no one saw (review). Twice the difference gives 38 and 30, a narrow fringe on
 * contrasting edges with no pixel at 48 or more; three times gave 285 such pixels on text.
 */
const FRINGE_GAIN = 2;

export interface GlassFilterSpec {
  plan: GlassMapPlan;
  /** blob: URL of the displacement map of `plan`. */
  mapUrl: string;
  /**
   * blob: URL of the weights map (`plan.aux`). Without it the squeezed parts of the rim are not
   * softened and the colour channels are not split.
   */
  auxUrl: string | undefined;
  /** Separate passes for the red and blue channels, where the weights let them part. */
  dispersed: boolean;
  /** Blur of the backdrop in CSS px, applied inside the filter, before the refraction. */
  frost: number;
}

interface Entry {
  id: string;
  element: SVGFilterElement;
  users: number;
}

interface Scope {
  holder: SVGSVGElement;
  entries: Map<string, Entry>;
}

/**
 * Filters per tree: `url(#id)` in the style of an element inside a shadow root is looked up in
 * that shadow root, not in the document, so each root that holds glass gets its own holder.
 */
const scopes = /* @__PURE__ */ new WeakMap<Document | ShadowRoot, Scope>();
let lastId = 0;

/** Elements with equal keys share one `<filter>`. */
export function filterKey({ plan, auxUrl, dispersed, frost }: Omit<GlassFilterSpec, 'mapUrl'>): string {
  return `${plan.key}|${auxUrl && dispersed ? 3 : auxUrl ? 2 : 1}|${frost}`;
}

/** A matrix that keeps the given multiples of the colour channels and the alpha. */
function channels(red: number, green: number, blue: number): string {
  return `${red} 0 0 0 0 0 ${green} 0 0 0 0 0 ${blue} 0 0 0 0 0 1 0`;
}

/** A matrix whose alpha is `gain` times one channel of the input and whose colour is black. */
function alphaFrom(channel: number, gain = 1): string {
  const row = [0, 0, 0, 0, 0];
  row[channel] = gain;
  return `0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${row.join(' ')}`;
}

/**
 * The refraction as an SVG filter for `backdrop-filter: url(#id)` (docs/RESEARCH.md §6.2).
 * Lengths are CSS px in the space of the layer that references the filter.
 *
 * The result is one feMerge of the backdrop and, laid over it, layers whose alpha comes from
 * the maps: the bent backdrop where the rim is (blue of the displacement map), the bent copies
 * blurred along x and along y where the image is squeezed or magnified (red and green of the
 * weights), and the image with its channels parted where the colours may spread (blue of the
 * weights). Two-input primitives are what costs: in Chromium's software path an arithmetic
 * feComposite took 6 ms per frame over ten 168 × 52 glasses, a Porter–Duff one 2.4 ms, a merge
 * 1.2 ms per input and a colour matrix nothing (probe in CI, DECISIONS.md). So the graph has no
 * arithmetic composite, where the previous one had seven.
 *
 * Every `in` and `in2` is named. A primitive without one takes the previous result or the
 * backdrop itself, and since Chromium 158 a displacement whose map chain touches the backdrop
 * is passed through unbent (docs/RESEARCH.md §3.1).
 *
 * Until an image has loaded feImage yields transparent black. Every weight is then zero and the
 * merge is the backdrop alone, so nothing needs a flood under the maps.
 */
function buildFilter(id: string, { plan, mapUrl, auxUrl, dispersed, frost }: GlassFilterSpec) {
  const { width, height, margin } = plan.displacement;
  const region = { x: 0, y: 0, width: width + 2 * margin, height: height + 2 * margin };
  // Frost needs the backdrop around the box too: cut to the box with its edge repeated, the
  // blur left the stripes of a backdrop showing along the outline (probe, frosted over stripes
  // at DPR 1: deviation 4.1 across the outer rows, 0.5 with the region grown by 3σ). Past the
  // box Chromium supplies backdrop, mirrored at DPR 1 and as it is at DPR 2–3
  // (docs/RESEARCH.md §3.6); either is fine to blur. The maps keep the box.
  const pad = Math.ceil(3 * frost);

  const filter = document.createElementNS(SVG, 'filter');
  const add = (name: string, attributes: Record<string, string | number>, parent: Element = filter) => {
    const node = document.createElementNS(SVG, name);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
    parent.append(node);
    return node;
  };
  for (const [key, value] of Object.entries({
    id,
    x: -pad,
    y: -pad,
    width: region.width + 2 * pad,
    height: region.height + 2 * pad,
    filterUnits: 'userSpaceOnUse',
    primitiveUnits: 'userSpaceOnUse',
    // The default, linearRGB, would decode the map bytes as colours: a neutral 128 then reads
    // as 0.216 and shifts the whole backdrop by -0.284 · scale (docs/RESEARCH.md §3.3).
    'color-interpolation-filters': 'sRGB',
  })) {
    filter.setAttribute(key, String(value));
  }
  const matrix = (input: string, values: string, result: string) =>
    add('feColorMatrix', { in: input, type: 'matrix', values, result });
  const composite = (input: string, input2: string, operator: string, result: string) =>
    add('feComposite', { in: input, in2: input2, operator, result });
  const blur = (input: string, deviation: string | number, result: string) =>
    add('feGaussianBlur', { in: input, stdDeviation: deviation, edgeMode: 'duplicate', result });
  const scale = plan.channelScales[1];
  const bend = (input: string, factor: number, result: string) =>
    add('feDisplacementMap', {
      in: input,
      in2: 'map',
      scale: scale * factor,
      xChannelSelector: 'R',
      yChannelSelector: 'G',
      result,
    });

  add('feImage', { href: mapUrl, ...region, preserveAspectRatio: 'none', result: 'map' });
  if (auxUrl) add('feImage', { href: auxUrl, ...region, preserveAspectRatio: 'none', result: 'weights' });

  // Frost blurs the backdrop here, before the bend. In front of url() as a CSS blur() Chromium
  // hands the filter the blurred image offset by the blur's spread, and the right and bottom rims
  // showed refracted stripes that were never blurred (review, frosted preset at DPR 1–3); after
  // url() the rim's magnified stripes survive the blur (probe: deviation of 35 across a row).
  let source = 'SourceGraphic';
  if (frost > 0) {
    add('feGaussianBlur', { in: source, stdDeviation: frost, result: 'frosted' });
    source = 'frosted';
  }

  // The blue channel of the map marks the rim. Outside it the result is the backdrop itself,
  // pixel for pixel: a byte cannot encode a zero shift exactly (128/255 - 0.5 is not 0), and
  // the flat middle of the glass must not move at all.
  const layers = [source, 'edge'];
  bend(source, 1, 'sharp');
  matrix('map', alphaFrom(2), 'rim');
  composite('sharp', 'rim', 'in', 'edge');

  if (auxUrl) {
    // The squeeze and the fold run across the rim, so the bent image is blurred along the normal
    // only: blurred in all directions, a line crossing the rim at a right angle fell apart into
    // dashes (review, grid at DPR 3). One copy is blurred along x, one along y, and the weights
    // mix them by the direction of the normal. The blur comes after the bend: in the fold a
    // device pixel or two of the backdrop is magnified over a dozen, and blurred before the bend
    // a dark line of the grid spread into a wide grey band there, striped where the 8-bit shift
    // steps between neighbouring rows (review, grid and stripes at DPR 3). Blurred after it, the
    // magnified line stays dark and the steps between rows smooth out, as WebGL's filtered read
    // gives them.
    const soft = Math.min(SOFT, SOFT_DEVICE / plan.displacement.density);
    blur('sharp', `${soft} 0`, 'bent-x');
    blur('sharp', `0 ${soft}`, 'bent-y');
    matrix('weights', alphaFrom(0), 'share-x');
    matrix('weights', alphaFrom(1), 'share-y');
    composite('bent-x', 'share-x', 'in', 'squeezed-x');
    composite('bent-y', 'share-y', 'in', 'squeezed-y');
    layers.push('squeezed-x', 'squeezed-y');

    if (dispersed) {
      const spread = Math.max(FRINGE_SPREAD, plan.channelScales[2] / scale - 1);
      const mix = Math.min(1, (FRINGE_GAIN * (plan.channelScales[2] / scale - 1)) / spread);
      bend(source, 1 - spread, 'red');
      bend(source, 1 + spread, 'blue');
      matrix('red', channels(1, 0, 0), 'red-only');
      matrix('sharp', channels(0, 1, 0), 'green-only');
      matrix('blue', channels(0, 0, 1), 'blue-only');
      composite('red-only', 'green-only', 'lighter', 'red-green');
      composite('red-green', 'blue-only', 'lighter', 'parted');
      matrix('weights', alphaFrom(2, mix), 'share-fringe');
      composite('parted', 'share-fringe', 'in', 'fringe');
      layers.push('fringe');
    }
  }

  const merge = add('feMerge', {});
  for (const layer of layers) add('feMergeNode', { in: layer }, merge);
  return filter;
}

/**
 * The id of the `<filter>` for a spec in the tree of `root`, created on first use and shared
 * afterwards. Pair every call with {@link releaseGlassFilter}.
 */
export function acquireGlassFilter(spec: GlassFilterSpec, root: Document | ShadowRoot = document): string {
  let scope = scopes.get(root);
  if (!scope) {
    const holder = document.createElementNS(SVG, 'svg');
    holder.setAttribute('width', '0');
    holder.setAttribute('height', '0');
    holder.setAttribute('aria-hidden', 'true');
    // Not display:none: Chromium then stops applying backdrop-filter: url() altogether
    // (docs/RESEARCH.md §3.6).
    holder.style.position = 'absolute';
    scope = { holder, entries: new Map() };
    scopes.set(root, scope);
  }
  if (!scope.holder.isConnected) ('body' in root ? root.body : root).append(scope.holder);

  const key = filterKey(spec);
  let entry = scope.entries.get(key);
  if (!entry) {
    // A counter rather than React's useId: the filter belongs to a key, not to a component.
    const id = `urlg-${++lastId}`;
    entry = { id, element: buildFilter(id, spec), users: 0 };
    scope.holder.append(entry.element);
    scope.entries.set(key, entry);
  }
  entry.users++;
  return entry.id;
}

export function releaseGlassFilter(key: string, root: Document | ShadowRoot = document): void {
  const entries = scopes.get(root)?.entries;
  const entry = entries?.get(key);
  if (!entries || !entry || --entry.users > 0) return;
  entry.element.remove();
  entries.delete(key);
}
