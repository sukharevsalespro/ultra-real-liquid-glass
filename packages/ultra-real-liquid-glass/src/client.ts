'use client';

// The client boundary of the main entry: everything that needs hooks, context or the DOM is
// exported from here. In a React Server Component these exports are client references, which
// can be rendered or passed on but not read or spread. Values meant to be read on the server
// (presets, VERSION) are exported from ./index instead.
export * from './core/index';
export { useGlassSpring } from './spring/index';
export type { SpringConfig, UseGlassSpringOptions } from './spring/index';
export * from './components/index';
