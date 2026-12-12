import { vi } from 'vitest';

/**
 * Replaces `matchMedia` with one whose answers a test sets. `set` flips a query and notifies
 * its listeners, like a user changing a system preference with the page open.
 */
export function stubMatchMedia(initial: Record<string, boolean> = {}) {
  const matches = new Map(Object.entries(initial));
  const listeners = new Map<string, Set<() => void>>();

  vi.stubGlobal('matchMedia', (query: string) => ({
    media: query,
    get matches() {
      return matches.get(query) ?? false;
    },
    addEventListener(_type: string, listener: () => void) {
      if (!listeners.has(query)) listeners.set(query, new Set());
      listeners.get(query)?.add(listener);
    },
    removeEventListener(_type: string, listener: () => void) {
      listeners.get(query)?.delete(listener);
    },
  }));

  return {
    set(query: string, value: boolean) {
      matches.set(query, value);
      for (const listener of [...(listeners.get(query) ?? [])]) listener();
    },
    listenerCount: () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0),
  };
}

export const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
export const REDUCED_TRANSPARENCY = '(prefers-reduced-transparency: reduce)';
export const MORE_CONTRAST = '(prefers-contrast: more)';
export const DARK_SCHEME = '(prefers-color-scheme: dark)';
