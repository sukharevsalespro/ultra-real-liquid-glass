type SizeListener = (width: number, height: number) => void;
type VisibilityListener = (visible: boolean) => void;
type CutListener = (cut: boolean) => void;

// Several parts of the library watch the same element (the glass, its spring, a group), so each
// element keeps a set of listeners and is unobserved when the last one leaves.
const sizeListeners = /* @__PURE__ */ new WeakMap<Element, Set<SizeListener>>();
const visibilityListeners = /* @__PURE__ */ new WeakMap<Element, Set<VisibilityListener>>();

function subscribe<L>(map: WeakMap<Element, Set<L>>, element: Element, listener: L): boolean {
  let set = map.get(element);
  const first = set === undefined;
  if (!set) map.set(element, (set = new Set()));
  set.add(listener);
  return first;
}

function unsubscribe<L>(map: WeakMap<Element, Set<L>>, element: Element, listener: L): boolean {
  const set = map.get(element);
  set?.delete(listener);
  if (set && set.size > 0) return false;
  map.delete(element);
  return true;
}
let sizes: ResizeObserver | undefined;
let visibility: IntersectionObserver | undefined;

/**
 * Reports the border box of an element in CSS px, first right after the call and then on every
 * change. One observer serves every element. The size is the layout size: a transform on the
 * element (a spring) does not change it.
 */
export function observeSize(element: HTMLElement, listener: SizeListener): () => void {
  sizes ??= new ResizeObserver((entries) => {
    for (const { target, borderBoxSize } of entries) {
      const box = borderBoxSize?.[0];
      const host = target as HTMLElement;
      let width = host.offsetWidth;
      let height = host.offsetHeight;
      if (box) {
        // The box is reported along the writing direction, which is vertical for some scripts.
        const vertical = getComputedStyle(host).writingMode.startsWith('vertical');
        width = vertical ? box.blockSize : box.inlineSize;
        height = vertical ? box.inlineSize : box.blockSize;
      }
      sizeListeners.get(target)?.forEach((listener) => listener(width, height));
    }
  });
  if (subscribe(sizeListeners, element, listener)) {
    sizes.observe(element, { box: 'border-box' });
  } else {
    // Already observed: the observer will not report again until a change, so report now.
    listener(element.offsetWidth, element.offsetHeight);
  }
  return () => {
    if (unsubscribe(sizeListeners, element, listener)) sizes?.unobserve(element);
  };
}

/**
 * Reports whether an element is in or near the viewport. Until the first report it should be
 * taken as visible.
 */
export function observeVisibility(element: Element, listener: VisibilityListener): () => void {
  visibility ??= new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        visibilityListeners.get(target)?.forEach((listener) => listener(isIntersecting));
      }
    },
    { rootMargin: '64px' },
  );
  if (subscribe(visibilityListeners, element, listener)) visibility.observe(element);
  return () => {
    if (unsubscribe(visibilityListeners, element, listener)) visibility?.unobserve(element);
  };
}

const cutWatchers = /* @__PURE__ */ new Map<Element, { listener: CutListener; cut: boolean }>();

function reportCuts(): void {
  const viewport = window.visualViewport;
  const zoomed = viewport !== null && Math.abs(viewport.scale - 1) >= 0.01;
  for (const [element, watcher] of cutWatchers) {
    let cut = false;
    if (zoomed) {
      const { top, left } = element.getBoundingClientRect();
      cut = top < viewport.offsetTop - 0.5 || left < viewport.offsetLeft - 0.5;
    }
    if (cut !== watcher.cut) {
      watcher.cut = cut;
      watcher.listener(cut);
    }
  }
}

/**
 * Reports whether the page is pinch-zoomed with the element cut by the top or the left edge of
 * what is on screen. Chromium 159 then hands a backdrop filter with url() the wrong part of the
 * backdrop: the middle of such a glass shows the page shifted by up to 32 px, and a deeper cut
 * loses the lens altogether (review, real device scale 1–3 with pinch ×2). Unzoomed, cut by a
 * scrolling container, or cut by the bottom or right edge, the glass is fine.
 */
export function observeViewportCut(element: Element, listener: CutListener): () => void {
  const viewport = window.visualViewport;
  if (!viewport) return () => undefined;
  if (cutWatchers.size === 0) {
    viewport.addEventListener('resize', reportCuts);
    viewport.addEventListener('scroll', reportCuts);
    window.addEventListener('scroll', reportCuts, { passive: true, capture: true });
  }
  cutWatchers.set(element, { listener, cut: false });
  reportCuts();
  return () => {
    cutWatchers.delete(element);
    if (cutWatchers.size > 0) return;
    viewport.removeEventListener('resize', reportCuts);
    viewport.removeEventListener('scroll', reportCuts);
    window.removeEventListener('scroll', reportCuts, { capture: true });
  };
}
