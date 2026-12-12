import { GLASS_DEFAULTS, defaultBezel, defaultThickness } from '../math/defaults';
import type { GlassShape } from '../math/field';
import { fieldGeometry } from '../math/field';
import type { GlassProfile } from '../math/profiles';
import { channelScales, displacementScale, quantizationStep } from '../math/quantize';
import { displacementLut, lutPeak, outwardReach } from './lut';

declare const process: { env: { NODE_ENV?: string } };

export type GlassQuality = 'auto' | 'high' | 'low';

export interface GlassOptics {
  /** Size of the glass box in CSS px. */
  width: number;
  height: number;
  /** Corner radius of the outline in CSS px, as in `border-radius`. */
  radius: number;
  shape?: GlassShape;
  bezel?: number;
  profile?: GlassProfile;
  ior?: number;
  thickness?: number;
  dispersion?: number;
  /**
   * Extra CSS px the maps cover around the box, for a backdrop layer that is larger than the
   * shape. Needed when {@link GlassMapPlan.outwardReach} is above zero.
   */
  margin?: number;
  dpr: number;
  quality?: GlassQuality;
}

interface MapGeometry {
  width: number;
  height: number;
  radius: number;
  shape: GlassShape;
  bezel: number;
  margin: number;
  profile: GlassProfile;
  /** Map pixels per CSS px. */
  density: number;
}

/**
 * `displacement`: the shift in R and G and the mask of the rim in B. `aux`: weights for the
 * filter across the rim, the share of the image blurred along x in R and along y in G, and the
 * colour spread in B.
 */
export interface DisplacementMapSpec extends MapGeometry {
  kind: 'displacement' | 'aux';
  ior: number;
  thickness: number;
  dither: boolean;
}

/** `light`: the specular line along the outline. `band`: the soft band across the bezel. */
export interface LightMapSpec extends MapGeometry {
  kind: 'light' | 'band';
}

export type MapSpec = DisplacementMapSpec | LightMapSpec;

export interface GlassMapPlan {
  /** Changes whenever a map or a filter parameter derived from the optics changes. */
  key: string;
  displacement: DisplacementMapSpec;
  aux: DisplacementMapSpec;
  light: LightMapSpec;
  band: LightMapSpec;
  /** Largest displacement in CSS px; the red and green bytes of the map are fractions of it. */
  maxDisplacement: number;
  /** feDisplacementMap `scale` of the red, green and blue passes. */
  channelScales: [number, number, number];
  /** Device px between two map levels at the largest channel scale. */
  quantizationStep: number;
  /** False when a map level moves the backdrop by more than a device px; the map is then dithered. */
  withinBudget: boolean;
  /** CSS px by which the displacement reads past the outline; zero for a dome. */
  outwardReach: number;
}

/**
 * Above this the colour spread reads as copies (docs/RESEARCH.md §4.3, item 21): 0.3 of the
 * spread itself, which the SVG filter shows twice as strong (filter.ts, FRINGE_GAIN).
 */
const MAX_CLEAN_DISPERSION = 0.15;

