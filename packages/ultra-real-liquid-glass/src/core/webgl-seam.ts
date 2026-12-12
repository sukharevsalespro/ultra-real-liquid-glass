import type { GlassQuality } from './maps/plan';
import type { GlassShape } from './math/field';
import type { GlassProfile } from './math/profiles';

/** An element the WebGL renderer can upload as a texture. */
export type GlassSourceElement = HTMLImageElement | HTMLVideoElement | HTMLCanvasElement;

/** The backdrop of a glass as a texture: the element itself or a ref to it. */
export type GlassSource = GlassSourceElement | { readonly current: GlassSourceElement | null };

/** Geometry and optics of one lens, with every default and limit already applied. CSS px. */
export interface GlassLensParams {
  width: number;
  height: number;
  radius: number;
  shape: GlassShape;
  bezel: number;
  profile: GlassProfile;
  ior: number;
  thickness: number;
  dispersion: number;
  frost: number;
  saturation: number;
  dpr: number;
  quality: GlassQuality;
}

/**
 * The darkest and the brightest of the backdrop under a glass (relative luminance 0..1): under its
 * text where it has any, with the same of the backdrop blurred as the plate blurs it (`soft`).
 */
export interface BackdropReport {
  low: number;
  high: number;
  soft?: { low: number; high: number };
}

export interface GlassLensTarget {
  /** The glass element. Springs transform it, so its rectangle can change on any frame. */
  host: HTMLElement;
  /**
   * Fills the box of the glass, under the highlight. The lens layer around it has
   * `overflow: hidden` and the outline's radius (and corner shape), so the browser cuts the
   * canvas to the outline; pixels outside it need no alpha of 0. The lens owns its bitmap
   * (`width`, `height`, context) and nothing else about it.
   */
  canvas: HTMLCanvasElement;
  /** What lies behind the glass. The lens maps it by comparing its rectangle with the host's. */
  source: GlassSourceElement;
  /**
   * Relative luminance (0..1) of the backdrop under the glass, whenever it changes noticeably:
   * the mean, and the darkest and the brightest of what shows under the text of the glass, or
   * where its darkest and its brightest tenth begin where it has no text (`range`; without it the
   * core takes the mean for both). The core picks the colour of the text and the veil under it
   * from the range (core/surface.ts, `chooseText`), hands the veil back through
   * {@link GlassLens.plate} and publishes the mean on the host as `--glass-backdrop-luminance` and
   * the colour as `--glass-text`.
   */
  reportLuminance(luminance: number, range?: BackdropReport): void;
  /**
   * The lens is gone for good: a lost context, or a source the browser refuses to read. The core
   * disposes of it and drops back to its other renderer for this source.
   */
  lost?(): void;
}

export interface GlassLens {
  /** New geometry or optics; called only when something changed. */
  update(params: GlassLensParams): void;
  /**
   * The plate under the text of the glass, as the core chose it for the last reading: the
   * opacity of its veil (0: none) and its colour, black under light text, white under dark. The
   * lens lays it where it found the text, over the blurred backdrop.
   */
  plate?(veil: number, light: boolean): void;
  dispose(): void;
}

/** One drop of a `<GlassGroup>`: its element and its optics. The lens reads the rectangle every frame. */
export interface GlassGroupMember {
  host: HTMLElement;
  params: GlassLensParams;
}

export interface GlassGroupTarget {
  /** The group element; members are its descendants. */
  container: HTMLElement;
  /**
   * Positioned absolutely in the container, above the backdrop and under the members' content.
   * It covers the container, and past it as far as the merged outline and its shadow reach where
   * the drops come near its edge: the module sets its box.
   */
  canvas: HTMLCanvasElement;
  source: GlassSourceElement;
  /** Reach of the smooth-min in CSS px: drops closer than this flow into one outline. */
  smoothness: number;
  /** Direction of the light, degrees clockwise from straight up, as `lightAngle`. */
  lightAngle: number;
  /** Strength of the highlight of the merged outline, 0..1, as `specular`. */
  specular: number;
  /** The outer shadow of the merged outline, drawn by the canvas under the drops; absent, no shadow. */
  shadow?: GlassGroupShadow;
  /**
   * As {@link GlassLensTarget.reportLuminance}, for the backdrop under one member: the drop then
   * gets its text colour and halo from `chooseText` (core/surface.ts) like a single glass.
   */
  reportLuminance?(member: HTMLElement, luminance: number, range?: BackdropReport): void;
  /** As in {@link GlassLensTarget}: the group lens is gone, the drops go back to separate glass. */
  lost?(): void;
}

/**
 * The outer shadow of a group's merged outline, in the terms of a CSS `box-shadow` on each drop:
 * offset down, blur radius (a Gaussian of half of it) and the spread taken off the shape, CSS px;
 * opacity of black, 0..1.
 */
export interface GlassGroupShadow {
  offset: number;
  blur: number;
  spread: number;
  opacity: number;
}

export interface GlassGroupLens {
  /** Members, optics or options changed; called only when something changed. */
  update(members: readonly GlassGroupMember[], options: Pick<GlassGroupTarget, 'smoothness' | 'lightAngle' | 'specular' | 'shadow'>): void;
  /** As {@link GlassLens.plate}, for the text of one drop. */
  plate?(member: HTMLElement, veil: number, light: boolean): void;
  dispose(): void;
}

/**
 * What the lazily loaded WebGL module (`src/webgl`) has to export for the core to use it.
 *
 * The lens draws the refracted, dispersed, frosted and saturated backdrop into `target.canvas`,
 * and the plate under the text the core asks for, and keeps it in step with the page on its own
 * (one task in `core/frame`, idle when nothing moves). The highlight, tint, shadow and the light
 * direction stay with the core, which draws them over the canvas exactly as in the other
 * renderers.
 *
 * Returning null means "cannot render here" (no WebGL2, a tainted source): the glass then stays
 * on the SVG or fallback renderer and `data-glass-renderer` keeps saying so.
 *
 * `<GlassGroup>` (merging drops) does not fit one canvas per glass: the bridge between two drops
 * lies outside both boxes. Its canvas draws the smooth union of the drops' outlines with the
 * highlight and the shadow of the merged outline, and the plates under their text; the drops
 * keep only their text colour from the core.
 */
export interface GlassWebGLModule {
  mountGlassLens(target: GlassLensTarget, params: GlassLensParams): GlassLens | null;
  /** One canvas over a `<GlassGroup>`; null when it cannot render here, as for a single lens. */
  mountGlassGroup?(target: GlassGroupTarget, members: readonly GlassGroupMember[]): GlassGroupLens | null;
}

let loading: Promise<Partial<GlassWebGLModule>> | undefined;

/** The WebGL module, fetched on first use. It lives in its own chunk, outside the core budget. */
export function loadGlassWebGL(): Promise<Partial<GlassWebGLModule>> {
  return (loading ??= import('../webgl') as Promise<Partial<GlassWebGLModule>>);
}

export function sourceElement(source: GlassSource | undefined): GlassSourceElement | null {
  if (!source) return null;
  return 'current' in source ? source.current : source;
}
