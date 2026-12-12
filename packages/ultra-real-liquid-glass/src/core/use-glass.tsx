import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { useGlassEnvironment } from './environment';
import type { GlassAssets } from './lens';
import { disperses, filterQuality, lensParams, loadGlassAssets, planLens } from './lens';
import type { LobeStop } from './maps/index';
import { isDevelopment, planWarnings, warnOnce } from './maps/index';
import { observeSize, observeViewportCut } from './observe';
import type { GlassOptions } from './options';
import { resolveGlassOptions } from './options';
import { followLight, formatLight, lightVector } from './pointer-light';
import { GlassContext } from './provider';
import type { GlassRenderer } from './renderer';
import { baseRenderer, strokesUnderShadow, wantsWebGL } from './renderer';
import { addCoreStyles, colourLuminance } from './core-styles';
import { attachGlassSpring } from '../spring/attach';
import type { BackdropLuminance, GlassStyle } from './surface';
import { DARK_TEXT_LUMINANCE, chooseText, lightGradients, plateVeil, surfaceStyles, tintOpacity } from './surface';
import type { GlassLens, GlassLensParams } from './webgl-seam';
import { loadGlassWebGL, sourceElement } from './webgl-seam';

/** A size has to hold still this long before new maps are made for it (docs/RESEARCH.md §6.3). */
const RESIZE_REST_MS = 120;
const LUMINANCE = '--glass-backdrop-luminance';

// Layout effects run before the browser paints; the server has no layout, and React 18 warns
// about the hook there.
const useClientLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/**
 * Ancestor styles that make an element a backdrop root: a backdrop filter below it then sees
 * only what lies inside that ancestor, and the SVG renderer bends nothing (docs/RESEARCH.md
 * §3.6, Chromium 159).
 */
function backdropRoot(style: CSSStyleDeclaration): string | undefined {
  if (Number(style.opacity) < 1) return `opacity: ${style.opacity}`;
  for (const name of ['filter', 'backdropFilter', 'maskImage', 'clipPath'] as const) {
    if (style[name] && style[name] !== 'none') return `${name}: ${style[name]}`;
  }
  if (style.mixBlendMode && style.mixBlendMode !== 'normal') return `mix-blend-mode: ${style.mixBlendMode}`;
  if (/opacity|filter|mask|clip-path/.test(style.willChange)) return `will-change: ${style.willChange}`;
  return undefined;
}

/**
 * The colours the browser resolved around the text of a glass whose text colour the core chose
 * (`chosen`: light or not; undefined while there is no choice), read a frame after each new
 * choice, once the browser has applied it: the relative luminance of a colour the page set on
 * the text over the core's own (undefined where the core's stands), and that of the colour of
 * the `tint` layer, the body tint as the browser mixed it (1, white, without one). `key` names
 * the tint's style, so that a new one is read again.
 */
export function useResolvedColours(
  host: HTMLElement | null,
  chosen: boolean | undefined,
  tint?: HTMLElement | null,
  key?: string,
): [ink: number | undefined, top: number] {
  const [read, setRead] = useState<[number | undefined, number]>([undefined, 1]);
  useEffect(() => {
    if (!host || chosen === undefined) return;
    const frame = requestAnimationFrame(() => {
      const own = colourLuminance(getComputedStyle(host).color);
      const core = chosen ? 1 : DARK_TEXT_LUMINANCE;
      setRead([
        own === undefined || Math.abs(own - core) < 0.005 ? undefined : Math.round(own * 1000) / 1000,
        (tint && colourLuminance(getComputedStyle(tint).backgroundColor, true)) ?? 1,
      ]);
    });
    return () => cancelAnimationFrame(frame);
  }, [host, chosen, tint, key]);
  return chosen === undefined ? [undefined, 1] : read;
}

