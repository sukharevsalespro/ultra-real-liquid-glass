import { act, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Glass } from './glass';
import { frosted } from './presets';
import { GlassProvider } from './provider';
import { REDUCED_TRANSPARENCY, stubMatchMedia } from './test/media';

vi.mock('./observe', () => ({
  observeSize: () => () => undefined,
  observeVisibility: () => () => undefined,
  observeViewportCut: () => () => undefined,
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

function hydrate(ui: React.ReactNode) {
  const container = document.createElement('div');
  document.body.append(container);
  container.innerHTML = renderToString(ui);
  const served = container.innerHTML;
  const errors = vi.spyOn(console, 'error');
  render(ui, { container, hydrate: true });
  const complaints = errors.mock.calls.map((call) => call.join(' '));
  errors.mockRestore();
  return { served, complaints };
}

describe('<Glass> hydration', () => {
  it('hydrates the server markup without a mismatch', () => {
    const { complaints } = hydrate(
      <GlassProvider lightAngle={30}>
        <Glass data-testid="glass" preset={frosted} lightFollowsPointer>
          Label
        </Glass>
      </GlassProvider>,
    );

    expect(complaints).toEqual([]);
    expect(screen.getByTestId('glass').textContent).toBe('Label');
  });

  it('applies what it learns about the browser only after hydration', async () => {
    stubMatchMedia({ [REDUCED_TRANSPARENCY]: true });
    const { served, complaints } = hydrate(<Glass data-testid="glass" />);
    await act(async () => undefined);
    const lens = screen.getByTestId('glass').querySelector('[data-glass-lens]');

    expect(complaints).toEqual([]);
    expect(served).toContain('-webkit-backdrop-filter');
    expect(lens?.getAttribute('style')).not.toContain('backdrop-filter');
    expect(lens?.getAttribute('style')).toContain('rgb(244, 245, 247)');
  });
});
