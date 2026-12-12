import {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useInsertionEffect,
  useRef,
  useState,
  version,
} from 'react';
import type { AllHTMLAttributes, CSSProperties, ElementType, ForwardedRef, ReactNode } from 'react';
import { useGlassEnvironment } from '../core/environment';
import { lensParams, planLens } from '../core/lens';
import { observeSize } from '../core/observe';
import type { GlassOptions, ResolvedGlassOptions } from '../core/options';
import { GLASS_OPTION_DEFAULTS, mergeGlassOptions, resolveGlassOptions } from '../core/options';
import { GlassContext } from '../core/provider';
import { strokesUnderShadow } from '../core/renderer';
import type { BackdropLuminance, GlassStyle } from '../core/surface';
import { chooseText, isDark, plateVeil, surfaceStyles } from '../core/surface';
import { useGlass, useResolvedColours } from '../core/use-glass';
import type { BackdropReport, GlassLensParams } from '../core/webgl-seam';
import { attachGlassSpring } from '../spring/attach';
import { springMotion } from '../spring/motion';

const INK = '--glass-ink';
/** The mean luminance under a drop, as `<Glass>` publishes it (core/use-glass.tsx). */
const LUMINANCE = '--glass-backdrop-luminance';
export const ACCENT = 'var(--glass-accent,#2f9d62)';

/** The shapes of the components; the core clamps the radius to half the short side. */
export const PILL: GlassOptions = { radius: 999 };
export const PANEL: GlassOptions = { radius: 28 };
export const SIDEBAR: GlassOptions = { radius: 24 };

/**
 * Rules only a stylesheet can express: focus rings, the hit box of the native range thumb, and
 * the halo of the glass behind the text of the tabs and links of the components. UA styles of
 * buttons reset `color` and `text-shadow` but not the inherited stroke of the halo, which alone
 * reads as an outline; `all: unset` makes every inherited property inherit again. Layout sits in
 * `:where()`, so a class of the application overrides it.
 *
 * The focus ring is white over a dark inner ring: one of the two contrasts with any backdrop
 * (WCAG technique C40).
 */
const CSS =
  ':where([data-glass-ui]){color:var(--glass-text,var(--glass-ink));-webkit-tap-highlight-color:transparent}' +
  ':where([data-glass-item]){all:unset;box-sizing:border-box;cursor:pointer;text-align:center}' +
  ':where([data-glass-item],[data-glass-ui=button]):disabled{cursor:not-allowed;color:color-mix(in srgb,var(--glass-text,var(--glass-ink)) 45%,transparent)}' +
  ':where([data-glass-ui]) input:disabled{cursor:not-allowed}' +
  '[data-glass-focus]:focus-visible,input:focus-visible~[data-glass-ring]{outline:2px solid #fff;outline-offset:2px;box-shadow:0 0 0 2px #10131a}' +
  ':where([data-glass-ui=button]){display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:0 22px;border:0;background:none;font:inherit;font-weight:600;cursor:pointer}' +
  ':where([data-glass-ui=panel]){display:block;padding:20px}' +
  ':where([data-glass-ui=toggle]){display:inline-flex;align-items:center;gap:12px;cursor:pointer}' +
  ':where([data-glass-ui=switch]){position:relative;display:inline-block;flex:none;width:52px;height:32px}' +
  ':where([data-glass-ui=switch],[data-glass-ui=slider])>input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:inherit;-webkit-appearance:none;appearance:none}' +
  ':where([data-glass-ui=switch]>[data-glass-ring]){position:absolute;inset:0;border-radius:inherit;pointer-events:none}' +
  ':where([data-glass-knob]){position:absolute;top:3px;left:3px;width:26px;height:26px;pointer-events:none}' +
  // The colour of a switch that is on lies under its glass (z-index below the lens), so the rim
  // bends its edge; a dense or a high-contrast surface would hide it there, so it comes on top.
  ':where([data-glass-fill]){position:absolute;inset:3px;z-index:-2;border-radius:inherit;background:var(--glass-accent,#2f9d62);transition:opacity .18s;pointer-events:none}' +
  '@media (prefers-reduced-transparency:reduce),(prefers-contrast:more){:where([data-glass-fill]){z-index:0}}' +
  '@media (prefers-reduced-motion:reduce){:where([data-glass-fill]){transition:none}}' +
  // The thumb of the native input is as wide as the visible one, so both put a value at one place.
  '[data-glass-ui=slider]>input::-webkit-slider-thumb{-webkit-appearance:none;width:44px;height:28px}' +
  '[data-glass-ui=slider]>input::-moz-range-thumb{width:44px;height:28px;border:0}' +
  ':where([data-glass-ui=slider]){position:relative;display:block;min-width:120px;height:44px;cursor:pointer}' +
  // The track is a groove: a shade of the ink with its own inner shadow laid over the fill.
  ':where([data-glass-track]){position:absolute;left:0;right:0;top:19px;height:6px;border-radius:3px;overflow:hidden;background:color-mix(in srgb,var(--glass-ink) 16%,transparent)}' +
  ':where([data-glass-track])::after{content:"";position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 1px 1.5px rgb(0 0 0/.35),inset 0 -1px 0 rgb(255 255 255/.2)}' +
  ':where([data-glass-ui=thumb]){position:absolute;top:8px;width:44px;height:28px;pointer-events:none}' +
  ':where([data-glass-ui=tablist],[data-glass-ui=nav]>ul){position:relative;display:grid;padding:4px;margin:0;list-style:none}' +
  ':where([role=tab][data-glass-item]){position:relative;min-height:36px;padding:0 14px;border-radius:999px;font-weight:600}' +
  ':where([data-glass-ui=tabs]>[role=tabpanel]){padding:16px 4px}' +
  ':where([data-glass-ui=nav]){display:block}' +
  ':where([data-glass-ui=nav] [data-glass-item]){position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;width:100%;height:56px;border-radius:999px;font-size:11px;font-weight:600}' +
  ':where([data-glass-ui=nav][data-orientation=vertical] [data-glass-item]){flex-direction:row;justify-content:flex-start;gap:12px;height:44px;padding:0 16px;font-size:15px}' +
  ':where([data-glass-ui=nav] [aria-hidden]){display:flex}' +
  ':where([data-glass-ui=nav] svg){width:24px;height:24px}' +
  ':where([data-glass-ui=selection]){display:block;width:100%;height:100%}' +
  ':where([data-glass-group]){position:relative;isolation:isolate}' +
  // A dense surface leaves the knob, the thumb and the lens of the selection the colour of what
  // they lie on; an outline of the ink keeps them apart (WCAG 1.4.11, 3:1 for a state).
  '@media (prefers-reduced-transparency:reduce){:where([data-glass-ui=knob],[data-glass-ui=thumb],[data-glass-ui=selection]){outline:1.5px solid var(--glass-text,var(--glass-ink));outline-offset:-1.5px}}';

