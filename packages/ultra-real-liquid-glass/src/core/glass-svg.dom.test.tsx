import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Glass } from './glass';
import type * as Maps from './maps/index';
import { acquireGlassMap, releaseGlassMap } from './maps/index';
import { REDUCED_TRANSPARENCY, stubMatchMedia } from './test/media';

// The engine is detected once per page, so the Chromium cases live in a file of their own,
// with the user agent in place before the first glass renders.
vi.hoisted(() => {
  Object.defineProperty(navigator, 'userAgent', {
    configurable: true,
    value:
      'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36',
  });
});

const sizes = vi.hoisted(() => ({ report: new Map<Element, (width: number, height: number) => void>() }));

vi.mock('./observe', () => ({
  observeSize: (element: Element, listener: (width: number, height: number) => void) => {
    sizes.report.set(element, listener);
    listener(200, 56);
    return () => sizes.report.delete(element);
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

const lensStyle = (testId: string) =>
  screen.getByTestId(testId).querySelector('[data-glass-lens]')?.getAttribute('style') ?? '';
const filterOf = (testId: string) => /url\(["']?#(urlg-\d+)/.exec(lensStyle(testId))?.[1];
const filtered = (testId: string) => waitFor(() => expect(filterOf(testId)).toBeDefined());
const filters = () => [...document.querySelectorAll('filter')];
const requestedKinds = () => vi.mocked(acquireGlassMap).mock.calls.map(([spec]) => spec.kind).sort();

beforeEach(() => {
  vi.mocked(acquireGlassMap).mockClear();
  vi.mocked(releaseGlassMap).mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('<Glass> in Chromium', () => {
  it('uses the SVG renderer and says so', () => {
    render(<Glass data-testid="glass" />);

    expect(screen.getByTestId('glass').dataset.glassRenderer).toBe('svg');
  });

  it('shows clear glass first and switches the filter on once the map is ready', async () => {
    render(<Glass data-testid="glass" />);
    expect(lensStyle('glass')).toContain('backdrop-filter: saturate(1.2)');
    expect(lensStyle('glass')).not.toContain('url(');
    expect(lensStyle('glass')).not.toContain('blur(');

    await filtered('glass');
    const filter = document.getElementById(filterOf('glass') ?? '');
    expect(filter?.tagName).toBe('filter');
    // `quality: 'auto'` builds the light filter: the displacement map alone, no weights, no fringe.
    expect(requestedKinds()).toEqual(['band', 'displacement', 'light']);
    expect(filter?.querySelectorAll('feImage')).toHaveLength(1);
    expect(filter?.querySelectorAll('feDisplacementMap')).toHaveLength(1);
    expect(filter?.querySelector('feGaussianBlur')).toBeNull();
  });

  it('builds the full filter, with the weights map and the colour fringe, for quality high only', async () => {
    render(<Glass data-testid="glass" quality="high" />);

    await filtered('glass');
    const filter = document.getElementById(filterOf('glass') ?? '');
    expect(requestedKinds()).toEqual(['aux', 'band', 'displacement', 'light']);
    expect(filter?.querySelectorAll('feImage')).toHaveLength(2);
    // One pass for the image and one each for red and blue; the squeezed parts blurred along x and y.
    expect(filter?.querySelectorAll('feDisplacementMap')).toHaveLength(3);
    expect(filter?.querySelectorAll('feGaussianBlur')).toHaveLength(2);
    expect(filter?.querySelector('[result="fringe"]')).not.toBeNull();
  });

  it('gives low the same filter as auto', async () => {
    render(
      <>
        <Glass data-testid="auto" />
        <Glass data-testid="low" quality="low" />
      </>,
    );
    await filtered('auto');
    await filtered('low');

    expect(filterOf('low')).toBe(filterOf('auto'));
    expect(filters()).toHaveLength(1);
  });

  it('shares one filter between glasses of one size and removes it with the last of them', async () => {
    const { rerender } = render(
      <>
        <Glass data-testid="first" />
        <Glass data-testid="second" />
      </>,
    );
    await filtered('first');
    await filtered('second');

    expect(filterOf('second')).toBe(filterOf('first'));
    expect(filters()).toHaveLength(1);

    rerender(<Glass data-testid="first" />);
    await act(async () => undefined);
    expect(filters()).toHaveLength(1);

    rerender(<></>);
    await act(async () => undefined);
    expect(filters()).toHaveLength(0);
  });

  it('turns the light without touching the filter or the maps', async () => {
    const { rerender } = render(<Glass data-testid="glass" lightAngle={-45} />);
    await filtered('glass');
    const before = { id: filterOf('glass'), node: filters()[0], requests: vi.mocked(acquireGlassMap).mock.calls.length };

    rerender(<Glass data-testid="glass" lightAngle={135} />);
    await act(async () => undefined);
    expect(filterOf('glass')).toBe(before.id);
    expect(filters()).toEqual([before.node]);
    expect(vi.mocked(acquireGlassMap)).toHaveBeenCalledTimes(before.requests);
  });

  it('changes tint, saturation, elevation and specular without a new filter either', async () => {
    const { rerender } = render(<Glass data-testid="glass" />);
    await filtered('glass');
    const id = filterOf('glass');

    rerender(<Glass data-testid="glass" tint={0.3} saturation={1.5} elevation={2} specular={0.3} />);
    await act(async () => undefined);
    expect(filterOf('glass')).toBe(id);
    expect(lensStyle('glass')).toMatch(new RegExp(`url\\(["']?#${id}["']?\\) saturate\\(1\\.5\\)`));
    expect(filters()).toHaveLength(1);
  });

  it('blurs for frost inside a filter of its own, not with a CSS blur() next to url()', async () => {
    const { rerender } = render(<Glass data-testid="glass" />);
    await filtered('glass');
    const id = filterOf('glass');

    rerender(<Glass data-testid="glass" frost={6} />);
    await waitFor(() => expect(filterOf('glass')).not.toBe(id));
    expect(lensStyle('glass')).not.toContain('blur(');
    expect(document.querySelector(`#${filterOf('glass')} [result="frosted"]`)?.getAttribute('stdDeviation')).toBe('6');
  });

  it('builds a new filter when the optics change and drops the old one after the swap', async () => {
    const { rerender } = render(<Glass data-testid="glass" />);
    await filtered('glass');
    const old = filterOf('glass');

    rerender(<Glass data-testid="glass" ior={1.7} />);
    // The old filter stays referenced until the new one is in place.
    expect(filterOf('glass')).toBe(old);
    await waitFor(() => expect(filterOf('glass')).not.toBe(old));
    expect(filters().map((filter) => filter.id)).toEqual([filterOf('glass')]);
  });

  it('waits for the size to rest before making maps for it, and shows no stale rim meanwhile', async () => {
    render(<Glass data-testid="glass" />);
    await filtered('glass');
    const old = filterOf('glass');
    const requests = vi.mocked(acquireGlassMap).mock.calls.length;
    const resize = sizes.report.get(screen.getByTestId('glass'));

    vi.useFakeTimers();
    for (const width of [210, 230, 260]) {
      act(() => resize?.(width, 56));
      act(() => vi.advanceTimersByTime(60));
    }
    expect(vi.mocked(acquireGlassMap)).toHaveBeenCalledTimes(requests);
    // The filter of the old size would draw its rim inside the new box: it is off until the new
    // one is ready, and the highlight stays, stretched with the layer.
    expect(filterOf('glass')).toBeUndefined();
    expect(lensStyle('glass')).toContain('backdrop-filter: saturate(1.2)');
    expect(screen.getByTestId('glass').querySelector('[data-glass-light]')).not.toBeNull();

    act(() => vi.advanceTimersByTime(120));
    vi.useRealTimers();
    await waitFor(() => expect(filterOf('glass')).not.toBe(old));
    const widths = vi.mocked(acquireGlassMap).mock.calls.slice(requests).map(([spec]) => spec.width);
    expect(new Set(widths)).toEqual(new Set([260]));
  });

  it('warns once, in development, when an ancestor hides the backdrop from the filter', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(
      <div style={{ opacity: 0.9 }}>
        <Glass data-testid="first" />
        <Glass data-testid="second" />
      </div>,
    );
    await filtered('first');

    const messages = warn.mock.calls.map(([message]) => String(message)).filter((text) => text.includes('ancestor'));
    expect(messages).toEqual([expect.stringContaining('opacity: 0.9')]);
    warn.mockRestore();
  });

  it('obeys an explicit fallback', async () => {
    render(<Glass data-testid="glass" renderer="fallback" />);
    await act(async () => undefined);

    expect(screen.getByTestId('glass').dataset.glassRenderer).toBe('fallback');
    expect(lensStyle('glass')).toContain('blur(8px) saturate(1.2)');
    expect(filters()).toHaveLength(0);
  });

  it('drops the filter and the displacement map under prefers-reduced-transparency', async () => {
    const media = stubMatchMedia();
    render(<Glass data-testid="glass" />);
    await filtered('glass');

    act(() => media.set(REDUCED_TRANSPARENCY, true));
    expect(screen.getByTestId('glass').dataset.glassRenderer).toBe('fallback');
    expect(lensStyle('glass')).not.toContain('backdrop-filter');
    await waitFor(() => expect(filters()).toHaveLength(0));
  });

  it('makes no filter for an element that has no size', async () => {
    render(<Glass data-testid="glass" />);
    await filtered('glass');
    const requests = vi.mocked(acquireGlassMap).mock.calls.length;

    render(<Glass data-testid="hidden" />);
    act(() => sizes.report.get(screen.getByTestId('hidden'))?.(0, 0));
    await act(async () => undefined);
    // The mock reports 200 × 56 on mount, so one plan was made; a 0 × 0 report adds nothing.
    expect(vi.mocked(acquireGlassMap).mock.calls.length).toBeLessThanOrEqual(requests + 4);
  });
});
