/**
 * How the backdrop under the glass is produced:
 *   svg       backdrop-filter with an SVG displacement filter; bends any DOM content, Chromium only;
 *   webgl     a shader over a backdrop known as a texture (image, video, canvas); every browser;
 *   fallback  backdrop-filter blur and saturation without refraction.
 */
export type GlassRenderer = 'svg' | 'webgl' | 'fallback';

interface BrandedNavigator {
  userAgent: string;
  userAgentData?: { brands?: { brand: string }[] };
}

/**
 * Whether the engine is Blink. Only Blink applies url() in backdrop-filter, and there is no
 * feature test for it: CSS.supports('backdrop-filter', 'url(#f)') is true in Chromium, Firefox
 * and WebKit alike (docs/RESEARCH.md §3.1), so the engine has to be recognised by name.
 * userAgentData exists in secure contexts only; the user agent string covers the rest, headless
 * builds included (`HeadlessChrome/`). Every browser on iOS is WebKit and names itself CriOS,
 * EdgiOS or FxiOS, none of which match.
 */
export function isChromiumEngine({ userAgent, userAgentData }: BrandedNavigator): boolean {
  return (
    userAgentData?.brands?.some(({ brand }) => brand === 'Chromium') === true ||
    /(?:Chrome|Chromium)\/\d/.test(userAgent)
  );
}

let chromium: boolean | undefined;

/** {@link isChromiumEngine} for this browser; the answer cannot change, so it is kept. */
export function bendsLiveBackdrop(): boolean {
  return (chromium ??= isChromiumEngine(navigator));
}

let stroke: boolean | undefined;

/** Whether a text stroke can sit under a text shadow here: Blink and Gecko, not WebKit. */
export function strokesUnderShadow(): boolean {
  return (stroke ??= bendsLiveBackdrop() || /\bFirefox\/\d/.test(navigator.userAgent));
}

let squircle: boolean | undefined;

/** Whether CSS can clip a box to superellipse corners (`corner-shape`); Firefox cannot yet. */
export function clipsSquircle(): boolean {
  return (squircle ??= typeof CSS !== 'undefined' && CSS.supports('corner-shape', 'squircle'));
}

export interface RendererRequest {
  requested: GlassRenderer | 'auto';
  /** A backdrop that can be read as a texture was provided. */
  hasSource: boolean;
  mounted: boolean;
  reducedTransparency: boolean;
}

/**
 * The renderer without WebGL in the picture. A request the engine cannot honour is not obeyed:
 * `svg` outside Chromium would hand url() to a browser that drops the whole backdrop-filter
 * (Safari) or paints an artefact (Firefox), so it resolves to the fallback there.
 */
export function baseRenderer(request: RendererRequest): 'svg' | 'fallback' {
  if (!request.mounted || request.reducedTransparency || request.requested === 'fallback') {
    return 'fallback';
  }
  return bendsLiveBackdrop() ? 'svg' : 'fallback';
}

/** Whether the WebGL module should be loaded and asked for a lens. */
export function wantsWebGL(request: RendererRequest): boolean {
  return (
    request.mounted &&
    !request.reducedTransparency &&
    request.hasSource &&
    (request.requested === 'webgl' || request.requested === 'auto')
  );
}