function hundredths(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Map pixels per CSS px: the density of the device up to 3, and for `low` quality 1 for the
 * displacement map and 2 for the light map, whose rim is about a pixel wide. The SVG filter of
 * `auto` is planned as `low` (lens.ts, filterQuality); `auto` arrives here as it is from the
 * WebGL and the fallback renderers, which draw no displacement map.
 *
 * The displacement map follows the device because Chromium's interpolation of a coarser one is
 * not good enough where the dome is steep: measured on a 32 px bezel at a pixel ratio of 3
 * (e2e/tests/core-refraction.spec.ts), a map of density 2 put the backdrop 3.2 device px off at
 * the outline and left steps of 1.4 device px between neighbouring pixels; a map of density 3
 * is within 0.7 and 1.0. A dithered map needs the device grid in any case, or its noise turns
 * into blobs.
 */
export function mapDensity(kind: 'displacement' | 'light', dpr: number, quality: GlassQuality): number {
  const cap = quality !== 'low' ? 3 : kind === 'light' ? 2 : 1;
  return Math.max(1, Math.min(dpr, cap));
}

export function mapKey(spec: MapSpec): string {
  const geometry = [
    spec.kind,
    spec.width,
    spec.height,
    spec.radius,
    spec.shape,
    spec.bezel,
    spec.margin,
    spec.profile,
    spec.density,
  ];
  return (
    'ior' in spec ? [...geometry, spec.ior, spec.thickness, spec.dither] : geometry
  ).join(':');
}

/**
 * Resolves defaults and limits and decides what has to be rendered. Lengths are rounded to
 * 0.01 px, so that sizes which differ only by layout noise share their maps.
 */
export function planGlassMaps(optics: GlassOptics): GlassMapPlan {
  const width = hundredths(optics.width);
  const height = hundredths(optics.height);
  const geometry = fieldGeometry(
    width,
    height,
    optics.radius,
    optics.bezel ?? defaultBezel(width, height),
  );
  const bezel = hundredths(geometry.bezel);
  const thickness = hundredths(optics.thickness ?? defaultThickness(bezel));
  const ior = Math.round((optics.ior ?? GLASS_DEFAULTS.ior) * 1000) / 1000;
  const dispersion = hundredths(optics.dispersion ?? GLASS_DEFAULTS.dispersion);
  const profile = optics.profile ?? GLASS_DEFAULTS.profile;
  const margin = hundredths(Math.max(0, optics.margin ?? 0));
  const quality = optics.quality ?? 'auto';
  const dpr = optics.dpr > 0 ? optics.dpr : 1;

  const lut = displacementLut(profile, ior, thickness);
  const maxDisplacement = lutPeak(lut);
  const scales = channelScales(displacementScale(maxDisplacement), dispersion);
  const step = quantizationStep(Math.max(Math.abs(scales[0]), Math.abs(scales[2])), dpr);
  const withinBudget = step <= 1;

  const shared = {
    width,
    height,
    radius: hundredths(geometry.radius),
    shape: optics.shape ?? GLASS_DEFAULTS.shape,
    bezel,
    margin,
    profile,
  };
  const displacement: DisplacementMapSpec = {
    ...shared,
    kind: 'displacement',
    density: mapDensity('displacement', dpr, quality),
    ior,
    thickness,
    dither: !withinBudget,
  };
  const light: LightMapSpec = {
    ...shared,
    kind: 'light',
    density: mapDensity('light', dpr, quality),
  };

  return {
    key: [mapKey(displacement), light.density, dispersion].join('|'),
    displacement,
    aux: { ...displacement, kind: 'aux', dither: false },
    light,
    band: { ...light, kind: 'band' },
    maxDisplacement,
    channelScales: scales,
    quantizationStep: step,
    withinBudget,
    outwardReach: outwardReach(lut, bezel),
  };
}

/**
 * Messages for a development build about options that work against the glass: a displacement
 * too large for an 8-bit map at this pixel ratio, and a colour spread wide enough to read as
 * copies rather than a fringe (owner's v2 and v4).
 */
export function planWarnings(plan: GlassMapPlan, dispersion: number): string[] {
  const messages: string[] = [];
  if (!plan.withinBudget) {
    const { thickness } = plan.displacement;
    messages.push(
      `ultra-real-liquid-glass: thickness ${thickness} moves ${plan.quantizationStep.toFixed(2)} device px ` +
        `per map level (budget 1), so the map is dithered; ` +
        `keep it at or below ${Math.floor(thickness / plan.quantizationStep)} or use WebGL.`,
    );
  }
  if (dispersion > MAX_CLEAN_DISPERSION) {
    messages.push(
      `ultra-real-liquid-glass: dispersion ${dispersion} parts the channels by ${(20 * dispersion).toFixed(0)} %; ` +
        `above ${MAX_CLEAN_DISPERSION} they read as copies.`,
    );
  }
  return messages;
}

/**
 * Whether this is a development build. The library is published with
 * `process.env.NODE_ENV` left as it is (tsup.config.ts), so that the bundler of the
 * application replaces it and a production build drops what depends on it; where nothing
 * replaced it, `process` does not exist and this is false.
 */
export function isDevelopment(): boolean {
  try {
    return process.env.NODE_ENV !== 'production';
  } catch {
    return false;
  }
}

const warned = /* @__PURE__ */ new Set<string>();

/** Logs a message once per page, in development builds only. */
export function warnOnce(message: string): void {
  if (!isDevelopment() || warned.has(message)) return;
  warned.add(message);
  console.warn(message);
}
