import { forwardRef, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { HTMLAttributes, ReactNode } from 'react';
import { useGlassEnvironment } from '../core/environment';
import type { GlassOptions } from '../core/options';
import { resolveGlassOptions } from '../core/options';
import { followLight, lightVector } from '../core/pointer-light';
import { GlassContext, GlassProvider } from '../core/provider';
import { wantsWebGL } from '../core/renderer';
import { isDark } from '../core/surface';
import type {
  BackdropReport,
  GlassGroupLens,
  GlassGroupMember,
  GlassGroupShadow,
  GlassLensParams,
  GlassSource,
} from '../core/webgl-seam';
import { loadGlassWebGL, sourceElement } from '../core/webgl-seam';
import type { GroupContextValue, LuminanceListener } from './shared';
import { GroupContext, assignRef, splitOptions, useStyles } from './shared';

export type GlassGroupProps = GlassOptions &
  Omit<HTMLAttributes<HTMLDivElement>, keyof GlassOptions> & {
    /** Reach of the merge in CSS px: drops closer than this flow into one outline. */
    smoothness?: number;
  };

/** `lightAngle` of the unit vector from the glass towards the light (x right, y down). */
const angleOf = (x: number, y: number): number => (Math.atan2(x, -y) * 180) / Math.PI;

/**
 * The outer shadow of the drops, the one the core gives a single glass at this elevation
 * (core/surface.ts: `0 12px 30px -8px`, 0.12, 0.25 dark), so that a button keeps its shadow as
 * it joins a group; the canvas draws it under the merged outline (webgl/glsl.ts). It was a CSS
 * drop-shadow of the canvas, which blurs the whole canvas layer, often the whole screen, on every
 * frame the drops move; then a shadow of its own, half again as dark and shorter (review).
 */
function mergedShadow(elevation: number, dark: boolean): GlassGroupShadow | undefined {
  if (!(elevation > 0)) return undefined;
  return { offset: 12 * elevation, blur: 30 * elevation, spread: 8 * elevation, opacity: dark ? 0.25 : 0.12 };
}

/**
 * The group's `source` is the group's own: the drops are drawn by its canvas, and anything else
 * inside lies over the drops or over that canvas, which no texture holds, so it bends the page.
 * Until the canvas is live, and for good where it cannot be, each drop is glass of its own on the
 * SVG or the fallback renderer; given the texture, each would ask for a WebGL context of its own,
 * and Chromium takes the oldest away past 16, the group's.
 */
function WithoutSource({ children }: { children: ReactNode }) {
  const options = useContext(GlassContext);
  const value = useMemo(() => {
    if (!options || options.source === undefined) return options;
    const rest: GlassOptions = { ...options };
    delete rest.source;
    return rest;
  }, [options]);
  return <GlassContext.Provider value={value}>{children}</GlassContext.Provider>;
}

/**
 * Glass drops that merge as they come close, like liquid: `GlassButton`s and `GlassPanel`s
 * inside share one WebGL canvas that draws the smooth-min union of their outlines, its highlight
 * (following the mouse or the finger, as on a single glass) and its shadow.
 * That needs the backdrop as a texture (`source`) and the WebGL module; then the drops carry no
 * lens of their own, only their place, optics and spring. One canvas is one WebGL context
 * however many drops there are. The canvas covers the group's box and reaches past it as far as
 * the merged outline and the shadow do where the drops come near the edge, so the group may be
 * just the row of its drops; an ancestor with `overflow: hidden` still cuts it.
 *
 * Without them (a DOM backdrop, no WebGL2, the module not loaded) nothing merges: each drop is
 * ordinary glass with its own lens, on the SVG or the fallback renderer. The SVG renderer bends
 * the live page through a displacement map made for one rounded rectangle, and a bridge between
 * two drops would be a third lens with a rim of its own, which reads as a blob glued between
 * them rather than as liquid.
 *
 * The glass options given here are defaults for the drops; the parts of other controls inside
 * (a switch, a slider, tabs) stay glass of their own.
 */
export const GlassGroup = /* @__PURE__ */ forwardRef<HTMLDivElement, GlassGroupProps>(function GlassGroup(
  { smoothness = 24, children, ...props },
  forwarded,
) {
  const [options, attributes] = splitOptions(props);
  const resolved = resolveGlassOptions(useContext(GlassContext), options);
  const environment = useGlassEnvironment();
  const [sheet, adopt] = useStyles();
  const { lightAngle, specular, source, elevation, lightFollowsPointer } = resolved;
  // The module was asked for this source and could not draw it: not asked again.
  const [failed, setFailed] = useState<GlassSource | null>(null);
  // Under prefers-contrast: more the drops stay apart, each glass of its own with the raised tint
  // and the border of the contrast mode: the canvas draws neither, and the drops of a live group
  // lost even the halo of their text there (review).
  const webgl =
    wantsWebGL({
      requested: resolved.renderer,
      hasSource: source !== undefined,
      mounted: environment.mounted,
      reducedTransparency: environment.reducedTransparency,
    }) &&
    !environment.moreContrast &&
    failed !== source;
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const [live, setLive] = useState(false);
  const lens = useRef<GlassGroupLens | null>(null);
  const drops = useRef(new Map<HTMLElement, GlassLensParams>());
  const listeners = useRef(new Map<HTMLElement, LuminanceListener>());
  // One array per change of the drops: a write of the light hands the module the same one.
  const list = useRef<GlassGroupMember[]>([]);
  const dark = isDark(resolved, environment);
  const look = useRef({ smoothness, lightAngle, specular, shadow: mergedShadow(elevation, dark) });
  /** Where the light of the merged outline is while it follows the pointer. */
  const light = useRef<number | null>(null);

  const [update] = useState(() => () => lens.current?.update(list.current, look.current));
  const value = useMemo<GroupContextValue>(
    () => ({
      live,
      set(host, params) {
        if (params) drops.current.set(host, params);
        else drops.current.delete(host);
        list.current = [...drops.current].map(([element, optics]) => ({ host: element, params: optics }));
        update();
      },
      measure(host, listener) {
        listeners.current.set(host, listener);
        return () => {
          if (listeners.current.get(host) === listener) listeners.current.delete(host);
        };
      },
      plate(host, veil, light) {
        lens.current?.plate?.(host, veil, light);
      },
    }),
    [live, update],
  );

  useEffect(() => {
    look.current = { smoothness, lightAngle: light.current ?? lightAngle, specular, shadow: mergedShadow(elevation, dark) };
    update();
  }, [smoothness, lightAngle, specular, elevation, dark, update]);

  useEffect(() => {
    if (!webgl || !container || !canvas) return;
    const element = sourceElement(source);
    const fail = () => setFailed(source ?? null);
    if (!element) {
      fail();
      return;
    }
    let cancelled = false;
    loadGlassWebGL().then(
      ({ mountGlassGroup }) => {
        if (cancelled) return;
        const lost = () => {
          if (cancelled) return;
          lens.current?.dispose();
          lens.current = null;
          setLive(false);
          fail();
        };
        const reportLuminance = (member: HTMLElement, mean: number, range?: BackdropReport) =>
          listeners.current.get(member)?.(mean, range);
        lens.current =
          mountGlassGroup?.({ container, canvas, source: element, ...look.current, lost, reportLuminance }, list.current) ?? null;
        setLive(lens.current !== null);
        if (!lens.current) fail();
      },
      // The chunk did not load: the drops become glass of their own.
      () => {
        if (!cancelled) fail();
      },
    );
    return () => {
      cancelled = true;
      lens.current?.dispose();
      lens.current = null;
      setLive(false);
    };
  }, [webgl, container, canvas, source]);

  // The light of the merged outline lives as it does on a single glass: it turns towards the
  // mouse or the finger.
  const follows = live && lightFollowsPointer && environment.mounted && !environment.reducedMotion;
  useEffect(() => {
    if (!follows || !container) return;
    const [restX, restY] = lightVector(lightAngle);
    const stop = followLight(
      container,
      (x, y) => {
        light.current = angleOf(x, y);
        look.current = { ...look.current, lightAngle: light.current };
        update();
      },
      restX,
      restY,
    );
    return () => {
      stop();
      light.current = null;
      look.current = { ...look.current, lightAngle };
      update();
    };
  }, [follows, container, lightAngle, update]);

  const ref = useCallback(
    (element: HTMLDivElement | null) => {
      setContainer(element);
      adopt(element);
      assignRef(forwarded, element);
    },
    [adopt, forwarded, setContainer],
  );
  return (
    <>
      {sheet}
      <div ref={ref} data-glass-group={live ? 'webgl' : ''} {...attributes}>
        {webgl && (
          <canvas
            ref={setCanvas}
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              zIndex: -1,
              pointerEvents: 'none',
            }}
          />
        )}
        <GlassProvider {...options}>
          <WithoutSource>
            <GroupContext.Provider value={value}>{children}</GroupContext.Provider>
          </WithoutSource>
        </GlassProvider>
      </div>
    </>
  );
});
