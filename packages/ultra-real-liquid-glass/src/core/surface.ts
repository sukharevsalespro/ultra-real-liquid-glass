import type { CSSProperties } from 'react';
import type { GlassEnvironment } from './environment';
import type { LobeStop } from './maps/index';
import { lobeGradient } from './maps/index';
import type { ResolvedGlassOptions } from './options';
import { GLASS_OPTION_DEFAULTS } from './options';
import { formatLight, lightVector } from './pointer-light';
import type { GlassRenderer } from './renderer';

export type GlassStyle = CSSProperties & {
  cornerShape?: string;
  [variable: `--glass-${string}`]: string | undefined;
};

export interface SurfaceInput {
  options: ResolvedGlassOptions;
  environment: GlassEnvironment;
  renderer: GlassRenderer;
  /** What the maps of the current size produced; undefined until they are ready. */
  assets?: {
    /** Undefined while there is no filter, or while the element is not the size it was made for. */
    filterId: string | undefined;
    lightUrl: string;
    bandUrl: string;
    stops: LobeStop[];
    /** CSS px by which the lens layer and both maps extend past the outline. */
    margin: number;
    /** Width of the rim in CSS px, as planned for this size. */
    bezel: number;
  };
  /**
   * Over a backdrop the WebGL renderer measured: whether the text the core gives the glass is
   * light (`--glass-text`), and the veil the text actually on it needs (drawn by the renderer as
   * a plate under the text, see {@link plateVeil}), which differs from that choice only where the
   * page sets a colour of its own.
   */
  text?: { light: boolean; halo: TextOnBackdrop };
  /** The element is laid out inline, where it is no containing block for the layers. */
  inline?: boolean;
  /**
   * The engine draws a text stroke under a text shadow (Blink, Gecko). WebKit drops the whole
   * text-shadow once `paint-order: stroke fill` is set, which leaves a bare outline around the
   * text (review, WebKit 26 in CI), so there the halo is shadows only. Unknown on the server.
   */
  strokeHalo?: boolean;
}

export interface SurfaceStyles {
  host: GlassStyle;
  backdrop: GlassStyle;
  /** Only for a lens layer larger than the outline: the box that cuts it back to the outline. */
  clip: GlassStyle | undefined;
  lens: GlassStyle;
  canvas: GlassStyle;
  /**
   * The tint of the body over the WebGL canvas, which covers the lens and so the lens's own
   * background; undefined for the other renderers, where the lens carries it.
   */
  tint: GlassStyle | undefined;
  /** The specular line along the outline. */
  light: GlassStyle | undefined;
  /** The soft band across the middle of the bezel. */
  band: GlassStyle | undefined;
  /**
   * What has to be painted after the lens, when there is any of it: the outer shadow of a lens
   * layer larger than the outline, and the border of `prefers-contrast: more`.
   */
  frame: GlassStyle | undefined;
}

/** Blur of the fallback renderer when `frost` asks for less: without it the glass has no body. */
const FALLBACK_BLUR = 8;
/**
 * Tint under `prefers-contrast: more`. White at 0.7 over a black backdrop is sRGB 0.7, 9.4:1
 * against near-black text; black at 0.7 over white is 0.3, 8.6:1 against white text. Both
 * clear WCAG AAA (7:1) whatever lies behind the glass.
 */
const CONTRAST_TINT = 0.7;
const CONTRAST_BORDER = 1.5;
/**
 * Peak of the far lobe of the line, against 1 for the near one (docs/RESEARCH.md §6.5: 0.4–0.5):
 * light that crossed the glass and leaves through the corner opposite the light.
 */
