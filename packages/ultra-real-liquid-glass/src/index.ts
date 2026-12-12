// Main entry, deliberately without 'use client': it stays a plain module in React Server
// Components, so what it exports directly can be read and spread there (`<Glass {...frosted} />`).
// Components and hooks come through ./client, which the build keeps as a separate file.
export * from './client';
export { clear, frosted, subtle, thick } from './core/presets';
export { GLASS_OPTION_DEFAULTS as GLASS_DEFAULTS } from './core/options';

export const VERSION = '0.0.0';
