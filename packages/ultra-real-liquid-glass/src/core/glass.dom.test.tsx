import { act, render, screen, waitFor } from '@testing-library/react';
import { StrictMode, createRef } from 'react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Glass } from './glass';
import type * as Maps from './maps/index';
import { acquireGlassMap, releaseGlassMap } from './maps/index';
import type * as PointerLight from './pointer-light';
import { followLight } from './pointer-light';
import { frosted } from './presets';
import { GlassProvider } from './provider';
import { MORE_CONTRAST, REDUCED_MOTION, REDUCED_TRANSPARENCY, stubMatchMedia } from './test/media';
import { useGlass } from './use-glass';

// The test browser is not Chromium, so every glass here resolves to the fallback renderer.
// glass-svg.dom.test.tsx covers the SVG renderer and glass-webgl.dom.test.tsx the WebGL seam.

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

vi.mock('./pointer-light', async (original) => ({
  ...(await original<typeof PointerLight>()),
  followLight: vi.fn(() => () => undefined),
}));

const spring = vi.hoisted(() => ({ attach: vi.fn(() => () => undefined) }));

vi.mock('../spring/attach', () => ({
  attachGlassSpring: spring.attach,
}));

const layer = (name: 'backdrop' | 'lens' | 'light' | 'band', within: Element = document.body) =>
  within.querySelector<HTMLElement>(`[data-glass-${name}]`);
const css = (element: Element | null | undefined) => element?.getAttribute('style') ?? '';
const lightReady = () => waitFor(() => expect(layer('light')).not.toBeNull());

let errors: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  errors = vi.spyOn(console, 'error');
  vi.mocked(acquireGlassMap).mockClear();
  vi.mocked(releaseGlassMap).mockClear();
  vi.mocked(followLight).mockClear();
  spring.attach.mockClear();
});

afterEach(() => {
  expect(errors).not.toHaveBeenCalled();
  errors.mockRestore();
  vi.unstubAllGlobals();
});

