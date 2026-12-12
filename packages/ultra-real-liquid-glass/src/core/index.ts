// Core entry: <Glass>, <GlassProvider>, useGlass and their types.
//
// This file is re-exported through the 'use client' boundary, which carries components, hooks
// and types only. Values meant for consumers (presets, defaults) are exported from src/index.ts,
// and the rest of the core is imported inside the library from its own modules.
export { Glass } from './glass';
export type { GlassProps } from './glass';
export { GlassProvider } from './provider';
export type { GlassProviderProps } from './provider';
export { useGlass } from './use-glass';
export type { UseGlassResult } from './use-glass';
export type { GlassOptions, GlassPreset, GlassTheme, ResolvedGlassOptions } from './options';
export type { GlassRenderer } from './renderer';
export type { GlassStyle } from './surface';
export type { GlassProfile, GlassShape } from './math/index';
export type { GlassQuality } from './maps/index';
export type {
  GlassGroupLens,
  GlassGroupShadow,
  GlassGroupMember,
  GlassGroupTarget,
  GlassLens,
  GlassLensParams,
  GlassLensTarget,
  GlassSource,
  GlassSourceElement,
  GlassWebGLModule,
} from './webgl-seam';
