import { act, render, screen, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Glass } from './glass';
import type * as Maps from './maps/index';
import { GlassProvider } from './provider';
import { DARK_SCHEME, MORE_CONTRAST, stubMatchMedia } from './test/media';
import type { GlassLensParams, GlassLensTarget } from './webgl-seam';

// What the core expects of the WebGL module, exercised against a stand-in for it.

const lens = vi.hoisted(() => ({
  update: vi.fn(),
  plate: vi.fn(),
  dispose: vi.fn(),
  mount: vi.fn(),
  supported: true,
}));

vi.mock('../webgl', () => ({
  mountGlassLens: (target: GlassLensTarget, params: GlassLensParams) => {
    lens.mount(target, params);
    return lens.supported ? { update: lens.update, plate: lens.plate, dispose: lens.dispose } : null;
  },
}));

vi.mock('./observe', () => ({
  observeSize: (_element: Element, listener: (width: number, height: number) => void) => {
    listener(200, 56);
    return () => undefined;
  },
  observeVisibility: () => () => undefined,
  observeViewportCut: () => () => undefined,
}));

vi.mock('./maps/index', async (original) => ({
  ...(await original<typeof Maps>()),
  acquireGlassMap: vi.fn(async (spec: { kind: string }) => ({
    url: `blob:test/${spec.kind}`,
    width: 1,
    height: 1,
  })),
  releaseGlassMap: vi.fn(),
}));

const renderer = () => screen.getByTestId('glass').dataset.glassRenderer;
const live = () => waitFor(() => expect(renderer()).toBe('webgl'));
const source = document.createElement('canvas');

beforeEach(() => {
  lens.update.mockClear();
  lens.plate.mockClear();
  lens.dispose.mockClear();
  lens.mount.mockClear();
  lens.supported = true;
});