describe('<Glass>', () => {
  it('renders a div with the layers before the content', async () => {
    render(<Glass data-testid="glass">Label</Glass>);
    const host = screen.getByTestId('glass');
    await lightReady();

    expect(host.tagName).toBe('DIV');
    expect(host.dataset.glassRenderer).toBe('fallback');
    expect(host.firstElementChild).toBe(layer('backdrop'));
    expect(host.lastChild?.textContent).toBe('Label');
    expect(layer('backdrop')?.getAttribute('aria-hidden')).toBe('true');
    expect(layer('lens')?.parentElement).toBe(layer('backdrop'));
    expect(layer('light')?.parentElement).toBe(layer('lens'));
    // Under the content, in order: the band, the line on top; no veil over the middle.
    expect([...(layer('lens')?.children ?? [])].map((child) => child.getAttributeNames()[0])).toEqual([
      'data-glass-band',
      'data-glass-light',
    ]);
  });

  it('is polymorphic: renders the element asked for and passes its props through', () => {
    const onClick = vi.fn();
    render(
      <Glass as="button" type="submit" disabled onClick={onClick} aria-label="Send" className="cta">
        Send
      </Glass>,
    );
    const button = screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement;

    expect(button.type).toBe('submit');
    expect(button.disabled).toBe(true);
    expect(button.className).toBe('cta');
    expect(button.dataset.glassRenderer).toBe('fallback');
  });

  it('keeps every option off the DOM element', () => {
    render(
      <Glass
        data-testid="glass"
        radius={20}
        shape="squircle"
        bezel={12}
        profile="lip"
        ior={1.4}
        thickness={10}
        dispersion={0.3}
        frost={2}
        tint={0.1}
        tintColor="#fff"
        minTint={0.05}
        saturation={1.3}
        specular={0.5}
        lightAngle={30}
        lightFollowsPointer
        elevation={2}
        elasticity={0.5}
        renderer="auto"
        quality="high"
        theme="dark"
        preset={frosted}
      />,
    );

    // React reports an unknown prop that reaches a DOM element through console.error, which
    // the afterEach hook of this file treats as a failure.
    expect(screen.getByTestId('glass').getAttributeNames().sort()).toEqual([
      'data-glass-renderer',
      'data-testid',
      'style',
    ]);
  });

  it('forwards an object ref and a callback ref to the element', () => {
    const object = createRef<HTMLElement>();
    const callback = vi.fn();
    const { unmount } = render(
      <>
        <Glass as="section" ref={object} data-testid="first" />
        <Glass ref={callback} data-testid="second" />
      </>,
    );

    expect(object.current).toBe(screen.getByTestId('first'));
    expect(callback).toHaveBeenCalledWith(screen.getByTestId('second'));
    unmount();
    expect(object.current).toBeNull();
  });

  it('merges the caller style over its own', () => {
    render(<Glass data-testid="glass" radius={12} style={{ width: 120, borderRadius: 4 }} />);
    const style = css(screen.getByTestId('glass'));

    expect(style).toContain('width: 120px');
    expect(style).toContain('border-radius: 4px');
    expect(style).toContain('will-change: transform');
  });

  it('shows the highlight once the light map is ready, masked by it and scaled by specular', async () => {
    render(<Glass specular={0.4} />);
    await lightReady();
    const style = css(layer('light'));

    // happy-dom drops the conic gradient of the lobe when it parses the style; the gradient is
    // checked on the style object in surface.test.ts and in pixels by the e2e suite.
    expect(style).toContain('blob:test/light');
    expect(style).toContain('opacity: 0.4');
    expect(css(layer('band'))).toContain('blob:test/band');
    expect(vi.mocked(acquireGlassMap).mock.calls.map(([spec]) => spec.kind).sort()).toEqual(['band', 'light']);
  });

  it('turns the light on the highlight layers alone, without asking for a map again', async () => {
    const { rerender } = render(<Glass lightAngle={-45} lightFollowsPointer={false} />);
    await lightReady();
    const requests = vi.mocked(acquireGlassMap).mock.calls.length;
    const lens = css(layer('lens'));
    expect(css(layer('light'))).toContain('--glass-light-x: -0.7071');

    rerender(<Glass lightAngle={90} lightFollowsPointer={false} />);
    await act(async () => undefined);
    expect(css(layer('light'))).toContain('--glass-light-x: 1.0000');
    expect(css(layer('lens'))).toBe(lens);
    expect(vi.mocked(acquireGlassMap)).toHaveBeenCalledTimes(requests);
  });

  it('lays a label or a link out as an inline block, where it can hold the layers', () => {
    // happy-dom has no user agent style sheet; a browser computes `inline` for a link.
    const computed = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element) =>
      element.tagName === 'A' ? ({ display: 'inline' } as CSSStyleDeclaration) : computed(element),
    );
    render(
      <p>
        Text with{' '}
        <Glass as="a" href="#x" data-testid="link">
          a link
        </Glass>
      </p>,
    );
    expect(css(screen.getByTestId('link'))).toContain('display: inline-block');
    render(<Glass data-testid="block" />);
    expect(css(screen.getByTestId('block'))).not.toContain('display');
  });

  it('acquires and releases its maps in pairs under StrictMode', async () => {
    const { unmount } = render(
      <StrictMode>
        <Glass />
        <Glass radius={10} />
      </StrictMode>,
    );
    await lightReady();
    await act(async () => undefined);
    unmount();
    await act(async () => undefined);

    expect(vi.mocked(acquireGlassMap).mock.calls.length).toBeGreaterThan(0);
    expect(vi.mocked(releaseGlassMap)).toHaveBeenCalledTimes(vi.mocked(acquireGlassMap).mock.calls.length);
  });

  it('gives its maps back when it unmounts', async () => {
    const { unmount } = render(<Glass />);
    await lightReady();
    unmount();
    await act(async () => undefined);

    expect(vi.mocked(releaseGlassMap)).toHaveBeenCalledTimes(vi.mocked(acquireGlassMap).mock.calls.length);
  });

  it('stays on the fallback when a source is given but the WebGL module has no renderer yet', async () => {
    const source = document.createElement('canvas');
    render(<Glass data-testid="glass" source={source} />);
    await lightReady();
    await act(async () => undefined);

    expect(screen.getByTestId('glass').dataset.glassRenderer).toBe('fallback');
    expect(css(layer('lens'))).toContain('backdrop-filter: blur(8px) saturate(1.2)');
  });
});

