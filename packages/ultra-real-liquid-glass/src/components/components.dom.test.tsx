import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createRef, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Maps from '../core/maps/index';
import { GlassProvider } from '../core/provider';
import { REDUCED_MOTION, stubMatchMedia } from '../core/test/media';
import { GlassButton, GlassNav, GlassPanel, GlassSlider, GlassTabs, GlassToggle } from './index';

// The test browser is not Chromium: every glass is on the fallback renderer. The maps are
// stubbed (no canvas here); what is checked is the markup, the keys and the state.

vi.mock('../core/observe', () => ({
  observeSize: (_element: Element, listener: (width: number, height: number) => void) => {
    listener(200, 56);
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

const spring = vi.hoisted(() => ({ attach: vi.fn(() => () => undefined) }));
vi.mock('../spring/attach', async (original) => ({
  ...(await original<object>()),
  attachGlassSpring: spring.attach,
}));

let errors: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  errors = vi.spyOn(console, 'error');
  spring.attach.mockClear();
  stubMatchMedia();
  return () => {
    expect(errors).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  };
});

const key = (element: Element, name: string) => fireEvent.keyDown(element, { key: name });

describe('GlassButton', () => {
  it('is a real button of glass, type button by default, that clicks', () => {
    const click = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    render(<GlassButton ref={ref} onClick={click}>Continue</GlassButton>);
    const button = screen.getByRole('button', { name: 'Continue' });
    expect(button).toBe(ref.current);
    expect(button.getAttribute('type')).toBe('button');
    expect(button.dataset.glassRenderer).toBe('fallback');
    expect(button.querySelector('[data-glass-backdrop]')).not.toBeNull();
    expect(button.hasAttribute('data-glass-focus')).toBe(true);
    fireEvent.click(button);
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('is a pill, and keeps type submit when asked for one', () => {
    render(<GlassButton type="submit">Send</GlassButton>);
    const button = screen.getByRole('button');
    expect(button.getAttribute('type')).toBe('submit');
    expect(button.style.borderRadius).toBe('999px');
  });

  it('disabled: native disabled, no click, no spring', async () => {
    const click = vi.fn();
    render(
      <>
        <GlassButton data-testid="on">On</GlassButton>
        <GlassButton disabled onClick={click}>
          Off
        </GlassButton>
      </>,
    );
    await waitFor(() => expect(spring.attach).toHaveBeenCalledTimes(1));
    expect(spring.attach).toHaveBeenCalledWith(screen.getByTestId('on'), { elasticity: 1 });
    const off = screen.getByRole('button', { name: 'Off' }) as HTMLButtonElement;
    expect(off.disabled).toBe(true);
    fireEvent.click(off);
    expect(click).not.toHaveBeenCalled();
  });

  it('colours its text for the theme, and the stylesheet comes with it, in the head', () => {
    render(
      <GlassProvider theme="dark">
        <div data-testid="row">
          <GlassButton>Dark</GlassButton>
          <GlassButton>Second</GlassButton>
        </div>
      </GlassProvider>,
    );
    expect(screen.getAllByRole('button')[0].style.getPropertyValue('--glass-ink')).toBe('#fff');
    // React 19 hoists the sheet into the head (as data-href); under React 18 the library puts it
    // there itself once mounted (review: a copy before every component, and `:first-child`,
    // `* + *` and `space-y` of the page matched it).
    const sheet = document.head.querySelector('style[data-href="ultra-real-liquid-glass"],style[data-glass-components]');
    expect(sheet?.textContent).toContain('[data-glass-focus]:focus-visible');
    expect([...screen.getByTestId('row').children].map((child) => child.tagName)).toEqual(['BUTTON', 'BUTTON']);
  });
});

describe('GlassPanel', () => {
  it('renders the element it is given, with the glass and its content', () => {
    render(
      <GlassPanel as="section" aria-label="Stats">
        <p>Body</p>
      </GlassPanel>,
    );
    const panel = screen.getByRole('region', { name: 'Stats' });
    expect(panel.tagName).toBe('SECTION');
    expect(panel.dataset.glassUi).toBe('panel');
    expect(within(panel).getByText('Body')).toBeTruthy();
  });

  it('takes the props of the element it renders: href on a link, action on a form', () => {
    const ref = createRef<HTMLAnchorElement>();
    render(
      <>
        <GlassPanel as="a" href="#stats" ref={ref}>
          Stats
        </GlassPanel>
        <GlassPanel as="form" action="/send" aria-label="Send">
          Form
        </GlassPanel>
        {/* @ts-expect-error a div takes no href */}
        <GlassPanel href="#nowhere">Div</GlassPanel>
      </>,
    );
    const link = screen.getByRole('link', { name: 'Stats' });
    expect(link).toBe(ref.current);
    expect(link.getAttribute('href')).toBe('#stats');
    expect(screen.getByRole('form', { name: 'Send' }).getAttribute('action')).toBe('/send');
  });
});

describe('GlassToggle', () => {
  it('is a native checkbox with the switch role, labelled by its text, toggled by click and Space', () => {
    const change = vi.fn();
    render(<GlassToggle onCheckedChange={change}>Wi-Fi</GlassToggle>);
    const toggle = screen.getByRole('switch', { name: 'Wi-Fi' }) as HTMLInputElement;
    expect(toggle.type).toBe('checkbox');
    expect(toggle.checked).toBe(false);
    fireEvent.click(screen.getByText('Wi-Fi'));
    expect(toggle.checked).toBe(true);
    expect(change).toHaveBeenLastCalledWith(true);
    fireEvent.click(toggle);
    expect(toggle.checked).toBe(false);
    expect(change).toHaveBeenLastCalledWith(false);
  });

  it('starts with the knob at the end it belongs to, before any frame', () => {
    render(<GlassToggle defaultChecked aria-label="On" />);
    const knob = screen.getByRole('switch').parentElement?.querySelector<HTMLElement>('[data-glass-knob]');
    expect(knob?.style.transform).toMatch(/^translateX\(20\.00px\)/);
  });

  it('follows `checked` when controlled', () => {
    function Controlled() {
      const [on, setOn] = useState(false);
      return (
        <>
          <GlassToggle checked={on} onCheckedChange={() => undefined} aria-label="Fixed" />
          <button type="button" onClick={() => setOn(true)}>
            set
          </button>
        </>
      );
    }
    render(<Controlled />);
    const toggle = screen.getByRole('switch') as HTMLInputElement;
    fireEvent.click(toggle);
    expect(toggle.checked).toBe(false);
    fireEvent.click(screen.getByText('set'));
    expect(toggle.checked).toBe(true);
  });

  it('springs the track from the input, so Space squeezes it as a press does', async () => {
    render(<GlassToggle>Wi-Fi</GlassToggle>);
    const toggle = screen.getByRole('switch');
    await waitFor(() =>
      expect(spring.attach).toHaveBeenCalledWith(toggle.parentElement, expect.objectContaining({ trigger: toggle })),
    );
    // Neither the glass of the track nor that of the knob attaches a spring of its own.
    expect(spring.attach).toHaveBeenCalledTimes(1);
  });

  it('has a knob of glass, hidden from assistive technology', () => {
    render(<GlassToggle defaultChecked aria-label="On" />);
    const knob = screen.getByRole('switch').parentElement?.querySelector<HTMLElement>('[data-glass-knob]');
    expect(knob?.dataset.glassUi).toBe('knob');
    expect(knob?.getAttribute('aria-hidden')).toBe('true');
    expect(knob?.querySelector('[data-glass-lens]')).not.toBeNull();
  });

  it('disabled: the input is disabled and the track does not spring', async () => {
    render(<GlassToggle disabled>Locked</GlassToggle>);
    expect((screen.getByRole('switch') as HTMLInputElement).disabled).toBe(true);
    await act(() => Promise.resolve());
    expect(spring.attach).not.toHaveBeenCalled();
  });
});

describe('GlassSlider', () => {
  it('is a native range input whose glass thumb and fill follow the value', () => {
    const change = vi.fn();
    render(<GlassSlider aria-label="Volume" min={0} max={50} defaultValue={10} onValueChange={change} />);
    const slider = screen.getByRole('slider', { name: 'Volume' }) as HTMLInputElement;
    expect(slider.type).toBe('range');
    expect(slider.value).toBe('10');
    const thumb = slider.parentElement?.querySelector<HTMLElement>('[data-glass-ui="thumb"]');
    expect(thumb?.style.left).toBe('calc(0.2 * (100% - 44px))');
    fireEvent.change(slider, { target: { value: '40' } });
    expect(change).toHaveBeenLastCalledWith(40);
    expect(thumb?.style.left).toBe('calc(0.8 * (100% - 44px))');
  });

  it('puts the value on a step as the native input does, and draws the thumb where the input has it', () => {
    render(
      <>
        <GlassSlider aria-label="Half" min={0} max={5} step={1} />
        <GlassSlider aria-label="Tenths" min={0} max={1} step={0.1} value={0.33} onValueChange={() => undefined} />
        <GlassSlider aria-label="Odd" min={0} max={5} step={2} defaultValue={5} />
      </>,
    );
    const value = (name: string) => (screen.getByRole('slider', { name }) as HTMLInputElement).value;
    const thumb = (name: string) =>
      screen.getByRole('slider', { name }).parentElement?.querySelector<HTMLElement>('[data-glass-ui="thumb"]')?.style.left;
    // Half way is 2.5, a tie between two steps: the input rounds it up.
    expect(value('Half')).toBe('3');
    expect(thumb('Half')).toBe('calc(0.6 * (100% - 44px))');
    expect(value('Tenths')).toBe('0.3');
    expect(thumb('Tenths')).toBe('calc(0.3 * (100% - 44px))');
    // 5 lies past the last step of 2 from 0.
    expect(value('Odd')).toBe('4');
    expect(thumb('Odd')).toBe('calc(0.8 * (100% - 44px))');
  });

  it('disabled: dims the groove, and the thumb by its tint, never by opacity on the glass', () => {
    render(<GlassSlider aria-label="Locked" disabled defaultValue={20} />);
    const slider = screen.getByRole('slider') as HTMLInputElement;
    expect(slider.disabled).toBe(true);
    const thumb = slider.parentElement?.querySelector<HTMLElement>('[data-glass-ui="thumb"]');
    const lens = thumb?.querySelector<HTMLElement>('[data-glass-lens]');
    // Opacity on the lens or any element above it makes that element the root of its backdrop.
    for (let node: HTMLElement | null | undefined = lens; node && node !== document.body; node = node.parentElement) {
      expect(node.style.opacity).toBe('');
    }
    expect(slider.parentElement?.querySelector<HTMLElement>('[data-glass-track]')?.style.opacity).toBe('0.45');
  });

  it('springs the thumb from the input that takes the pointer', async () => {
    render(<GlassSlider aria-label="Level" />);
    const slider = screen.getByRole('slider');
    const thumb = slider.parentElement?.querySelector('[data-glass-ui="thumb"]');
    await waitFor(() => expect(spring.attach).toHaveBeenCalledWith(thumb, expect.objectContaining({ trigger: slider })));
    // The glass of the thumb does not attach a spring of its own.
    expect(spring.attach).toHaveBeenCalledTimes(1);
  });

  it('puts className and style on the outer element and the rest on the input', () => {
    render(<GlassSlider className="wide" style={{ width: 300 }} name="level" aria-label="Level" />);
    const slider = screen.getByRole('slider') as HTMLInputElement;
    expect(slider.name).toBe('level');
    expect(slider.parentElement?.className).toBe('wide');
    expect(slider.parentElement?.style.width).toBe('300px');
  });
});

const TABS = [
  { value: 'a', label: 'Alpha', content: 'Panel A' },
  { value: 'b', label: 'Beta', content: 'Panel B', disabled: true },
  { value: 'c', label: 'Gamma', content: 'Panel C' },
  { value: 'd', label: 'Delta', content: 'Panel D' },
];

describe('GlassTabs', () => {
  it('follows the tabs pattern: list, tabs, panels and their links', () => {
    render(<GlassTabs aria-label="Sections" tabs={TABS} />);
    const list = screen.getByRole('tablist', { name: 'Sections' });
    const tabs = within(list).getAllByRole('tab');
    expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false', 'false']);
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([0, -1, -1, -1]);
    const panel = screen.getByRole('tabpanel');
    expect(panel.textContent).toBe('Panel A');
    expect(panel.getAttribute('aria-labelledby')).toBe(tabs[0].id);
    expect(tabs[0].getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.tabIndex).toBe(0);
  });

  it('moves and selects with the arrows, Home and End, skipping disabled tabs and wrapping', () => {
    const change = vi.fn();
    render(<GlassTabs aria-label="Sections" tabs={TABS} onValueChange={change} />);
    const tabs = screen.getAllByRole('tab');
    tabs[0].focus();
    key(tabs[0], 'ArrowRight');
    expect(document.activeElement).toBe(tabs[2]);
    expect(tabs[2].getAttribute('aria-selected')).toBe('true');
    expect(change).toHaveBeenLastCalledWith('c');
    key(tabs[2], 'End');
    expect(document.activeElement).toBe(tabs[3]);
    key(tabs[3], 'ArrowRight');
    expect(document.activeElement).toBe(tabs[0]);
    key(tabs[0], 'ArrowLeft');
    expect(document.activeElement).toBe(tabs[3]);
    key(tabs[3], 'Home');
    expect(document.activeElement).toBe(tabs[0]);
    expect(screen.getByRole('tabpanel').textContent).toBe('Panel A');
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([0, -1, -1, -1]);
  });

  it('selects on click, and a controlled value wins', () => {
    const change = vi.fn();
    render(<GlassTabs aria-label="Sections" tabs={TABS} value="c" onValueChange={change} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Delta' }));
    expect(change).toHaveBeenCalledWith('d');
    expect(screen.getByRole('tab', { name: 'Gamma' }).getAttribute('aria-selected')).toBe('true');
  });

  it('slides the lens under the selected tab: a transform in multiples of its width', () => {
    render(<GlassTabs aria-label="Sections" tabs={TABS} defaultValue="c" />);
    const lens = screen.getByRole('tablist').querySelector<HTMLElement>('[data-glass-selection]');
    expect(lens?.style.transform).toMatch(/^translateX\(200\.00%\)/);
    expect(lens?.style.width).toBe('calc((100% - 8px) / 4)');
  });

  it('keeps the tab stop on an enabled tab when the selected one is disabled', () => {
    render(<GlassTabs aria-label="Sections" tabs={TABS} value="b" onValueChange={() => undefined} />);
    expect(screen.getAllByRole('tab').map((tab) => tab.tabIndex)).toEqual([0, -1, -1, -1]);
  });

  it('shapes the lens of the selection after its bar, under a provider and a preset as well', () => {
    render(
      <GlassProvider radius={8} elevation={2}>
        <GlassTabs aria-label="Sections" tabs={TABS} preset={{ tint: 0.22 }} />
      </GlassProvider>,
    );
    const bar = screen.getByRole('tablist');
    const lens = bar.querySelector<HTMLElement>('[data-glass-selection] > [data-glass-ui="selection"]');
    expect(bar.style.borderRadius).toBe('8px');
    // Corners concentric within the inset of 4 px, 0.04 over half the bar's tint, a third as high.
    expect(lens?.style.borderRadius).toBe('4px');
    expect(lens?.querySelector<HTMLElement>('[data-glass-lens]')?.style.backgroundColor).toBe('rgba(255, 255, 255, 0.15)');
    expect(bar.querySelector<HTMLElement>(':scope > [data-glass-backdrop]')?.style.boxShadow).toMatch(/ 24px 60px -16px /);
    expect(lens?.querySelector<HTMLElement>('[data-glass-backdrop]')?.style.boxShadow).toMatch(/ 8\.4px 21px -5\.6px /);
  });

  it('jumps instead of sliding under reduced motion', async () => {
    stubMatchMedia({ [REDUCED_MOTION]: true });
    render(<GlassTabs aria-label="Sections" tabs={TABS} />);
    const lens = screen.getByRole('tablist').querySelector<HTMLElement>('[data-glass-selection]');
    fireEvent.click(screen.getByRole('tab', { name: 'Delta' }));
    await waitFor(() => expect(lens?.style.transform).toMatch(/^translateX\(300\.00%\) scale\(1\.000,1\.000\)/));
  });
});

const ITEMS = [
  { value: 'home', label: 'Home', href: '#home' },
  { value: 'search', label: 'Search', href: '#search' },
  { value: 'menu', label: 'Menu' },
];

describe('GlassNav', () => {
  it('is a named navigation landmark with links, the current one marked', () => {
    render(<GlassNav aria-label="Main" items={ITEMS} defaultValue="search" />);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(nav.dataset.orientation).toBe('horizontal');
    expect(within(nav).getByRole('list')).toBeTruthy();
    expect(within(nav).getByRole('link', { name: 'Search' }).getAttribute('aria-current')).toBe('page');
    expect(within(nav).getByRole('link', { name: 'Home' }).hasAttribute('aria-current')).toBe(false);
    expect(within(nav).getByRole('button', { name: 'Menu' }).getAttribute('type')).toBe('button');
  });

  it('moves the current mark on click and reports it', () => {
    const change = vi.fn();
    render(<GlassNav aria-label="Main" items={ITEMS} orientation="vertical" onValueChange={change} />);
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    expect(change).toHaveBeenCalledWith('menu');
    expect(screen.getByRole('button', { name: 'Menu' }).getAttribute('aria-current')).toBe('page');
    const lens = screen.getByRole('navigation').querySelector<HTMLElement>('[data-glass-selection]');
    expect(lens?.style.height).toBe('calc((100% - 8px) / 3)');
  });
});