export interface UseGlassResult<E extends HTMLElement = HTMLElement> {
  /** Attach to the element that becomes the glass. */
  ref: (element: E | null) => void;
  /** The renderer in effect; `fallback` on the server and until the element has mounted. */
  renderer: GlassRenderer;
  /** Spread onto the same element. Merge `style` with your own rather than replacing it. */
  hostProps: { 'data-glass-renderer': GlassRenderer; style: GlassStyle };
  /** Render as the first child of the element; it sits behind the other children. */
  backdrop: ReactElement;
}

/**
 * Turns an element into glass: measures it, keeps its maps and filter current, picks the
 * renderer and returns the layers to render inside it. `<Glass>` is this hook plus an element.
 */
export function useGlass<E extends HTMLElement = HTMLElement>(
  own: GlassOptions = {},
): UseGlassResult<E> {
  const options = resolveGlassOptions(useContext(GlassContext), own);
  const environment = useGlassEnvironment();
  const [host, setHost] = useState<E | null>(null);
  const [inline, setInline] = useState(false);
  // Read when the element attaches, so an inline element is fixed before the first paint.
  const [attach] = useState(() => (element: E | null) => {
    setHost(element);
    if (element && getComputedStyle(element).display === 'inline') setInline(true);
  });
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  // `size` is what the maps are made for, once a new size has held still; `live` follows the
  // element on every change, to tell when the maps no longer fit it.
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [live, setLive] = useState({ width: 0, height: 0 });
  const [assets, setAssets] = useState<GlassAssets | null>(null);
  const [lensLive, setLensLive] = useState(false);
  // The lens reported itself lost (context gone, unreadable source); not retried for this source.
  const [lensLost, setLensLost] = useState<unknown>(null);
  const [cut, setCut] = useState(false);
  // What the WebGL renderer measured under the glass, and the text colour chosen for it then.
  const [reading, setReading] = useState<{ backdrop: BackdropLuminance; light: boolean } | undefined>(undefined);
  const lineNode = useRef<HTMLSpanElement>(null);
  const bandNode = useRef<HTMLSpanElement>(null);
  const [tintNode, setTintNode] = useState<HTMLSpanElement | null>(null);

  const request = {
    requested: options.renderer,
    hasSource: options.source !== undefined,
    mounted: environment.mounted,
    reducedTransparency: environment.reducedTransparency,
  };
  const webgl = wantsWebGL(request) && (lensLost === null || lensLost !== options.source);
  const renderer: GlassRenderer = webgl && lensLive ? 'webgl' : baseRenderer(request);
  const filtered = renderer === 'svg';
  // While the element is being resized the filter made for its old size would show the old rim
  // in the middle of the new box; the glass goes without refraction until new maps arrive.
  const fits =
    assets !== null &&
    Math.abs(assets.plan.displacement.width - live.width) < 0.5 &&
    Math.abs(assets.plan.displacement.height - live.height) < 0.5;
  // The text over a measured backdrop: its colour chosen through the tint of the body as it is
  // now, so that a new tint (prefers-contrast: more, a tintColor) chooses again without a new
  // reading, and the veil the colour the page set on it needs, if the page did.
  const tint = tintOpacity(options, environment);
  const shown = renderer === 'webgl' ? reading : undefined;
  const [ink, top] = useResolvedColours(host, shown?.light, tintNode, String(options.tintColor) + tint);
  const choice = shown && chooseText(shown.backdrop, tint, shown.light, undefined, top);
  const text = shown &&
    choice && {
      light: choice.light,
      halo: ink === undefined ? choice : chooseText(shown.backdrop, tint, undefined, ink, top),
    };
  // The plate under the text over a measured backdrop (plateVeil): the renderer draws it where it
  // found the text, in the colour opposite to it.
  const plate = text ? plateVeil(options, text.halo) : 0;
  const plateLight = text?.halo.light === true;
  const styles = surfaceStyles({
    options,
    environment,
    renderer,
    assets: assets
      ? {
          filterId: fits && !cut ? assets.filterId : undefined,
          lightUrl: assets.light.url,
          bandUrl: assets.band.url,
          stops: assets.stops,
          margin: assets.plan.displacement.margin,
          bezel: assets.plan.displacement.bezel,
        }
      : undefined,
    text,
    inline,
    strokeHalo: environment.mounted && strokesUnderShadow(),
  });

  const { mounted, dpr } = environment;
  useEffect(() => {
    if (host && mounted) addCoreStyles(host);
  }, [host, mounted]);
  const { width, height } = size;
  const { radius, shape, bezel, profile, ior, thickness, dispersion, quality } = options;
  const { frost, saturation, source, elasticity } = options;
  const [restX, restY] = lightVector(options.lightAngle);

  useEffect(() => {
    if (!host) return;
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = observeSize(host, (width, height) => {
      const commit = () =>
        setSize((last) => (last.width === width && last.height === height ? last : { width, height }));
      setLive((last) => (last.width === width && last.height === height ? last : { width, height }));
      clearTimeout(timer);
      if (settled) timer = setTimeout(commit, RESIZE_REST_MS);
      else commit();
      settled = true;
    });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [host]);

  useEffect(() => {
    if (host && filtered) return observeViewportCut(host, setCut);
  }, [host, filtered]);

  useEffect(() => {
    if (!host || !filtered || !isDevelopment()) return;
    for (let node = host.parentElement; node; node = node.parentElement) {
      const reason = backdropRoot(getComputedStyle(node));
      if (reason) {
        warnOnce(`ultra-real-liquid-glass: an ancestor has ${reason}: no refraction while it lasts.`);
        return;
      }
    }
  }, [host, filtered]);

  // `auto` builds the light SVG filter (lens.ts, filterQuality); WebGL keeps `quality`.
  const built = filtered ? filterQuality(quality) : quality;
  const plan = useMemo(
    () =>
      mounted && width > 0 && height > 0
        ? planLens(
            { radius, shape, bezel, profile, ior, thickness, dispersion, quality: built },
            width,
            height,
            dpr,
          )
        : null,
    [mounted, dpr, width, height, radius, shape, bezel, profile, ior, thickness, dispersion, built],
  );

  // The assets on screen stay until their replacement is ready and committed: `held` is the
  // newest set this glass owns, `stale` the ones the last commit stopped referencing.
  const held = useRef<GlassAssets | null>(null);
  const stale = useRef<GlassAssets[]>([]);
  useEffect(() => {
    if (!plan || !host) return;
    if (filtered) for (const message of planWarnings(plan, dispersion)) warnOnce(message);
    const root = host.getRootNode();
    let cancelled = false;
    loadGlassAssets(
      plan,
      filtered
        ? {
            root: root instanceof ShadowRoot ? root : document,
            dispersed: disperses(plan, built),
            soft: built !== 'low',
            frost,
          }
        : undefined,
    ).then(
      (next) => {
        if (cancelled) {
          next.release();
          return;
        }
        if (held.current) stale.current.push(held.current);
        held.current = next;
        setAssets(next);
      },
      // No canvas to draw a map with: the glass keeps what it has, at worst its plain body.
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [plan, host, filtered, built, frost, dispersion]);
  useEffect(() => {
    for (const old of stale.current.splice(0)) old.release();
  }, [assets]);
  useEffect(
    () => () => {
      held.current?.release();
      held.current = null;
      for (const old of stale.current.splice(0)) old.release();
    },
    [],
  );

  // A moving light writes the backgrounds of the two highlight layers directly, without a
  // render. `latest` holds what such a write needs and where the light rests, as committed.
  const latest = useRef<{ stops: LobeStop[]; restX: number; restY: number; tint: number; top: number }>({
    stops: [],
    restX,
    restY,
    tint,
    top,
  });
  useClientLayoutEffect(() => {
    latest.current = { stops: assets?.stops ?? [], restX, restY, tint, top };
  });
  const [writeLight] = useState(() => (x: number, y: number) => {
    const [line, band] = lightGradients(latest.current.stops, x, y);
    if (lineNode.current) {
      lineNode.current.style.backgroundImage = line;
      lineNode.current.style.setProperty('--glass-light-x', formatLight(x));
      lineNode.current.style.setProperty('--glass-light-y', formatLight(y));
    }
    if (bandNode.current) bandNode.current.style.backgroundImage = band;
  });
  const follows = options.lightFollowsPointer && mounted && !environment.reducedMotion;
  const lit = assets !== null && options.specular > 0;
  useEffect(() => {
    if (!follows || !host || !lit) return;
    const stop = followLight(host, writeLight, restX, restY);
    return () => {
      stop();
      // Back to rest as of now: when the light stops following in the same commit that
      // changes `lightAngle`, the commit has already written the new rest.
      writeLight(latest.current.restX, latest.current.restY);
    };
  }, [follows, host, lit, restX, restY, writeLight]);

  const reducedMotion = environment.reducedMotion;
  // The spring owns the element's `transform` and nothing else: a transform scales the
  // refraction with the element, so the maps and the filter stay as they are.
  useEffect(() => {
    if (host && mounted && elasticity > 0 && !reducedMotion) return attachGlassSpring(host, { elasticity });
  }, [host, mounted, elasticity, reducedMotion]);

  const lens = useRef<GlassLens | null>(null);
  const latestParams = useRef<GlassLensParams | null>(null);
  useEffect(() => {
    const params = plan && lensParams(plan, { dispersion, frost, saturation, quality }, dpr);
    latestParams.current = params;
    if (params) lens.current?.update(params);
  }, [plan, dispersion, frost, saturation, quality, dpr]);
  const measured = plan !== null;
  useEffect(() => {
    const element = sourceElement(source);
    if (!webgl || !measured || !host || !canvas || !element) return;
    let cancelled = false;
    loadGlassWebGL().then(
      ({ mountGlassLens }) => {
        const initial = latestParams.current;
        if (cancelled || !mountGlassLens || !initial) return;
        lens.current = mountGlassLens(
          {
            host,
            canvas,
            source: element,
            reportLuminance: (mean, range) => {
              host.style.setProperty(LUMINANCE, mean.toFixed(3));
              const backdrop = { mean, low: range?.low ?? mean, high: range?.high ?? mean, soft: range?.soft };
              const { tint, top } = latest.current;
              setReading((last) => ({ backdrop, light: chooseText(backdrop, tint, last?.light, undefined, top).light }));
            },
            lost: () => {
              if (cancelled) return;
              lens.current?.dispose();
              lens.current = null;
              setLensLost(source ?? null);
            },
          },
          initial,
        );
        setLensLive(lens.current !== null);
      },
      // The chunk did not load; the glass stays on the renderer it already has.
      () => undefined,
    );
    return () => {
      cancelled = true;
      lens.current?.dispose();
      lens.current = null;
      host.style.removeProperty(LUMINANCE);
      setReading(undefined);
      setLensLive(false);
    };
  }, [webgl, measured, host, canvas, source]);

  useEffect(() => {
    lens.current?.plate?.(plate, plateLight);
  }, [plate, plateLight, lensLive]);

  const lensLayer = (
    <span data-glass-lens="" style={styles.lens}>
      {webgl && <canvas ref={setCanvas} data-glass-canvas="" style={styles.canvas} />}
      {styles.tint && <span ref={setTintNode} data-glass-tint="" style={styles.tint} />}
      {styles.band && <span ref={bandNode} data-glass-band="" style={styles.band} />}
      {styles.light && <span ref={lineNode} data-glass-light="" style={styles.light} />}
    </span>
  );
  return {
    ref: attach,
    renderer,
    hostProps: { 'data-glass-renderer': renderer, style: styles.host },
    backdrop: (
      <span data-glass-backdrop="" aria-hidden="true" style={styles.backdrop}>
        {styles.clip ? <span style={styles.clip}>{lensLayer}</span> : lensLayer}
        {styles.frame && <span data-glass-frame="" style={styles.frame} />}
      </span>
    ),
  };
}
