import { createRequire } from 'node:module';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import { useEffect, useRef, version as reactVersion } from 'react';
import { version as reactDomVersion } from 'react-dom';
import { describe, expect, it } from 'vitest';

// Same check as in node-environment.test.tsx, for the project that renders into a DOM.
const installed = createRequire(join(process.cwd(), 'package.json'));

function EffectProbe() {
  const ref = useRef<HTMLOutputElement>(null);

  useEffect(() => {
    if (ref.current) ref.current.dataset.mounted = 'true';
  }, []);

  return <output ref={ref}>probe</output>;
}

describe('DOM test environment', () => {
  it('renders React trees and runs their effects', () => {
    render(<EffectProbe />);

    expect(screen.getByText('probe').dataset.mounted).toBe('true');
  });

  it('provides the observer and media-query APIs the library relies on', () => {
    expect(typeof ResizeObserver).toBe('function');
    expect(typeof IntersectionObserver).toBe('function');
    expect(typeof window.matchMedia).toBe('function');
  });

  it('imports the React installed for the package that started the run', () => {
    expect(reactVersion).toBe(installed('react/package.json').version);
    expect(reactDomVersion).toBe(installed('react-dom/package.json').version);
  });
});
