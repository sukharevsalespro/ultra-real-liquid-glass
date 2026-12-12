import { afterEach, describe, expect, it } from 'vitest';
import type { GlassFilterSpec } from './filter';
import { acquireGlassFilter, filterKey, releaseGlassFilter } from './filter';
import { planGlassMaps } from './maps/index';

const pill = planGlassMaps({ width: 200, height: 56, radius: 28, dpr: 2 });
const card = planGlassMaps({ width: 240, height: 160, radius: 28, dpr: 2 });
const concave = planGlassMaps({ width: 200, height: 56, radius: 28, dpr: 2, profile: 'concave', margin: 17 });

const held: GlassFilterSpec[] = [];

function acquire(spec: GlassFilterSpec): SVGFilterElement {
  held.push(spec);
  const id = acquireGlassFilter(spec);
  const filter = document.getElementById(id);
  if (!filter) throw new Error(`no filter #${id} in the document`);
  return filter as unknown as SVGFilterElement;
}

const spec = (plan = pill, dispersed = false, extra: Partial<GlassFilterSpec> = {}): GlassFilterSpec => ({
  plan,
  dispersed,
  mapUrl: `blob:test/${plan.key}`,
  auxUrl: dispersed ? `blob:test/aux/${plan.key}` : undefined,
  frost: 0,
  ...extra,
});
const soft = (plan = pill) => spec(plan, false, { auxUrl: `blob:test/aux/${plan.key}` });

const primitives = (filter: Element, name: string) => [...filter.children].filter((node) => node.tagName === name);

afterEach(() => {
  for (const each of held.splice(0)) releaseGlassFilter(filterKey(each));
});

describe('filter registry', () => {
  it('builds one filter per key and shares it between the elements that ask for it', () => {
    const first = acquire(spec());
    const second = acquire(spec());

    expect(second).toBe(first);
    expect(document.querySelectorAll('filter')).toHaveLength(1);
  });

  it('gives a different size, dispersion, pass count or frost their own filters', () => {
    const noDispersion = planGlassMaps({ width: 200, height: 56, radius: 28, dpr: 2, dispersion: 0 });
    const variants = [spec(pill), spec(card), spec(pill, true), spec(noDispersion), soft(), spec(pill, false, { frost: 6 })];
    const ids = variants.map((each) => acquire(each).id);

    expect(new Set(ids).size).toBe(variants.length);
    expect(new Set(variants.map(filterKey)).size).toBe(variants.length);
  });

  it('keeps the filters of a shadow root inside that root, where url(#id) looks them up', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = host.attachShadow({ mode: 'open' });
    const id = acquireGlassFilter(spec(), root);

    expect(root.getElementById(id)?.tagName).toBe('filter');
    expect(root.querySelector('svg')?.parentNode).toBe(root);
    expect(document.getElementById(id)).toBeNull();
    // The same key in the document is another filter in another holder.
    expect(acquire(spec()).id).not.toBe(id);

    releaseGlassFilter(filterKey(spec()), root);
    expect(root.getElementById(id)).toBeNull();
    host.remove();
  });

  it('removes a filter when its last user releases it, and not before', () => {
    const filter = acquire(spec());
    acquire(spec());

    releaseGlassFilter(filterKey(spec()));
    expect(filter.isConnected).toBe(true);
    releaseGlassFilter(filterKey(spec()));
    expect(filter.isConnected).toBe(false);
    held.length = 0;

    expect(acquire(spec()).id).not.toBe(filter.id);
  });

  it('keeps the filters in a zero-size svg that is not display:none', () => {
    const holder = acquire(spec()).parentElement;

    expect(holder?.tagName).toBe('svg');
    expect(holder?.getAttribute('width')).toBe('0');
    expect(holder?.getAttribute('height')).toBe('0');
    expect(holder?.getAttribute('aria-hidden')).toBe('true');
    expect(holder?.getAttribute('style')).toContain('position: absolute');
    expect(holder?.getAttribute('style')).not.toContain('display');
    expect(holder?.parentElement).toBe(document.body);
  });
});