const BACK_LIGHT = 0.5;
/**
 * The halo behind text: a soft glow of text shadows (blur in CSS px, opacity) and, inside it, a
 * faint stroke of 3 CSS px under each glyph. The opacities are those of the default `minTint`,
 * 0.6; another value scales them.
 *
 * The glow is what the eye sees, the stroke what keeps the contrast at the thin ends of the
 * glyphs. Probe over the gallery of the stand, Chromium, DPR 1 and 3 (every pixel within 1 CSS px
 * of a glyph, e2e/tests/core-artefacts.spec.ts):
 *  - glows alone (fourteen recipes, blurs of 1–18 px, up to six layers at full opacity) leave a
 *    few to sixty pixels per line of 13 px text under AA, down to 2.3:1, where a dark line of the
 *    grid or of print runs into the tip of a glyph, whose blurred shadow is thin there;
 *  - a stroke of 1–2 px does no better, and a transparent stroke casts no shadow;
 *  - the stroke of the previous halo, 0.3 under a glow of 3 px, ended 1.5 px out in a step of
 *    0.32 in opacity between two device pixels: the outline the owner read as a sticker (review).
 * Here the glow is strong where the stroke ends, so the stroke adds to it rather than standing
 * out of it: the step falls to 0.24 under dark text and 0.11 under light, the halo fades over
 * 8–10 px instead, and AA holds everywhere. A white stroke weaker than 0.25 failed on the grid;
 * the black one, which has no dark lines to lift, holds at 0.08.
 */
const HALO_GLOW = [
  [4, 1],
  [4, 1],
  [4, 1],
  [10, 1],
  [18, 0.5],
] as const;
const HALO_STROKE = { white: 0.25, black: 0.08 };

const round = (value: number): number => Math.round(value * 100) / 100;

export function isDark({ theme }: ResolvedGlassOptions, environment: GlassEnvironment): boolean {
  return theme === 'dark' || (theme === 'auto' && environment.darkScheme);
}

export function tintOpacity(options: ResolvedGlassOptions, environment: GlassEnvironment): number {
  return environment.moreContrast ? Math.max(options.tint, CONTRAST_TINT) : options.tint;
}

/** Colour of a veil that lifts the contrast of the text: white under dark text, black under light. */
const contrastColour = (dark: boolean) => (dark ? '0,0,0' : '255,255,255');

function bodyColor(options: ResolvedGlassOptions, environment: GlassEnvironment) {
  const dark = isDark(options, environment);
  const percent = round(tintOpacity(options, environment) * 100);
  if (environment.reducedTransparency) {
    const surface = dark ? 'rgb(30,31,34)' : 'rgb(244,245,247)';
    return options.tintColor
      ? `color-mix(in srgb,${options.tintColor} ${percent}%,${surface})`
      : surface;
  }
  if (percent === 0) return undefined;
  if (options.tintColor) return `color-mix(in srgb,${options.tintColor} ${percent}%,transparent)`;
  // Glass reflects about 4 % at normal incidence, so the body is a little lighter than the
  // backdrop in either theme (owner's review: a black tint read as smoked plastic). Only the
  // contrast mode, which has to carry text, takes the colour that works against the text.
  return `rgba(${environment.moreContrast ? contrastColour(dark) : '255,255,255'},${percent / 100})`;
}

/** Darkest and brightest relative luminance (0..1) of a backdrop. */
export interface BackdropRange {
  low: number;
  high: number;
}

/**
 * Relative luminance (0..1) of the backdrop under a glass, as the WebGL renderer reads it: the
 * mean of the whole glass; the darkest and the brightest pixel of what shows under its text, or
 * the darkest and the brightest tenth of the glass where it has none; and, with text, the same
 * of the backdrop blurred as the plate under the text blurs it (`soft`).
 */
export interface BackdropLuminance extends BackdropRange {
  mean: number;
  soft?: BackdropRange;
}

/** How text over a measured backdrop is coloured, and the veil under it that it needs. */
export interface TextOnBackdrop {
  /** The text is the lighter of the two: light text over a black veil, else dark text over a white one. */
  light: boolean;
  /** Opacity the veil needs over the worst of the backdrop for 4.5:1; 0 when the text holds without it. */
  veil: number;
  /** The text needs the plate: the backdrop under it is blurred, and `veil` is for the blurred one. */
  plate?: boolean;
}

/**
 * The text colours the core gives the text of the glass, as `--glass-text`: chosen for a backdrop
 * the WebGL renderer measured, by the theme everywhere else (`light`: dark text).
 */
export const LIGHT_TEXT = '#fff';
export const DARK_TEXT = '#111';
/** Relative luminance of {@link DARK_TEXT}. */
export const DARK_TEXT_LUMINANCE = 0.0056;
/**
 * WCAG 2.2 AA for body text (SC 1.4.3) is 4.5:1; aimed at 4.6, because the backdrop the glass
 * shows is rounded to 8 bits before and after the tint: grey that met 4.5 exactly in the
 * arithmetic showed 4.46 around the glyphs (e2e/tests/core-readable.spec.ts).
 */
