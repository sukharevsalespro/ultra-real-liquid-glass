import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const librarySource = (file: string) =>
  fileURLToPath(new URL(`../../packages/ultra-real-liquid-glass/src/${file}`, import.meta.url));

export default defineConfig(({ command, isPreview }) => ({
  plugins: [react()],
  resolve: {
    // The dev server reads the library sources, so it needs no prior build and hot-reloads them.
    // Production builds go through the package "exports" map, like a real consumer.
    alias:
      command === 'serve' && !isPreview
        ? [
            { find: /^ultra-real-liquid-glass\/demo-board$/, replacement: librarySource('demo-board.tsx') },
            { find: /^ultra-real-liquid-glass$/, replacement: librarySource('index.ts') },
            { find: /^ultra-real-liquid-glass\/webgl$/, replacement: librarySource('webgl.ts') },
          ]
        : [],
  },
}));
