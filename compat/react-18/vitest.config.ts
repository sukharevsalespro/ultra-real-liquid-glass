import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'vitest/config';
import libraryConfig from '../../packages/ultra-real-liquid-glass/vitest.config.ts';

const fromHere = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// Runs the library's own unit tests against React 18: the test files stay where they are, and
// `react`, `react-dom` and the testing library (its copy bound to React 18) resolve from here.
// The environment tests of the library fail the run if these aliases stop applying.
export default mergeConfig(
  libraryConfig,
  defineConfig({
    root: fromHere('../../packages/ultra-real-liquid-glass'),
    resolve: {
      alias: [
        {
          find: /^(react|react-dom|@testing-library\/react)(?=\/|$)/,
          replacement: fromHere('./node_modules/$1'),
        },
      ],
    },
  }),
);