describe('WebGL seam', () => {
  it('mounts a lens over the canvas it renders when a source is given', async () => {
    render(<Glass data-testid="glass" source={source} frost={3} />);
    expect(renderer()).toBe('fallback');
    await live();

    const [target, params] = lens.mount.mock.calls[0] as [GlassLensTarget, GlassLensParams];
    const canvas = screen.getByTestId('glass').querySelector('canvas[data-glass-canvas]');
    expect(lens.mount).toHaveBeenCalledTimes(1);
    expect(target.host).toBe(screen.getByTestId('glass'));
    expect(target.canvas).toBe(canvas);
    expect(target.source).toBe(source);
    expect(canvas?.parentElement?.hasAttribute('data-glass-lens')).toBe(true);
    expect(params).toMatchObject({
      width: 200,
      height: 56,
      radius: 24,
      shape: 'round',
      profile: 'convex',
      ior: 1.5,
      dispersion: 0.1,
      frost: 3,
      saturation: 1.2,
      quality: 'auto',
    });
    expect(params.bezel).toBeCloseTo(22.4, 5);
    expect(params.thickness).toBeCloseTo(14.56, 5);
  });

  it('leaves the backdrop to the lens: no backdrop-filter once it is live', async () => {
    render(<Glass data-testid="glass" source={source} />);
    const lensLayer = () => screen.getByTestId('glass').querySelector('[data-glass-lens]');
    expect(lensLayer()?.getAttribute('style')).toContain('backdrop-filter');

    await live();
    expect(lensLayer()?.getAttribute('style')).not.toContain('backdrop-filter');
    await waitFor(() => expect(lensLayer()?.querySelector('[data-glass-light]')).not.toBeNull());
  });

  it('accepts the source as a ref and from a provider', async () => {
    const ref = createRef<HTMLCanvasElement>();
    render(
      <GlassProvider source={ref}>
        <canvas ref={ref} />
        <Glass data-testid="glass" />
      </GlassProvider>,
    );
    await live();

    expect((lens.mount.mock.calls[0][0] as GlassLensTarget).source).toBe(ref.current);
  });

  it('passes changed optics to the lens instead of mounting a new one', async () => {
    const { rerender } = render(<Glass data-testid="glass" source={source} />);
    await live();
    lens.update.mockClear();

    rerender(<Glass data-testid="glass" source={source} frost={9} ior={1.33} />);
    await waitFor(() => expect(lens.update).toHaveBeenCalled());
    expect(lens.update.mock.lastCall?.[0]).toMatchObject({ frost: 9, ior: 1.33, width: 200 });
    expect(lens.mount).toHaveBeenCalledTimes(1);
    expect(lens.dispose).not.toHaveBeenCalled();
  });

  it('publishes the luminance the lens reports and clears it with the lens', async () => {
    const { unmount } = render(<Glass data-testid="glass" source={source} />);
    await live();
    const host = screen.getByTestId('glass');
    const [target] = lens.mount.mock.calls[0] as [GlassLensTarget];

    act(() => target.reportLuminance(0.4217));
    expect(host.style.getPropertyValue('--glass-backdrop-luminance')).toBe('0.422');
    unmount();
    expect(host.style.getPropertyValue('--glass-backdrop-luminance')).toBe('');
  });

  it('picks the text colour and the plate under it by one rule from what lies under the text', async () => {
    render(<Glass data-testid="glass" source={source} />);
    await live();
    const host = screen.getByTestId('glass');
    const [target] = lens.mount.mock.calls[0] as [GlassLensTarget];

    // A dark slate: white text, which needs nothing there.
    act(() => target.reportLuminance(0.015, { low: 0.012, high: 0.02, soft: { low: 0.013, high: 0.018 } }));
    expect(host.style.getPropertyValue('--glass-text')).toBe('#fff');
    expect(host.style.textShadow).toBe('');
    expect(lens.plate).toHaveBeenLastCalledWith(0, true);
    // A bright slice through it (review: the mean, 0.2, asked for white text, 1.3:1 on the slice):
    // dark text on a white plate, as strong as the blurred slate needs.
    act(() => target.reportLuminance(0.2, { low: 0.015, high: 0.85, soft: { low: 0.03, high: 0.6 } }));
    expect(host.style.getPropertyValue('--glass-text')).toBe('#111');
    expect(host.style.textShadow).toBe('');
    const [veil, light] = lens.plate.mock.lastCall as [number, boolean];
    expect(light).toBe(false);
    expect(veil).toBeGreaterThan(0.2);
    expect(host.style.getPropertyValue('--glass-veil')).toBe(`rgba(255,255,255,${veil})`);
    // The old call without a range: the mean stands for the whole backdrop, and nothing is plated.
    act(() => target.reportLuminance(0.9));
    expect(host.style.getPropertyValue('--glass-text')).toBe('#111');
    expect(lens.plate).toHaveBeenLastCalledWith(0, false);
  });

  it('colours the text of any glass by its theme through a rule any style of the page overrides', async () => {
    render(<Glass data-testid="glass" source={source} theme="dark" />);
    expect(screen.getByTestId('glass').style.getPropertyValue('--glass-text')).toBe('#fff');
    await live();
    const sheet = document.head.firstElementChild;
    expect(sheet?.hasAttribute('data-glass-core')).toBe(true);
    expect(sheet?.textContent).toContain('@layer ultra-real-liquid-glass{:where([data-glass-renderer]){color:var(--glass-text)}}');
  });

  it('sizes the plate for a colour the page set on the text', async () => {
    render(<Glass data-testid="glass" source={source} style={{ color: 'rgb(16, 19, 26)' }} />);
    await live();
    const host = screen.getByTestId('glass');
    const [target] = lens.mount.mock.calls[0] as [GlassLensTarget];

    // White text would need nothing over the slate; the page's near-black needs a white plate.
    act(() => target.reportLuminance(0.015, { low: 0.012, high: 0.02, soft: { low: 0.013, high: 0.018 } }));
    await waitFor(() => expect(host.style.getPropertyValue('--glass-veil')).toMatch(/^rgba\(255,255,255,0\.[3-9]/));
    expect(lens.plate.mock.lastCall?.[1]).toBe(false);
    expect(host.style.color).toBe('rgb(16, 19, 26)');
  });

  it('lays no plate over a measured backdrop with minTint 0', async () => {
    render(<Glass data-testid="glass" source={source} minTint={0} />);
    await live();
    const host = screen.getByTestId('glass');
    const [target] = lens.mount.mock.calls[0] as [GlassLensTarget];

    act(() => target.reportLuminance(0.2, { low: 0.015, high: 0.85, soft: { low: 0.03, high: 0.6 } }));
    expect(host.style.getPropertyValue('--glass-text')).toBe('#111');
    expect(host.style.textShadow).toBe('');
    expect(lens.plate).toHaveBeenLastCalledWith(0, false);
  });

  it('chooses the text against the tint of prefers-contrast: more, black under the dark theme', async () => {
    // Review: #111 on the black tint 0.7 of the contrast mode, 1.0:1.
    stubMatchMedia({ [MORE_CONTRAST]: true, [DARK_SCHEME]: true });
    try {
      render(<Glass data-testid="glass" source={source} theme="auto" />);
      await live();
      const host = screen.getByTestId('glass');
      const [target] = lens.mount.mock.calls[0] as [GlassLensTarget];
      const tint = host.querySelector<HTMLElement>('[data-glass-tint]');
      expect(tint?.style.backgroundColor.replaceAll(' ', '')).toBe('rgba(0,0,0,0.7)');

      // Paper, which alone would ask for dark text.
      act(() => target.reportLuminance(0.85, { low: 0.8, high: 0.9, soft: { low: 0.82, high: 0.88 } }));
      await waitFor(() => expect(host.style.getPropertyValue('--glass-text')).toBe('#fff'));
      expect(host.style.textShadow).toBe('');
    } finally {
      vi.unstubAllGlobals();
    }
  });


  it('disposes the lens on unmount', async () => {
    const { unmount } = render(<Glass data-testid="glass" source={source} />);
    await live();

    unmount();
    expect(lens.dispose).toHaveBeenCalledTimes(1);
  });

  it('stays on the other renderer when the module cannot render here', async () => {
    lens.supported = false;
    render(<Glass data-testid="glass" source={source} />);
    await waitFor(() => expect(lens.mount).toHaveBeenCalled());
    await act(async () => undefined);

    expect(renderer()).toBe('fallback');
    expect(lens.dispose).not.toHaveBeenCalled();
  });

  it('does not load the module without a source, or when told to use another renderer', async () => {
    render(
      <>
        <Glass renderer="webgl" />
        <Glass source={source} renderer="fallback" />
        <Glass source={source} renderer="svg" />
      </>,
    );
    await act(async () => undefined);
    await act(async () => undefined);

    expect(lens.mount).not.toHaveBeenCalled();
    expect(document.querySelector('[data-glass-canvas]')).toBeNull();
  });
});