// React 19 hoists a <style> with `href` and `precedence` into the head once, in server renders
// too. React 18 leaves such a <style> where it is rendered: a copy of the sheet next to every
// component, which also changes the children of the user's element (`:first-child`, `* + *`,
// `space-y` matched it; review). Under React 18 the copies are therefore rendered only on the
// server and while hydrating, where the first paint needs the rules and the markup has to match;
// once mounted, the sheet is one element in the head, added before the commit that removes them.
// The attributes are not in the React 18 types. The rules go in as HTML: React 18 escapes the
// text of a <style> on the server (`>` as `&gt;`), the browser reads that text raw, and hydration
// then finds other text than the client renders (components-hydrate.dom.test.tsx, React 18).
const HOISTS = /* @__PURE__ */ parseInt(version) > 18;
const HOISTED = { href: 'ultra-real-liquid-glass', precedence: 'medium' } as Record<string, string>;
const RULES = { __html: CSS };
const adopted = /* @__PURE__ */ new WeakSet<Node>();

/** Adds the sheet to the head of the document or to a shadow root, once. */
function addSheet(root: Node | undefined): void {
  if (!root || adopted.has(root)) return;
  adopted.add(root);
  const sheet = document.createElement('style');
  sheet.setAttribute('data-glass-components', '');
  sheet.textContent = CSS;
  (root instanceof ShadowRoot ? root : document.head).prepend(sheet);
}

/** The stylesheet of the components, and a ref that copies it into a shadow root the head does not reach. */
export function useStyles(): [sheet: ReactNode, adopt: (element: Element | null) => void] {
  const { mounted } = useGlassEnvironment();
  const adopt = useCallback((element: Element | null) => {
    const root = element?.getRootNode();
    if (root instanceof ShadowRoot) addSheet(root);
  }, []);
  useInsertionEffect(() => {
    if (!HOISTS && mounted) addSheet(document);
  }, [mounted]);
  return [(HOISTS || !mounted) && <style {...HOISTED} dangerouslySetInnerHTML={RULES} />, adopt];
}

/** Every option of `<Glass>`: the ones with a fixed default and the ones that follow the size or the theme. */
const OPTION_NAMES = /* @__PURE__ */ new Set<string>([
  ...Object.keys(GLASS_OPTION_DEFAULTS),
  'bezel',
  'thickness',
  'tintColor',
  'source',
  'preset',
]);

