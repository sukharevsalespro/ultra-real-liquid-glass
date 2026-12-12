import { fileURLToPath } from 'node:url';
import { defineConfig } from 'tsup';

const mainEntry = fileURLToPath(new URL('./src/index.ts', import.meta.url));

export default defineConfig({
  entry: { index: 'src/index.ts', client: 'src/client.ts', webgl: 'src/webgl.ts', tuner: 'src/tuner.tsx', 'demo-board': 'src/demo-board.tsx' },
  format: 'esm',
  target: 'es2022',
  platform: 'browser',
  dts: true,
  splitting: true,
  sourcemap: true,
  clean: true,
  esbuildOptions(options) {
    // With platform 'browser' esbuild replaces process.env.NODE_ENV while bundling the library,
    // which baked `if (false)` into dist and kept development warnings in production builds of
    // applications. Defined as itself, the expression reaches the application's bundler intact.
    options.define = { ...options.define, 'process.env.NODE_ENV': 'process.env.NODE_ENV' };
  },
  esbuildPlugins: [
    {
      // src/index.ts is a plain module and src/client.ts is the 'use client' boundary. Bundled
      // together, dist/index.js would import the shared chunks directly and bypass the boundary,
      // so this one import stays external and dist/index.js re-exports dist/client.js.
      // esbuild keeps a directive only in the output of an entry file, which is enough: chunks
      // are reached through the entries, never imported by a consumer.
      name: 'client-boundary',
      setup(build) {
        build.onResolve({ filter: /^\.\/client$/ }, ({ importer }) =>
          importer === mainEntry ? { path: './client.js', external: true } : undefined,
        );
      },
    },
  ],
});