const AA = 4.6;
/**
 * The colour already shown stays until the other one needs a veil weaker by this much, so that
 * text over the crossing point (a backdrop of relative luminance about 0.19) does not flicker
 * between white and black as the glass moves.
 */
const STICKY = 0.05;

/** sRGB value of a relative luminance: alpha blending happens on these. */
const encode = (luminance: number): number =>
  luminance <= 0.0031308 ? 12.92 * luminance : 1.055 * luminance ** (1 / 2.4) - 0.055;
const unit = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * The veil a text of relative luminance `text` needs over a backdrop of relative luminance
 * `under` for 4.5:1: black under text lighter than the backdrop, white under text darker than it.
 * The backdrop is seen through the tint of the glass body, `tint` of a colour of relative
 * luminance `top`: white by default, black for the dark theme under `prefers-contrast: more`,
 * or `tintColor` (review: the white tint taken for the black one of the contrast mode gave dark
 * text on black glass, 1.0:1). A backdrop and a tint treated as grey of the same luminance:
 * alpha blends the sRGB values, of which luminance is no linear function, so for strongly
 * coloured ones this is an estimate.
 */
function veilFor(text: number, under: number, tint: number, lighter: boolean, top: number): number {
  const value = encode(under);
  const shown = value + (encode(top) - value) * tint;
  if (lighter) {
    const limit = (text + 0.05) / AA - 0.05;
    return limit <= 0 ? 1 : unit(1 - encode(limit) / shown);
  }
  const limit = AA * (text + 0.05) - 0.05;
  return limit >= 1 ? 1 : unit((encode(limit) - shown) / (1 - shown));
}

/**
 * One rule for the colour of text over a measured backdrop and for the veil under it. Light text
 * has to hold against the brightest part of the backdrop under the text and dark text against
 * the darkest; of the two, the one that needs the weaker veil is taken, and the veil is in the
 * colour opposite to the text. A slice of light through a dark slate thus gets dark text over a
 * white veil strong enough for the slate, instead of the white text its mean suggests.
 *
 * Where the text does not hold over the backdrop as it is and the reading has the blurred one
 * (`soft`), the text gets the plate: the choice is made again for the blurred backdrop, which the
 * plate shows under the text, and holds there with a far lighter veil (a light in the dark of an
 * evening photograph asks black of the veil under white text pixel by pixel, a few hundredths
 * once blurred).
 *
 * `previous` is the choice already on screen (see STICKY). `text` is the relative luminance of a
 * colour the page set on the text itself: then only the veil is chosen, on the side that needs
 * less of it. `tint` and `top`: the tint of the body, see veilFor.
 */
export function chooseText(
  backdrop: BackdropLuminance,
  tint: number,
  previous?: boolean,
  text?: number,
  top = 1,
): TextOnBackdrop {
  const choose = ({ low, high }: BackdropRange): TextOnBackdrop => {
    const light = veilFor(text ?? 1, high, tint, true, top);
    const dark = veilFor(text ?? DARK_TEXT_LUMINANCE, low, tint, false, top);
    const lighter = previous !== undefined && Math.abs(light - dark) < STICKY ? previous : light < dark;
    // Rounded up, so that the hundredths never cost the ratio.
    return { light: lighter, veil: Math.max(0, Math.ceil((lighter ? light : dark) * 100 - 1e-6)) / 100 };
  };
  const sharp = choose(backdrop);
  return sharp.veil > 0 && backdrop.soft ? { ...choose(backdrop.soft), plate: true } : sharp;
}

/**
 * Opacity of the plate the WebGL renderer lays under the text over a backdrop it measured, 0 for
 * none: the veil of {@link chooseText}, scaled by `minTint` against its default, so that 0
 * removes it there as it removes the halo elsewhere; at least 0.01, which still draws the blur,
 * where the text needs the plate. The plate is the backdrop under the lines of text blurred and
 * veiled in the colour opposite to the text, fading out around them: it holds the contrast at
 * every pixel by itself, where a halo of that strength would read as an outline stuck around the
 * glyphs (owner's review of the halo).
 */
export function plateVeil(options: ResolvedGlassOptions, text: TextOnBackdrop): number {
  return text.plate && options.minTint > 0
    ? Math.max(0.01, round(Math.min(1, (text.veil * options.minTint) / GLASS_OPTION_DEFAULTS.minTint)))
    : 0;
}