export function splitOptions<P extends object>(props: P): [GlassOptions, Omit<P, keyof GlassOptions>] {
  const options: Record<string, unknown> = {};
  const rest: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(props)) (OPTION_NAMES.has(key) ? options : rest)[key] = value;
  return [options, rest as Omit<P, keyof GlassOptions>];
}

/** Colour of text on the glass by its theme; the halo of the core is drawn for exactly this. */
export function useInk(options: GlassOptions): GlassStyle {
  const dark = isDark(resolveGlassOptions(useContext(GlassContext), options), useGlassEnvironment());
  return { [INK]: dark ? '#fff' : '#10131a' };
}

export function assignRef<T>(ref: ForwardedRef<T> | undefined, value: T | null): void {
  if (typeof ref === 'function') ref(value);
  else if (ref) ref.current = value;
}

/**
 * Something that slides inside a component (the knob of a toggle, the lens of the selected
 * tab), on a spring from where it is to `target`. `place` turns the value and its velocity into
 * a transform. Under reduced motion it jumps.
 */
export function useSlide<E extends HTMLElement>(
  target: number,
  place: (value: number, velocity: number) => string,
): [ref: (element: E | null) => void, initial: string] {
  const { reducedMotion } = useGlassEnvironment();
  const [element, setElement] = useState<E | null>(null);
  const [initial] = useState(() => place(target, 0));
  const latest = useRef({ target, place });
  useEffect(() => {
    latest.current = { target, place };
  });
  const motion = useRef<ReturnType<typeof springMotion> | undefined>(undefined);
  useEffect(() => {
    if (!element) return;
    const slide = springMotion(
      element,
      (value, velocity) => {
        element.style.transform = latest.current.place(value, velocity);
      },
      latest.current.target,
    );
    motion.current = slide;
    return () => {
      slide.stop();
      motion.current = undefined;
    };
  }, [element]);
  useEffect(() => {
    motion.current?.to(target, !reducedMotion);
  }, [target, reducedMotion]);
  return [setElement, initial];
}

/** A drop of a `<GlassGroup>`: the group's canvas draws it while the group is live in WebGL. */
export interface GroupContextValue {
  live: boolean;
  set(host: HTMLElement, params: GlassLensParams | null): void;
  /** Hears what the group's canvas measures under this drop; returns the unsubscribe. */
  measure(host: HTMLElement, listener: LuminanceListener): () => void;
  /** The plate under the text of this drop, as `GlassLens.plate` (core/webgl-seam.ts). */
  plate(host: HTMLElement, veil: number, light: boolean): void;
}

/** A reading of the backdrop under a drop, as `reportLuminance` of the seam gives it. */
export type LuminanceListener = (luminance: number, range?: BackdropReport) => void;

export const GroupContext = /* @__PURE__ */ createContext<GroupContextValue | null>(null);

/**
 * Inside a live group the element is a drop: no lens, highlight or shadow of its own (the
 * group's canvas draws all three for the merged outline; a shadow per drop would lie across the
 * bridges as a seam), only its size and optics handed to the group, its text colour and the
 * plate under its text chosen as on a single glass, and the spring.
 */
function useDrop(group: GroupContextValue | null, own: GlassOptions) {
  const options = resolveGlassOptions(useContext(GlassContext), own);
  const environment = useGlassEnvironment();
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [size, setSize] = useState<[number, number] | null>(null);
  useEffect(() => {
    if (!group || !host) return;
    return observeSize(host, (width, height) =>
      setSize((last) => (last && last[0] === width && last[1] === height ? last : [width, height])),
    );
  }, [group, host]);
  const { radius, shape, bezel, profile, ior, thickness, dispersion, quality, frost, saturation, elasticity } = options;
  const { dpr, mounted, reducedMotion } = environment;
  useEffect(() => {
    if (!group || !host || !size) return;
    // A drop with no box (display: none) is no drop of the canvas until it has one again.
    if (!(size[0] > 0 && size[1] > 0)) return group.set(host, null);
    const plan = planLens({ radius, shape, bezel, profile, ior, thickness, dispersion, quality }, size[0], size[1], dpr);
    group.set(host, lensParams(plan, { dispersion, frost, saturation, quality }, dpr));
  }, [group, host, size, dpr, radius, shape, bezel, profile, ior, thickness, dispersion, quality, frost, saturation]);
  useEffect(() => {
    if (group && host) return () => group.set(host, null);
  }, [group, host]);
  // The text colour and the plate under the text from the backdrop under the drop, chosen as a
  // single glass chooses them (core/use-glass.tsx), for a colour the page set on the drop too.
  // The canvas of the group draws no tint of the body, hence 0.
  const [reading, setReading] = useState<{ backdrop: BackdropLuminance; light: boolean } | undefined>(undefined);
  useEffect(() => {
    if (!group || !host) return;
    const stop = group.measure(host, (mean, range) => {
      host.style.setProperty(LUMINANCE, mean.toFixed(3));
      const backdrop = { mean, low: range?.low ?? mean, high: range?.high ?? mean, soft: range?.soft };
      setReading((last) => ({ backdrop, light: chooseText(backdrop, 0, last?.light).light }));
    });
    return () => {
      stop();
      host.style.removeProperty(LUMINANCE);
      setReading(undefined);
    };
  }, [group, host]);
  const [ink] = useResolvedColours(host, reading?.light);
  const text = reading && {
    light: reading.light,
    halo: chooseText(reading.backdrop, 0, ink === undefined ? reading.light : undefined, ink),
  };
  const plate = text ? plateVeil(options, text.halo) : 0;
  const plateLight = text?.halo.light === true;
  useEffect(() => {
    if (group && host) group.plate(host, plate, plateLight);
  }, [group, host, plate, plateLight]);
  // The group's canvas reads the rectangle of every drop on each frame something moves, so the
  // transform of the spring reshapes the merged outline.
  useEffect(() => {
    if (group && host && mounted && elasticity > 0 && !reducedMotion) return attachGlassSpring(host, { elasticity });
  }, [group, host, mounted, elasticity, reducedMotion]);
  if (!group) return undefined;
  const style = surfaceStyles({ options, environment, renderer: 'webgl', text, strokeHalo: mounted && strokesUnderShadow() });
  return { ref: setHost, style: style.host };
}