describe('options, presets and providers', () => {
  const tintOf = (ui: ReactNode) => {
    const { container, unmount } = render(ui);
    const style = css(layer('lens', container));
    unmount();
    return /background-color: ([^;]+)/.exec(style)?.[1];
  };

  it('takes a prop over the preset, the preset over the provider, the provider over the default', () => {
    expect(tintOf(<Glass />)).toBe('rgba(255, 255, 255, 0.04)');
    expect(
      tintOf(
        <GlassProvider tint={0.5}>
          <Glass />
        </GlassProvider>,
      ),
    ).toBe('rgba(255, 255, 255, 0.5)');
    expect(
      tintOf(
        <GlassProvider tint={0.5}>
          <Glass preset={frosted} />
        </GlassProvider>,
      ),
    ).toBe('rgba(255, 255, 255, 0.22)');
    expect(
      tintOf(
        <GlassProvider tint={0.5}>
          <Glass preset={frosted} tint={0.1} />
        </GlassProvider>,
      ),
    ).toBe('rgba(255, 255, 255, 0.1)');
  });

  it('accepts a preset spread into the props as well', () => {
    expect(tintOf(<Glass {...frosted} />)).toBe('rgba(255, 255, 255, 0.22)');
    expect(tintOf(<Glass {...frosted} tint={0.3} />)).toBe('rgba(255, 255, 255, 0.3)');
  });

  it('lets an inner provider override an outer one and inherits the rest', async () => {
    render(
      <GlassProvider theme="dark" minTint={0.4}>
        <GlassProvider minTint={0.2}>
          <Glass data-testid="glass" />
        </GlassProvider>
      </GlassProvider>,
    );
    await lightReady();

    expect(screen.getByTestId('glass').style.textShadow).toMatch(/4px rgba\(0,\s*0,\s*0,\s*0\.33\)/);
  });

  it('applies minTint from the provider as the strength of the halo behind the text of each glass', async () => {
    const { container } = render(
      <GlassProvider minTint={0.45}>
        <Glass data-testid="glass" tint={0.1} />
      </GlassProvider>,
    );
    await lightReady();

    expect(screen.getByTestId('glass').style.textShadow).toMatch(/4px rgba\(255,\s*255,\s*255,\s*0\.75\)/);
    expect(css(layer('lens', container))).toContain('background-color: rgba(255, 255, 255, 0.1)');
  });
});

