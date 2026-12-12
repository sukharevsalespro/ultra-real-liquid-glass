import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Maps from '../core/maps/index';
import type * as PointerLight from '../core/pointer-light';
import { MORE_CONTRAST, REDUCED_MOTION, stubMatchMedia } from '../core/test/media';
import type { GlassGroupMember, GlassGroupTarget } from '../core/webgl-seam';
import { GlassButton, GlassGroup, GlassPanel, GlassSlider, GlassTabs, GlassToggle } from './index';

// The group against a stand-in for the WebGL module: with `mountGlassGroup` and a texture the
// drops hand themselves to the group's canvas; without either they stay glass of their own.

const webgl = vi.hoisted(() => ({
  group: true as boolean | 'null',
  mount: vi.fn(),
  update: vi.fn(),
  plate: vi.fn(),
  dispose: vi.fn(),
  // A lens of a single glass: the drops must never ask for one.
  lens: vi.fn(() => null),
}));

vi.mock('../webgl', () => ({
  get mountGlassLens() {
    return webgl.lens;
  },
  get mountGlassGroup() {
    if (webgl.group === false) return undefined;
    return (target: GlassGroupTarget, members: readonly GlassGroupMember[]) => {
      webgl.mount(target, members);
      return webgl.group === 'null' ? null : { update: webgl.update, plate: webgl.plate, dispose: webgl.dispose };
    };
  },
}));

