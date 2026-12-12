import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as client from './client';
import * as main from './index';

describe('package entries', () => {
  it('reports the version declared in package.json', () => {
    const manifest = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    ) as { version: string };

    expect(main.VERSION).toBe(manifest.version);
  });

  it('keeps the WebGL module out of the main entry', async () => {
    const webglExports = Object.keys(await import('./webgl'));

    expect(webglExports.length).toBeGreaterThan(0);
    for (const name of webglExports) {
      expect(main).not.toHaveProperty(name);
    }
  });

  // An export of ./client is a client reference in a React Server Component: it can be rendered
  // or passed on, but spreading it there passes no props and raises no error. Presets and other
  // plain values therefore have to be exported from ./index directly.
  it('exports only components and hooks through the client boundary', () => {
    const componentOrHook = /^(?:use)?[A-Z][a-z]/;

    expect(Object.keys(client).filter((name) => !componentOrHook.test(name))).toEqual([]);
  });
});
