import { useSyncExternalStore } from 'react';

export interface GlassEnvironment {
  /** False on the server and while hydrating: nothing about the browser is known yet. */
  mounted: boolean;
  reducedMotion: boolean;
  reducedTransparency: boolean;
  moreContrast: boolean;
  darkScheme: boolean;
  dpr: number;
}

const SERVER: GlassEnvironment = {
  mounted: false,
  reducedMotion: false,
  reducedTransparency: false,
  moreContrast: false,
  darkScheme: false,
  dpr: 1,
};

const QUERIES = {
  reducedMotion: '(prefers-reduced-motion: reduce)',
  reducedTransparency: '(prefers-reduced-transparency: reduce)',
  moreContrast: '(prefers-contrast: more)',
  darkScheme: '(prefers-color-scheme: dark)',
} as const;

const listeners = /* @__PURE__ */ new Set<() => void>();
let current: GlassEnvironment | undefined;
let detach: (() => void) | undefined;

function read(): GlassEnvironment {
  return {
    mounted: true,
    reducedMotion: matchMedia(QUERIES.reducedMotion).matches,
    reducedTransparency: matchMedia(QUERIES.reducedTransparency).matches,
    moreContrast: matchMedia(QUERIES.moreContrast).matches,
    darkScheme: matchMedia(QUERIES.darkScheme).matches,
    dpr: window.devicePixelRatio || 1,
  };
}

function refresh(): void {
  const next = read();
  const keys = Object.keys(next) as (keyof GlassEnvironment)[];
  if (current && keys.every((key) => next[key] === current?.[key])) return;
  current = next;
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!detach) {
    const lists = Object.values(QUERIES).map((query) => matchMedia(query));
    for (const list of lists) list.addEventListener('change', refresh);
    // Page zoom and a move to another screen change devicePixelRatio, and both resize the
    // viewport in CSS px.
    window.addEventListener('resize', refresh);
    detach = () => {
      for (const list of lists) list.removeEventListener('change', refresh);
      window.removeEventListener('resize', refresh);
    };
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      detach?.();
      detach = undefined;
      current = undefined;
    }
  };
}

const getSnapshot = (): GlassEnvironment => (current ??= read());
const getServerSnapshot = (): GlassEnvironment => SERVER;

/**
 * User preferences and the pixel ratio, read after mount. The server render and the hydration
 * render both see the neutral {@link SERVER} value, so their markup is identical; React then
 * re-renders with the real one before the browser paints.
 */
export function useGlassEnvironment(): GlassEnvironment {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