/** Backgrounds of the line and of the band for the light coming from (x, y). */
export function lightGradients(stops: LobeStop[], x: number, y: number): [line: string, band: string] {
  return [lobeGradient(stops, x, y, BACK_LIGHT), lobeGradient(stops, x, y, 1)];
}

function join(...parts: (string | false | undefined)[]): string | undefined {
  return parts.filter(Boolean).join(' ') || undefined;
}

/**
 * Inline styles of the glass element and its layers:
 *
 *   host      the user's element; a stacking context and a containing block for the layers,
 *             and the halo its text inherits
 *   backdrop  the outline and the outer shadow
 *   lens      the one element with backdrop-filter, plus the body tint
 *   light     the specular line, and band, the soft band across the bezel; descendants of the
 *             lens (docs/RESEARCH.md §4.1)
 *
 * A profile that bends outwards reads the backdrop past the outline, where a backdrop filter
 * sees nothing unless its own box reaches there (docs/RESEARCH.md §4.2, item 16). Its lens is
 * therefore larger than the outline by `margin` and sits in a `clip` box. The outer shadow then
 * moves to a `frame` layer painted after the lens: left on the backdrop layer it would be part
 * of what the lens reads, and its cut-off along the outline would show in the rim as a line.
 * The same layer carries the border of `prefers-contrast: more`, which the highlight would
 * otherwise wash out on the lit side.
 *
 * Only the two highlight layers depend on the direction of the light, so a moving light changes
 * two properties of two leaves per glass and nothing on the lens.
 *
 * A pure function of its input, so the server render and the hydration render agree.
 */