vi.mock('../core/observe', () => ({
  observeSize: (element: Element, listener: (width: number, height: number) => void) => {
    listener(element.tagName === 'BUTTON' ? 56 : 220, 56);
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

const spring = vi.hoisted(() => {
  const detach = vi.fn();
  return { detach, attach: vi.fn(() => detach) };
});
vi.mock('../spring/attach', async (original) => ({
  ...(await original<object>()),
  attachGlassSpring: spring.attach,
}));

const light = vi.hoisted(() => ({ follow: vi.fn(), stop: vi.fn() }));
vi.mock('../core/pointer-light', async (original) => ({
  ...(await original<typeof PointerLight>()),
  followLight: (...args: unknown[]) => {
    light.follow(...args);
    return light.stop;
  },
}));

const source = document.createElement('canvas');

beforeEach(() => {
  webgl.group = true;
  for (const mock of [webgl.mount, webgl.update, webgl.plate, webgl.dispose, webgl.lens, spring.attach, spring.detach, light.follow, light.stop]) {
    mock.mockClear();
  }
  stubMatchMedia();
  return () => vi.unstubAllGlobals();
});

function Drops({ withSource = true, follow = false }: { withSource?: boolean; follow?: boolean }) {
  return (
    <GlassGroup
      data-testid="group"
      source={withSource ? source : undefined}
      smoothness={30}
      lightAngle={-30}
      lightFollowsPointer={follow}
    >
      <GlassPanel data-testid="panel">Panel</GlassPanel>
      <GlassButton>A</GlassButton>
      <GlassButton>B</GlassButton>
    </GlassGroup>
  );
}

const drops = () => [screen.getByTestId('panel'), ...screen.getAllByRole('button')];
/** What the module last heard of the drops: at the mount, or in an update since. */
const members = (): GlassGroupMember[] =>
  (webgl.update.mock.lastCall?.[0] ?? webgl.mount.mock.lastCall?.[1] ?? []) as GlassGroupMember[];
const live = () => waitFor(() => expect(screen.getByTestId('group').dataset.glassGroup).toBe('webgl'));
const settled = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)));

describe('GlassGroup', () => {
  it('with a texture and the WebGL module, draws every drop on one canvas', async () => {
    const { unmount } = render(<Drops />);
    await live();

    const [target] = webgl.mount.mock.calls[0] as [GlassGroupTarget];
    expect(target.container).toBe(screen.getByTestId('group'));
    expect(target.canvas.parentElement).toBe(target.container);
    expect(target.source).toBe(source);
    expect(target).toMatchObject({ smoothness: 30, lightAngle: -30, specular: 0.9 });

    // Drops: no lens or highlight of their own, the halo of the core, their size and optics in the group.
    for (const drop of drops()) {
      expect(drop.dataset.glassRenderer).toBe('webgl');
      expect(drop.querySelector('[data-glass-backdrop]')).toBeNull();
      expect(drop.style.textShadow).not.toBe('');
    }
    await waitFor(() => expect(members()).toHaveLength(3));
    expect(members().map(({ host }) => host)).toEqual(expect.arrayContaining(drops()));
    const panel = members().find(({ host }) => host === screen.getByTestId('panel'));
    expect(panel?.params).toMatchObject({ width: 220, height: 56, radius: 28, profile: 'convex', ior: 1.5 });

    unmount();
    expect(webgl.dispose).toHaveBeenCalledTimes(1);
  });

  it('asks for no WebGL lens of a drop: not while the canvas loads, not once it draws, not after it failed', async () => {
    render(<Drops />);
    // Until the canvas is live the drops are glass of their own, but not over the texture.
    for (const drop of drops()) expect(drop.dataset.glassRenderer).not.toBe('webgl');
    await live();
    await settled();
    expect(webgl.lens).not.toHaveBeenCalled();

    webgl.group = 'null';
    render(<Drops />);
    await settled();
    expect(webgl.lens).not.toHaveBeenCalled();
  });

  it('keeps focus and the element when the drops switch from lenses of their own to the group', async () => {
    const { rerender } = render(<Drops withSource={false} />);
    const button = screen.getAllByRole('button')[0];
    expect(button.querySelector('[data-glass-backdrop]')).not.toBeNull();
    button.focus();
    rerender(<Drops />);
    await live();
    expect(button.querySelector('[data-glass-backdrop]')).toBeNull();
    expect(screen.getAllByRole('button')[0]).toBe(button);
    expect(document.activeElement).toBe(button);
  });

  it('turns every drop into glass of its own when the module cannot draw here, keeping focus', async () => {
    webgl.group = 'null';
    render(<Drops />);
    const button = screen.getAllByRole('button')[0];
    button.focus();
    await waitFor(() => expect(webgl.mount).toHaveBeenCalled());
    await settled();
    expect(screen.getByTestId('group').dataset.glassGroup).toBe('');
    expect(screen.getByTestId('group').querySelector('canvas')).toBeNull();
    for (const drop of drops()) expect(drop.querySelector('[data-glass-backdrop]')).not.toBeNull();
    expect(screen.getAllByRole('button')[0]).toBe(button);
    expect(document.activeElement).toBe(button);
  });

  it('without the module or without a texture, merges nothing and draws no canvas', async () => {
    webgl.group = false;
    const { rerender } = render(<Drops />);
    await settled();
    expect(screen.getByTestId('group').dataset.glassGroup).toBe('');
    for (const drop of drops()) expect(drop.querySelector('[data-glass-backdrop]')).not.toBeNull();

    webgl.group = true;
    webgl.mount.mockClear();
    rerender(<Drops withSource={false} />);
    await settled();
    expect(screen.getByTestId('group').querySelector('canvas')).toBeNull();
    expect(webgl.mount).not.toHaveBeenCalled();
  });

  it('makes drops of buttons and panels only: a switch, a slider or tabs inside stay glass of their own', async () => {
    render(
      <GlassGroup data-testid="group" source={source}>
        <GlassButton>A</GlassButton>
        <GlassToggle aria-label="Wi-Fi" />
        <GlassSlider aria-label="Level" />
        <GlassTabs aria-label="Period" tabs={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]} />
      </GlassGroup>,
    );
    await live();
    await waitFor(() => expect(members()).toHaveLength(1));
    expect(members()[0].host).toBe(screen.getByRole('button', { name: 'A' }));
    for (const part of ['switch', 'knob', 'thumb', 'tablist', 'selection']) {
      const element = screen.getByTestId('group').querySelector(`[data-glass-ui="${part}"]`);
      expect(element?.querySelector('[data-glass-backdrop]'), part).not.toBeNull();
      // The group's texture is the group's: what lies inside bends the page.
      expect(element?.getAttribute('data-glass-renderer'), part).not.toBe('webgl');
    }
    expect(webgl.lens).not.toHaveBeenCalled();
  });

  it('casts one shadow along the merged outline from its canvas, and none from the drops', async () => {
    render(<Drops />);
    await live();
    // The module draws it; a CSS filter of the canvas would blur the whole canvas layer each frame.
    const [target] = webgl.mount.mock.calls[0] as [GlassGroupTarget];
    // The box-shadow the core gives a single glass at this elevation (core/surface.ts).
    expect(target.shadow).toEqual({ offset: 12, blur: 30, spread: 8, opacity: 0.12 });
    const canvas = screen.getByTestId('group').querySelector('canvas');
    expect(canvas?.style.filter).toBe('');
    for (const drop of drops()) expect(drop.style.boxShadow).toBe('');
  });

  it('colours the text of each drop by the backdrop the canvas measured under that drop', async () => {
    render(<Drops />);
    await live();
    await settled();
    const [target] = webgl.mount.mock.calls[0] as [GlassGroupTarget];
    const [panel, first, second] = drops();
    // Under the panel a bright beach, under the first button the night: each drop chooses alone.
    act(() => target.reportLuminance?.(panel, 0.8, { low: 0.6, high: 0.95 }));
    act(() => target.reportLuminance?.(first, 0.01, { low: 0.005, high: 0.02 }));
    expect(panel.style.getPropertyValue('--glass-text')).toBe('#111');
    expect(first.style.getPropertyValue('--glass-text')).toBe('#fff');
    expect(panel.style.getPropertyValue('--glass-backdrop-luminance')).toBe('0.800');
    // Not measured yet: the colour of the theme, as before.
    expect(second.style.getPropertyValue('--glass-text')).toBe('#111');
    // A reading for an element that is no drop is ignored.
    act(() => target.reportLuminance?.(document.body, 0.5));
  });

  it('hands the module the plate each drop needs under its text, for the colour the page set too', async () => {
    render(
      <GlassGroup data-testid="group" source={source}>
        <GlassButton>A</GlassButton>
        <GlassButton style={{ color: 'rgb(16, 19, 26)' }}>B</GlassButton>
      </GlassGroup>,
    );
    await live();
    await settled();
    const [target] = webgl.mount.mock.calls[0] as [GlassGroupTarget];
    const [first, second] = screen.getAllByRole('button');
    const slate = { low: 0.012, high: 0.02, soft: { low: 0.013, high: 0.018 } };
    act(() => target.reportLuminance?.(first, 0.015, slate));
    act(() => target.reportLuminance?.(second, 0.015, slate));
    // White text over the slate needs nothing; the page's near-black needs a white plate.
    const last = (host: HTMLElement) => webgl.plate.mock.calls.filter((call) => call[0] === host).at(-1);
    await waitFor(() => expect(last(second)?.[1]).toBeGreaterThan(0.3));
    const veil = last(second)?.[1] as number;
    expect(last(second)?.[2]).toBe(false);
    expect(last(first)).toEqual([first, 0, true]);
    expect(second.style.getPropertyValue('--glass-veil')).toBe(`rgba(255,255,255,${veil})`);
    // No halo on the drops once measured: the plate holds their text.
    expect(first.style.textShadow).toBe('');
  });

  it('keeps the drops apart under prefers-contrast: more, each with the tint and border of that mode', async () => {
    stubMatchMedia({ [MORE_CONTRAST]: true });
    render(<Drops />);
    await settled();
    await settled();
    expect(screen.getByTestId('group').dataset.glassGroup).toBe('');
    expect(webgl.mount).not.toHaveBeenCalled();
    for (const drop of drops()) {
      expect(drop.querySelector('[data-glass-frame]')).not.toBeNull();
      expect(drop.querySelector<HTMLElement>('[data-glass-lens]')?.style.backgroundColor.replaceAll(' ', '')).toBe('rgba(255,255,255,0.7)');
    }
  });

  it('gives every drop of a live group the spring of glass', async () => {
    render(<Drops />);
    await live();
    await settled();
    for (const drop of drops()) expect(spring.attach).toHaveBeenCalledWith(drop, { elasticity: 1 });
    // Attached and still in place while the canvas draws the drops.
    expect(spring.attach.mock.calls.length - spring.detach.mock.calls.length).toBe(3);
  });

  it('turns the light of the merged outline as a single glass does, and keeps it still under reduced motion', async () => {
    const { unmount } = render(<Drops follow />);
    await live();
    // Before the canvas is live the drops light themselves, as glass of their own; then the group does.
    const group = screen.getByTestId('group');
    const ofGroup = () => light.follow.mock.calls.filter(([host]) => host === group);
    await waitFor(() => expect(ofGroup()).toHaveLength(1));
    const [, write, restX, restY] = ofGroup()[0] as [Element, (x: number, y: number) => void, number, number];
    expect(restX).toBeCloseTo(Math.sin((-30 * Math.PI) / 180), 9);
    expect(restY).toBeCloseTo(-Math.cos((-30 * Math.PI) / 180), 9);
    act(() => write(1, 0));
    const [, options] = webgl.update.mock.lastCall as [GlassGroupMember[], { lightAngle: number }];
    expect(options.lightAngle).toBeCloseTo(90, 9);
    // A write of the light hands the module the same members as before.
    act(() => write(0, 1));
    expect(webgl.update.mock.calls.at(-1)?.[0]).toBe(webgl.update.mock.calls.at(-2)?.[0]);
    // The lights of the drops stopped when the group took them over; the group's stops with it.
    expect(light.stop).toHaveBeenCalledTimes(light.follow.mock.calls.length - 1);
    unmount();
    expect(light.stop).toHaveBeenCalledTimes(light.follow.mock.calls.length);

    light.follow.mockClear();
    stubMatchMedia({ [REDUCED_MOTION]: true });
    render(<Drops follow />);
    await live();
    await settled();
    expect(light.follow).not.toHaveBeenCalled();
  });

  it('passes its glass options down to the drops', () => {
    render(
      <GlassGroup radius={12}>
        <GlassPanel data-testid="panel">Panel</GlassPanel>
      </GlassGroup>,
    );
    // The provider of the group overrides the component's own default radius.
    expect(screen.getByTestId('panel').style.borderRadius).toBe('12px');
  });
});
