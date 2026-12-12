import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GlassButton, GlassGroup, GlassNav, GlassPanel, GlassSlider, GlassTabs, GlassToggle } from './index';

// Server render, without a DOM: every component renders its markup and its stylesheet, with the
// knob and the lenses already where the state puts them.

describe('components on the server', () => {
  it('render without a window, with their roles, state and stylesheet', () => {
    const html = renderToString(
      <GlassGroup>
        <GlassPanel>
          <GlassTabs aria-label="Period" tabs={[{ value: 'a', label: 'A', content: 'One' }, { value: 'b', label: 'B', content: 'Two' }]} defaultValue="b" />
          <GlassToggle defaultChecked>Wi-Fi</GlassToggle>
          <GlassSlider aria-label="Level" defaultValue={25} />
          <GlassButton>Go</GlassButton>
        </GlassPanel>
        <GlassNav aria-label="Main" items={[{ value: 'home', label: 'Home', href: '/' }]} />
      </GlassGroup>,
    );
    expect(html).toContain('role="tablist"');
    expect(html).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*>B</);
    expect(html).toMatch(/type="checkbox" role="switch"[^>]*checked/);
    expect(html).toContain('type="range"');
    expect(html).toContain('value="25"');
    expect(html).toContain('translateX(20.00px)');
    expect(html).toContain('translateX(100.00%)');
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('[data-glass-focus]:focus-visible');
    expect(html).toContain('data-glass-renderer="fallback"');
  });

  it('make the parts of the controls glass: a clear knob over the colour of a switch that is on, a grey lens when disabled', () => {
    const lenses = (html: string) => [...html.matchAll(/data-glass-lens="" style="([^"]*)"/g)].map(([, style]) => style);
    const on = renderToString(<GlassToggle defaultChecked aria-label="On" />);
    const off = renderToString(<GlassToggle aria-label="Off" />);
    // The same neutral glass on and off; the accent lies under it and shows only when on.
    expect(lenses(on)[0]).toBe(lenses(off)[0]);
    expect(lenses(on)[0]).toContain('background-color:rgba(255,255,255,0.1)');
    expect(on).toContain('data-glass-fill="" style="opacity:1"');
    expect(off).toContain('data-glass-fill="" style="opacity:0"');
    // The knob: no tint at all, on or off.
    for (const html of [on, off]) expect(lenses(html)[1]).not.toContain('background-color');

    const [, lockedKnob] = lenses(renderToString(<GlassToggle disabled aria-label="Locked" />));
    const [lockedThumb] = lenses(renderToString(<GlassSlider disabled aria-label="Locked" />));
    for (const dim of [lockedKnob, lockedThumb]) expect(dim).toContain('color-mix(in srgb,#8b9099 30%,transparent)');
  });
});
