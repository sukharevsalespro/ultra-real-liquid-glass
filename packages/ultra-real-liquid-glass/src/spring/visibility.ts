type Listener = (visible: boolean) => void;

const watched = /* @__PURE__ */ new Map<Element, { visible: boolean; listeners: Set<Listener> }>();
let observer: IntersectionObserver | undefined;

/**
 * Reports whether an element is in the viewport, so that motion off screen is skipped. Several
 * listeners may watch one element; a new one hears the last known answer at once. Without
 * IntersectionObserver everything counts as visible.
 */
export function watchVisibility(element: Element, listener: Listener): () => void {
  if (typeof IntersectionObserver === 'undefined') return () => undefined;
  observer ??= new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      const entry = watched.get(target);
      if (!entry) continue;
      entry.visible = isIntersecting;
      for (const each of [...entry.listeners]) each(isIntersecting);
    }
  });
  let entry = watched.get(element);
  if (!entry) {
    watched.set(element, (entry = { visible: true, listeners: new Set() }));
    observer.observe(element);
  } else if (!entry.visible) {
    listener(false);
  }
  const { listeners } = entry;
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && watched.get(element)?.listeners === listeners) {
      watched.delete(element);
      observer?.unobserve(element);
    }
  };
}