describe('media queries', () => {
  it('becomes an opaque matte surface under prefers-reduced-transparency', () => {
    stubMatchMedia({ [REDUCED_TRANSPARENCY]: true });
    render(<Glass data-testid="glass" />);
    const style = css(layer('lens'));

    expect(style).toContain('background-color: rgb(244, 245, 247)');
    expect(style).not.toContain('backdrop-filter');
    expect(screen.getByTestId('glass').dataset.glassRenderer).toBe('fallback');
  });

  it('switches to the matte surface and back when the preference changes', () => {
    const media = stubMatchMedia();
    render(<Glass />);
    expect(css(layer('lens'))).toContain('backdrop-filter');

    act(() => media.set(REDUCED_TRANSPARENCY, true));
    expect(css(layer('lens'))).not.toContain('backdrop-filter');
    act(() => media.set(REDUCED_TRANSPARENCY, false));
    expect(css(layer('lens'))).toContain('backdrop-filter');
  });

  it('strengthens the tint and draws a border after the lens under prefers-contrast: more', () => {
    const media = stubMatchMedia({ [MORE_CONTRAST]: true });
    render(<Glass />);
    const frame = () => layer('backdrop')?.querySelector('[data-glass-frame]');

    expect(css(layer('lens'))).toContain('background-color: rgba(255, 255, 255, 0.7)');
    expect(css(frame())).toContain('inset 0 0 0 1.5px rgba(0,0,0,0.65)');
    expect(frame()).toBe(layer('backdrop')?.lastElementChild);

    act(() => media.set(MORE_CONTRAST, false));
    expect(css(layer('lens'))).toContain('background-color: rgba(255, 255, 255, 0.04)');
    expect(frame()).toBeNull();
  });

  it('keeps the light alive by default once the highlight is there: it follows the pointer', async () => {
    stubMatchMedia();
    render(<Glass data-testid="glass" lightAngle={0} />);
    await lightReady();

    // The follower starts in a passive effect after the commit that shows the highlight.
    await waitFor(() => expect(vi.mocked(followLight)).toHaveBeenCalledTimes(1));
    const [host, write, restX, restY] = vi.mocked(followLight).mock.calls[0];
    expect(host).toBe(screen.getByTestId('glass'));
    expect([restX, restY]).toEqual([0, -1]);

    // The writer paints the highlight layers directly.
    act(() => write(1, 0));
    expect(css(layer('light'))).toContain('--glass-light-x: 1.0000');
  });

  it('follows a pointer that can hover the same way', async () => {
    stubMatchMedia({ '(pointer: fine)': true });
    render(<Glass />);
    await lightReady();

    await waitFor(() => expect(vi.mocked(followLight)).toHaveBeenCalled());
    expect(vi.mocked(followLight).mock.calls[0]).toHaveLength(4);
  });

  it('keeps the light still under prefers-reduced-motion and when told to', async () => {
    const media = stubMatchMedia({ [REDUCED_MOTION]: true });
    render(<Glass />);
    render(<Glass lightFollowsPointer={false} />);
    await lightReady();
    expect(vi.mocked(followLight)).not.toHaveBeenCalled();

    act(() => media.set(REDUCED_MOTION, false));
    await waitFor(() => expect(vi.mocked(followLight)).toHaveBeenCalledTimes(1));
  });

  it('applies a new light angle while following, and puts it back to rest when it stops', async () => {
    stubMatchMedia();
    const { rerender } = render(<Glass lightAngle={-45} />);
    await lightReady();
    await waitFor(() => expect(vi.mocked(followLight)).toHaveBeenCalled());
    const [, write] = vi.mocked(followLight).mock.calls[0];
    act(() => write(1, 0));

    // Following stops and the angle changes in the same commit: the light rests at the new angle.
    rerender(<Glass lightAngle={135} lightFollowsPointer={false} />);
    await act(async () => undefined);
    expect(css(layer('light'))).toContain('--glass-light-x: 0.7071');
    expect(css(layer('light'))).toContain('--glass-light-y: 0.7071');
  });

  it('hands the element to the spring module while elasticity is above zero and motion is allowed', async () => {
    const media = stubMatchMedia();
    const { rerender } = render(<Glass data-testid="glass" elasticity={0.7} />);
    await waitFor(() => expect(spring.attach).toHaveBeenCalledWith(screen.getByTestId('glass'), { elasticity: 0.7 }));

    spring.attach.mockClear();
    rerender(<Glass data-testid="glass" elasticity={0} />);
    act(() => media.set(REDUCED_MOTION, true));
    rerender(<Glass data-testid="glass" elasticity={0.7} />);
    await act(async () => undefined);
    expect(spring.attach).not.toHaveBeenCalled();
  });
});

describe('useGlass', () => {
  function Chip({ children }: { children: ReactNode }) {
    const glass = useGlass<HTMLLabelElement>({ radius: 14, tint: 0.2 });
    return (
      <label ref={glass.ref} {...glass.hostProps} data-renderer-seen={glass.renderer}>
        {glass.backdrop}
        {children}
      </label>
    );
  }

  it('turns any element of a custom component into glass', async () => {
    render(<Chip>Beta</Chip>);
    const chip = screen.getByText('Beta');
    await lightReady();

    expect(chip.tagName).toBe('LABEL');
    expect(chip.dataset.glassRenderer).toBe('fallback');
    expect(chip.dataset.rendererSeen).toBe('fallback');
    expect(css(chip)).toContain('border-radius: 14px');
    expect(css(layer('lens', chip))).toContain('background-color: rgba(255, 255, 255, 0.2)');
    expect(layer('light', chip)).not.toBeNull();
  });
});