describe('filter graph', () => {
  it('covers the box in CSS px and reads the map bytes as numbers, not colours', () => {
    const filter = acquire(spec());

    expect(filter.getAttribute('filterUnits')).toBe('userSpaceOnUse');
    expect(filter.getAttribute('primitiveUnits')).toBe('userSpaceOnUse');
    expect(filter.getAttribute('color-interpolation-filters')).toBe('sRGB');
    expect(['x', 'y', 'width', 'height'].map((name) => filter.getAttribute(name))).toEqual(['0', '0', '200', '56']);
  });

  it('grows with the margin of a lens that reads past the outline', () => {
    const filter = acquire(spec(concave));
    const [image] = primitives(filter, 'feImage');

    expect([filter.getAttribute('width'), filter.getAttribute('height')]).toEqual(['234', '90']);
    expect([image.getAttribute('width'), image.getAttribute('height')]).toEqual(['234', '90']);
  });

  it('merges the backdrop with layers whose alpha comes from the maps, and nothing else at the end', () => {
    const filter = acquire(spec(pill, true));
    const merge = filter.lastElementChild;

    expect(merge?.tagName).toBe('feMerge');
    expect([...(merge?.children ?? [])].map((node) => node.getAttribute('in'))).toEqual([
      'SourceGraphic',
      'edge',
      'squeezed-x',
      'squeezed-y',
      'fringe',
    ]);
    expect([...filter.children].filter((node) => node.tagName === 'feMerge')).toHaveLength(1);
  });

  it('uses no arithmetic composite, which cost Chromium two and a half Porter-Duff ones', () => {
    for (const variant of [spec(), soft(), spec(pill, true), spec(card, true, { frost: 4 })]) {
      const operators = primitives(acquire(variant), 'feComposite').map((node) => node.getAttribute('operator'));
      expect(operators.length).toBeGreaterThan(0);
      for (const operator of operators) expect(['in', 'lighter']).toContain(operator);
    }
    // One composite without weights; with all of them 20 primitives and the merge, where the
    // previous graph had 30 with seven arithmetic composites.
    expect(primitives(acquire(spec()), 'feComposite')).toHaveLength(1);
    expect(acquire(spec(pill, true)).children).toHaveLength(21);
  });

  it('takes the maps straight from feImage: before they load every weight is zero and the merge is the backdrop', () => {
    const filter = acquire(spec(pill, true));
    const [map, weights] = primitives(filter, 'feImage');
    const node = (name: string) => filter.querySelector(`[result="${name}"]`);

    expect(primitives(filter, 'feFlood')).toHaveLength(0);
    expect([map.getAttribute('href'), map.getAttribute('result')]).toEqual([spec(pill, true).mapUrl, 'map']);
    expect([weights.getAttribute('href'), weights.getAttribute('result')]).toEqual([spec(pill, true).auxUrl, 'weights']);
    expect(map.getAttribute('preserveAspectRatio')).toBe('none');
    // Each layer is cut by a weight taken as alpha from one channel of a map.
    const alphaRow = (name: string) => node(name)?.getAttribute('values')?.split(' ').slice(15).map(Number);
    expect([node('rim')?.getAttribute('in'), alphaRow('rim')]).toEqual(['map', [0, 0, 1, 0, 0]]);
    expect([node('share-x')?.getAttribute('in'), alphaRow('share-x')]).toEqual(['weights', [1, 0, 0, 0, 0]]);
    expect([node('share-y')?.getAttribute('in'), alphaRow('share-y')]).toEqual(['weights', [0, 1, 0, 0, 0]]);
    expect(node('share-fringe')?.getAttribute('in')).toBe('weights');
    for (const [layer, input, weight] of [
      ['edge', 'sharp', 'rim'],
      ['squeezed-x', 'bent-x', 'share-x'],
      ['squeezed-y', 'bent-y', 'share-y'],
      ['fringe', 'parted', 'share-fringe'],
    ]) {
      expect(['in', 'in2', 'operator'].map((name) => node(layer)?.getAttribute(name))).toEqual([input, weight, 'in']);
    }
  });

  it('bends the backdrop once, by the green scale, when the channels are not split', () => {
    const passes = primitives(acquire(spec()), 'feDisplacementMap');

    expect(passes).toHaveLength(1);
    expect(Number(passes[0].getAttribute('scale'))).toBe(pill.channelScales[1]);
    expect(passes[0].getAttribute('xChannelSelector')).toBe('R');
    expect(passes[0].getAttribute('yChannelSelector')).toBe('G');
  });

  it('softens the squeezed and magnified parts of the rim by blurring the bent image along x and along y only', () => {
    // Blurred before the bend, a line of the grid spread at the fold into a grey band, striped
    // where the 8-bit shift steps between rows (review, DPR 3).
    const filter = acquire(soft());
    const passes = primitives(filter, 'feDisplacementMap');
    const node = (name: string) => filter.querySelector(`[result="${name}"]`);

    expect(passes.map((pass) => [pass.getAttribute('in'), Number(pass.getAttribute('scale'))])).toEqual([
      ['SourceGraphic', pill.channelScales[1]],
    ]);
    for (const [name, deviation] of [
      ['bent-x', '0.75 0'],
      ['bent-y', '0 0.75'],
    ]) {
      const blur = node(name);
      expect([blur?.tagName, blur?.getAttribute('in'), blur?.getAttribute('stdDeviation')]).toEqual([
        'feGaussianBlur',
        'sharp',
        deviation,
      ]);
      expect(blur?.getAttribute('edgeMode')).toBe('duplicate');
    }
  });

  it('blurs by 1.5 device px, and by 1 CSS px at a pixel ratio of 1, where less blurs nothing', () => {
    const deviation = (dpr: number) => {
      const plan = planGlassMaps({ width: 200, height: 56, radius: 28, dpr });
      return acquire(soft(plan)).querySelector('[result="bent-x"]')?.getAttribute('stdDeviation');
    };
    expect(deviation(1)).toBe('1 0');
    expect(deviation(3)).toBe('0.5 0');
  });

  it('parts red and blue by a fifth of the shift and mixes them in at the dispersion over that fifth', () => {
    const filter = acquire(spec(pill, true));
    const passes = primitives(filter, 'feDisplacementMap').map((pass) => [pass.getAttribute('in'), Number(pass.getAttribute('scale'))]);
    const node = (name: string) => filter.querySelector(`[result="${name}"]`);
    const green = pill.channelScales[1];

    expect(passes.slice(1)).toEqual([
      ['SourceGraphic', green * 0.8],
      ['SourceGraphic', green * 1.2],
    ]);
    expect(node('red-only')?.getAttribute('values')).toBe('1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0');
    expect(node('green-only')?.getAttribute('in')).toBe('sharp');
    expect(node('blue-only')?.getAttribute('values')).toBe('0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0');
    expect(['in', 'in2', 'operator'].map((name) => node('parted')?.getAttribute(name))).toEqual(['red-green', 'blue-only', 'lighter']);
    // The default dispersion 0.1 spreads the channels by 1 %; twice that over the 20 % passes.
    const gain = Number(node('share-fringe')?.getAttribute('values')?.split(' ')[17]);
    expect(gain).toBeCloseTo((2 * 0.01) / 0.2, 9);
    // A spread wider than a fifth bends by the spread itself and mixes in whole.
    const wide = planGlassMaps({ width: 200, height: 56, radius: 28, dpr: 2, dispersion: 3 });
    const wideFilter = acquire(spec(wide, true));
    const wideScales = primitives(wideFilter, 'feDisplacementMap').map((pass) => Number(pass.getAttribute('scale')));
    expect(wideScales.slice(1)).toEqual([wide.channelScales[0], wide.channelScales[2]].map((value) => expect.closeTo(value, 9)));
    expect(Number(wideFilter.querySelector('[result="share-fringe"]')?.getAttribute('values')?.split(' ')[17])).toBeCloseTo(1, 9);
  });

  it('blurs the backdrop for frost inside the filter, before the bend, and in the middle too', () => {
    const filter = acquire(spec(pill, false, { frost: 6 }));
    const frosted = filter.querySelector('[result="frosted"]');
    const [pass] = primitives(filter, 'feDisplacementMap');

    expect([frosted?.tagName, frosted?.getAttribute('in'), frosted?.getAttribute('stdDeviation')]).toEqual([
      'feGaussianBlur',
      'SourceGraphic',
      '6',
    ]);
    // The region reaches 3σ past the box, so the blur has backdrop to draw on at the outline;
    // the maps stay on the box.
    expect(['x', 'y', 'width', 'height'].map((name) => filter.getAttribute(name))).toEqual(['-18', '-18', '236', '92']);
    const [image] = primitives(filter, 'feImage');
    expect(['x', 'y', 'width', 'height'].map((name) => image.getAttribute(name))).toEqual(['0', '0', '200', '56']);
    expect(pass.getAttribute('in')).toBe('frosted');
    expect(filter.querySelector('feMergeNode')?.getAttribute('in')).toBe('frosted');
  });

  const variants: [string, GlassFilterSpec][] = [
    ['one pass', spec()],
    ['soft', soft()],
    ['dispersed', spec(pill, true)],
    ['frosted and dispersed', spec(card, true, { frost: 4 })],
  ];

  it.each(variants)('names both inputs of every primitive (%s)', (_name, variant) => {
    const filter = acquire(variant);
    const results = new Set(['SourceGraphic']);

    for (const node of filter.children) {
      const inputs = {
        feComposite: ['in', 'in2'],
        feDisplacementMap: ['in', 'in2'],
        feColorMatrix: ['in'],
        feGaussianBlur: ['in'],
      }[node.tagName];
      for (const input of inputs ?? []) {
        // An input that is named but not yet produced would silently become the previous result.
        expect(results.has(node.getAttribute(input) ?? '')).toBe(true);
      }
      for (const merged of node.tagName === 'feMerge' ? node.children : []) {
        expect(results.has(merged.getAttribute('in') ?? '')).toBe(true);
      }
      const result = node.getAttribute('result');
      if (result) results.add(result);
    }
  });

  it.each(variants)('never lets the backdrop into the chain of the map (%s)', (_name, variant) => {
    // Chromium 158+ passes the backdrop through unbent when the map derives from it.
    const filter = acquire(variant);
    const producers = new Map([...filter.children].map((node) => [node.getAttribute('result'), node]));
    const reaches = (name: string | null): boolean => {
      if (name === 'SourceGraphic') return true;
      const node = name ? producers.get(name) : undefined;
      return node ? reaches(node.getAttribute('in')) || reaches(node.getAttribute('in2')) : false;
    };

    for (const pass of primitives(filter, 'feDisplacementMap')) {
      expect(reaches(pass.getAttribute('in'))).toBe(true);
      expect(pass.getAttribute('in2')).toBe('map');
    }
    for (const weight of ['map', 'rim', 'weights', 'share-x', 'share-y', 'share-fringe']) {
      if (filter.querySelector(`[result="${weight}"]`)) expect(reaches(weight)).toBe(false);
    }
  });
});
