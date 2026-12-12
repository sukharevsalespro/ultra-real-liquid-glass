import { createRequire } from 'node:module';
import { join } from 'node:path';
import { version as reactVersion } from 'react';
import { renderToString, version as reactDomVersion } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

// The suite runs twice: from this package against the workspace React, and from compat/react-18,
// whose Vitest config aliases `react` and `react-dom` to React 18. Whatever is installed for the
// package that started the run is what the tests must import; the comparison catches an alias
// that silently stopped applying.
const installed = createRequire(join(process.cwd(), 'package.json'));

describe('Node test environment', () => {
  it('has no DOM globals, like a server render', () => {
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');
  });

  it('renders JSX to an HTML string', () => {
    expect(renderToString(<output data-probe="ssr">probe</output>)).toBe(
      '<output data-probe="ssr">probe</output>',
    );
  });

  it('imports the React installed for the package that started the run', () => {
    expect(reactVersion).toBe(installed('react/package.json').version);
    expect(reactDomVersion).toBe(installed('react-dom/package.json').version);
  });
});
