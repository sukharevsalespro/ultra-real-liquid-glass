import { createContext, useContext, useState } from 'react';
import type { ReactNode } from 'react';
import type { GlassOptions } from './options';
import { mergeGlassOptions } from './options';

export const GlassContext = /* @__PURE__ */ createContext<GlassOptions | undefined>(undefined);

export interface GlassProviderProps extends GlassOptions {
  children?: ReactNode;
}

function sameOptions(a: GlassOptions, b: GlassOptions): boolean {
  const keys = Object.keys(a) as (keyof GlassOptions)[];
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

/**
 * Defaults for every glass below it: light, quality, renderer, theme, or any other option.
 * Providers nest, the inner one overriding the outer option by option.
 */
export function GlassProvider({ children, ...options }: GlassProviderProps) {
  const merged = mergeGlassOptions(useContext(GlassContext), options);
  // The props arrive as a new object on every render. The context value changes only when an
  // option does, so a re-render of the provider alone does not re-render every glass.
  const [value, setValue] = useState(merged);
  if (!sameOptions(value, merged)) setValue(merged);

  return <GlassContext.Provider value={value}>{children}</GlassContext.Provider>;
}