/** The options a `Surface` with these `defaults` and these props ends up with. */
export function useSurfaceOptions(defaults: GlassOptions, given: GlassOptions): ResolvedGlassOptions {
  const context = useContext(GlassContext);
  return resolveGlassOptions(context, { ...defaults, ...mergeGlassOptions(context, given) });
}

/** A part that only shows a state, dimmed with its control: a grey lens with a faint highlight. */
export const DIM: GlassOptions = { tint: 0.3, tintColor: '#8b9099', specular: 0.3, elevation: 0 };

type SurfaceProps = GlassOptions &
  Omit<AllHTMLAttributes<HTMLElement>, keyof GlassOptions | 'as' | 'style'> & {
    as?: ElementType;
    /** Which part of which component this is, for the stylesheet. */
    ui: string;
    /** Options of the component's own look, below the provider, the preset and the props. */
    defaults?: GlassOptions;
    style?: CSSProperties;
    /** A drop of the `<GlassGroup>` around it, if there is one: buttons and panels are, parts of controls are not. */
    drop?: boolean;
    /**
     * Glass over another part of its own component: the knob over the track, the thumb over the
     * groove, the lens of the selection over its bar. No texture holds what lies under it, so it
     * bends the page itself and never takes the WebGL renderer; over a `source` it would show the
     * picture through the track as through a hole.
     */
    inner?: boolean;
  };

/**
 * The glass element of every component: `<Glass>` with the stylesheet, the text colour of the
 * theme, and membership of a `<GlassGroup>`. Switching between a lens of its own and a drop of
 * a group keeps the same element and children, so focus and state survive it.
 */
export const Surface = /* @__PURE__ */ forwardRef<HTMLElement, SurfaceProps>(function Surface(
  { as: Tag = 'div', ui, defaults, style, drop: member, inner, children, ...props },
  forwarded,
) {
  const [given, attributes] = splitOptions(props);
  // A component's default fills in only what neither the provider, nor the preset, nor a prop set.
  const merged: GlassOptions = { ...defaults, ...mergeGlassOptions(useContext(GlassContext), given) };
  const options: GlassOptions = inner
    ? { ...merged, renderer: merged.renderer === 'fallback' ? 'fallback' : 'svg' }
    : merged;
  const group = useContext(GroupContext);
  const glass = useGlass(options);
  const drop = useDrop(member && group?.live ? group : null, options);
  const ink = useInk(options);
  const [sheet, adopt] = useStyles();
  const attach = drop ? drop.ref : glass.ref;
  const ref = useCallback(
    (element: HTMLElement | null) => {
      attach(element);
      adopt(element);
      assignRef(forwarded, element);
    },
    [attach, adopt, forwarded],
  );
  return (
    <>
      {sheet}
      <Tag
        {...attributes}
        data-glass-ui={ui}
        data-glass-renderer={drop ? 'webgl' : glass.renderer}
        ref={ref}
        style={{ ...(drop ? drop.style : glass.hostProps.style), ...ink, ...style }}
      >
        {!drop && glass.backdrop}
        {/* Only the outermost glass of a group is a drop; glass inside it keeps a lens of its own. */}
        <GroupContext.Provider value={null}>{children}</GroupContext.Provider>
      </Tag>
    </>
  );
});
