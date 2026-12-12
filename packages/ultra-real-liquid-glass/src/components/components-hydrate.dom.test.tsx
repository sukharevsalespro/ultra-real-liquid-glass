import { act, fireEvent, render, screen } from '@testing-library/react';
import { version } from 'react';
import type { ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Maps from '../core/maps/index';
import { GlassProvider } from '../core/provider';
import { GlassButton, GlassGroup, GlassNav, GlassPanel, GlassSlider, GlassTabs, GlassToggle } from './index';

// Every component through a server render and hydration, as in a framework: with React 19 the
// stylesheet goes to the head, with React 18 (compat/react-18 runs this file too) a copy of it
// stands next to each component in the server markup and has to hydrate as it is; once mounted,
// the copies give way to one sheet in the head.

vi.mock('../core/observe', () => ({
  observeSize: (_element: Element, listener: (width: number, height: number) => void) => {
    listener(200, 44);
    return () => undefined;
  },
  observeVisibility: () => () => undefined,
  observeViewportCut: () => () => undefined,
}));

vi.mock('../core/maps/index', async (original) => ({
  ...(await original<typeof Maps>()),
  acquireGlassMap: vi.fn(async (spec: { kind: string }) => ({ url: `blob:test/${spec.kind}`, width: 1, height: 1 })),
  releaseGlassMap: vi.fn(),
}));

afterEach(() => {
  vi.restoreAllMocks();
});

function Everything() {
  return (
    <GlassProvider lightAngle={-30} theme="dark">
      <GlassTabs
        aria-label="Period"
        tabs={[
          { value: 'day', label: 'Day', content: 'Today' },
          { value: 'week', label: 'Week', content: 'This week' },
        ]}
        defaultValue="week"
      />
      <GlassPanel as="section" aria-label="Settings">
        <GlassToggle defaultChecked>Light</GlassToggle>
        <GlassToggle disabled>Locked</GlassToggle>
        <GlassSlider aria-label="Thickness" defaultValue={40} max={64} />
        <GlassSlider aria-label="Locked level" disabled defaultValue={20} />
      </GlassPanel>
      <GlassGroup>
        <GlassButton>Continue</GlassButton>
        <GlassPanel>Drop</GlassPanel>
      </GlassGroup>
      <GlassNav aria-label="Sections" items={[{ value: 'home', label: 'Home', href: '#home' }, { value: 'menu', label: 'Menu' }]} />
    </GlassProvider>
  );
}

function hydrate(ui: ReactNode) {
  const container = document.createElement('div');
  document.body.append(container);
  container.innerHTML = renderToString(ui);
  const errors = vi.spyOn(console, 'error');
  render(ui, { container, hydrate: true });
  return () => errors.mock.calls.map((call) => call.map(String).join(' '));
}

describe('components, hydrated', () => {
  it('hydrate the server markup without a mismatch and then work', async () => {
    const complaints = hydrate(<Everything />);
    await act(async () => undefined);
    expect(complaints()).toEqual([]);
    // React 19 keeps the one sheet it rendered (a string render has no head to hoist it to); the
    // copies of React 18 are gone, the sheet is in the head.
    expect(document.body.querySelectorAll('style').length).toBe(parseInt(version) > 18 ? 1 : 0);
    if (parseInt(version) === 18) expect(document.head.querySelector('style[data-glass-components]')).not.toBeNull();
    const toggle = screen.getByRole('switch', { name: 'Light' }) as HTMLInputElement;
    fireEvent.click(toggle);
    expect(toggle.checked).toBe(false);
    fireEvent.click(screen.getByRole('tab', { name: 'Day' }));
    expect(screen.getByRole('tabpanel').textContent).toBe('Today');
    expect(complaints()).toEqual([]);
  });
});
