import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { URL, fileURLToPath } from 'node:url';
import { stdout } from 'node:process';
import { build } from 'vite';
import react from '@vitejs/plugin-react';

const app = new URL('../', import.meta.url);
const result = await build({
  root: fileURLToPath(app),
  configFile: false,
  publicDir: false,
  plugins: [react()],
  build: {
    write: false,
    modulePreload: false,
    cssCodeSplit: false,
    assetsInlineLimit: () => true,
    rollupOptions: {
      input: fileURLToPath(new URL('src/main.tsx', app)),
      output: { inlineDynamicImports: true },
    },
  },
});

const files = result.output;
const entry = files.find(file => file.type === 'chunk' && file.isEntry);
const css = files.find(file => file.type === 'asset' && file.fileName.endsWith('.css'));
if (!entry || !css || files.length !== 2) {
  throw new Error('Standalone build must contain exactly one script and one stylesheet');
}
const icon = await readFile(new URL('public/favicon.svg', app), 'utf8');
const html = `<!doctype html>
<html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(icon)}">
<title>Ultra Real Liquid Glass · песочница</title>
<style>${String(css.source).replace(/<\/style/gi, '<\\/style')}</style></head>
<body><div id="root"></div><script type="module">${entry.code.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
await mkdir(new URL('dist/', app), { recursive: true });
await writeFile(new URL('dist/standalone.html', app), html);
stdout.write('apps/playground/dist/standalone.html\n');