export function surfaceStyles(input: SurfaceInput): SurfaceStyles {
  const { options, environment, renderer, assets } = input;
  const dark = isDark(options, environment);
  const squircle = options.shape === 'squircle';
  const margin = assets?.margin ?? 0;

  const lift = options.elevation;
  // A soft shadow straight below, as from light overhead. It does not follow the light: a
  // shadow that moves with the pointer reads as a gimmick, and a static one keeps the moving
  // light to the two highlight layers.
  const outerShadow =
    lift > 0
      ? `0 ${round(12 * lift)}px ${round(30 * lift)}px ${round(-8 * lift)}px rgba(0,0,0,${dark ? 0.25 : 0.12})`
      : undefined;

  const border =
    environment.moreContrast &&
    `inset 0 0 0 ${CONTRAST_BORDER}px ${dark ? 'rgba(255,255,255,0.75)' : 'rgba(0,0,0,0.65)'}`;
  const frameShadow = [margin > 0 && outerShadow, border].filter(Boolean).join(',');

  const saturate = options.saturation !== 1 && `saturate(${options.saturation})`;
  let standardFilter: string | undefined;
  let webkitFilter: string | undefined;
  if (!environment.reducedTransparency) {
    if (renderer === 'svg') {
      // Frost is part of the SVG filter (filter.ts); without one yet, a plain blur stands in.
      standardFilter = join(
        assets?.filterId !== undefined ? `url(#${assets.filterId})` : options.frost > 0 && `blur(${options.frost}px)`,
        saturate,
      );
    } else if (renderer === 'fallback') {
      webkitFilter = join(`blur(${Math.max(options.frost, FALLBACK_BLUR)}px)`, saturate);
      // The server does not know the engine. The prefixed property alone is understood by
      // Safari and ignored by Chromium, so until hydration Chromium shows clear glass rather
      // than a blur that would then snap away (docs/RESEARCH.md §3.1). Once mounted, the
      // fallback is by choice and gets the standard property as well.
      if (environment.mounted) standardFilter = webkitFilter;
    }
  }

  const fill: GlassStyle = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 };
  const corners: GlassStyle = squircle
    ? { borderRadius: 'inherit', cornerShape: 'inherit' }
    : { borderRadius: 'inherit' };

  // Text on clear glass over a busy backdrop gets a halo of the theme's contrast colour: a soft
  // glow around each glyph with a faint stroke inside it. A wide halo is the background of the text in
  // WCAG terms (Understanding SC 1.4.3), and the glass without text stays as clear as it is; a
  // veil over the whole middle made it milky (owner's v1 and the review of the scrim).
  // Over a backdrop the WebGL renderer has measured, the text colour follows the backdrop
  // (chooseText) and the renderer lays a plate under the text instead of the halo (plateVeil);
  // elsewhere the halo is drawn for the text colour of the theme, which the core also gives the
  // text (core-styles.ts).
  const measured = renderer === 'webgl' ? input.text : undefined;
  const halo = measured ? 0 : options.minTint;
  const haloShown = halo > 0 && !environment.moreContrast && !environment.reducedTransparency;
  const haloColour = (alpha: number) =>
    `rgba(${contrastColour(dark)},${round(Math.min(1, (alpha * halo) / GLASS_OPTION_DEFAULTS.minTint))})`;
  const stroke = dark ? HALO_STROKE.black : HALO_STROKE.white;
  const stroked = haloShown && input.strokeHalo === true;
  // Without the stroke (WebKit, and the server, which cannot tell) a tight shadow stands in for it.
  const glows = [...(stroked ? [] : [[2, 4 * stroke] as const]), ...HALO_GLOW]
    .map(([blur, alpha]) => `0 0 ${blur}px ${haloColour(alpha)}`)
    .join(',');

  const [lightX, lightY] = lightVector(options.lightAngle);
  const [lineGradient, bandGradient] = lightGradients(assets?.stops ?? [], lightX, lightY);
  // The maps cover the lens, margin included, and the gradient is centred on it.
  const highlight = (url: string, gradient: string): GlassStyle => ({
    ...fill,
    backgroundImage: gradient,
    WebkitMaskImage: `url("${url}")`,
    maskImage: `url("${url}")`,
    WebkitMaskSize: '100% 100%',
    maskSize: '100% 100%',
    opacity: options.specular,
  });
  const lit = assets && options.specular > 0;
  const body = bodyColor(options, environment);

  return {
    host: {
      borderRadius: options.radius,
      cornerShape: squircle ? 'squircle' : undefined,
      // Makes the host a stacking context and the containing block of the layers without
      // touching `position`, which a class on the element may set to fixed or sticky.
      willChange: 'transform',
      // An inline box is no containing block for absolutely positioned layers, and a resize
      // observer reports it as 0 × 0: the layers would cover the page and no map would be made.
      display: input.inline ? 'inline-block' : undefined,
      '--glass-text': (measured ? measured.light : dark) ? LIGHT_TEXT : DARK_TEXT,
      '--glass-veil': measured && `rgba(${contrastColour(measured.halo.light)},${plateVeil(options, measured.halo)})`,
      WebkitTextStroke: stroked ? `3px ${haloColour(stroke)}` : undefined,
      paintOrder: stroked ? 'stroke fill' : undefined,
      textShadow: haloShown ? glows : undefined,
    },
    backdrop: {
      ...fill,
      ...corners,
      zIndex: -1,
      pointerEvents: 'none',
      boxShadow: margin > 0 ? undefined : outerShadow,
    },
    clip: margin > 0 ? { ...fill, ...corners, overflow: 'hidden' } : undefined,
    frame: frameShadow ? { ...fill, ...corners, boxShadow: frameShadow } : undefined,
    lens: {
      ...fill,
      ...corners,
      ...(margin > 0 && {
        top: -margin,
        right: -margin,
        bottom: -margin,
        left: -margin,
        borderRadius: options.radius + margin,
      }),
      backgroundColor: renderer === 'webgl' ? undefined : body,
      WebkitBackdropFilter: webkitFilter,
      backdropFilter: standardFilter,
      // The WebGL canvas is a rectangle; the lens cuts it to the outline.
      overflow: renderer === 'webgl' ? 'hidden' : undefined,
    },
    tint: renderer === 'webgl' && body ? { ...fill, backgroundColor: body } : undefined,
    canvas: {
      position: 'absolute',
      top: margin,
      left: margin,
      width: `calc(100% - ${2 * margin}px)`,
      height: `calc(100% - ${2 * margin}px)`,
    },
    light: lit
      ? {
          ...highlight(assets.lightUrl, lineGradient),
          '--glass-light-x': formatLight(lightX),
          '--glass-light-y': formatLight(lightY),
        }
      : undefined,
    band: lit ? highlight(assets.bandUrl, bandGradient) : undefined,
  };
}
