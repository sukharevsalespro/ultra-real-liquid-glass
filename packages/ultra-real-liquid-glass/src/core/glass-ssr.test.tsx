import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Glass } from './glass';
import { frosted } from './presets';
import { GlassProvider } from './provider';

// Runs in Node, where touching window, document or navigator throws.

describe('<Glass> on the server', () => {
  it('renders the fallback markup: layers, tint and shadow', () => {
    const html = renderToString(<Glass className="chip">Label</Glass>);

    expect(html).toMatch(/^<div class="chip" data-glass-renderer="fallback" style="[^"]*">/);
    expect(html).toContain('border-radius:24px');
    expect(html).toContain('will-change:transform');
    expect(html).toContain('data-glass-backdrop=""');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('box-shadow:0 12px 30px -8px rgba(0,0,0,0.12)');
    expect(html).toContain('background-color:rgba(255,255,255,0.04)');
    expect(html).toMatch(/Label<\/div>$/);
  });

  it('blurs through the prefixed property only, which Chromium ignores', () => {
    const html = renderToString(<Glass />);

    expect(html).toContain('-webkit-backdrop-filter:blur(8px) saturate(1.2)');
    expect(html.replaceAll('-webkit-backdrop-filter', '')).not.toContain('backdrop-filter');
    expect(html).not.toContain('url(');
  });

  it('renders neither maps nor a highlight, which need the browser', () => {
    const html = renderToString(<Glass lightFollowsPointer />);

    expect(html).not.toContain('data-glass-light');
    expect(html).not.toContain('data-glass-band');
    expect(html).not.toContain('blob:');
    expect(html).not.toContain('<canvas');
  });

  it('applies presets, props and providers on the server as in the browser', () => {
    const html = renderToString(
      <GlassProvider theme="dark" lightAngle={90}>
        <Glass as="button" preset={frosted} tint={0.3} shape="squircle" radius={18} />
      </GlassProvider>,
    );

    expect(html).toMatch(/^<button data-glass-renderer="fallback"/);
    expect(html).toContain('-webkit-backdrop-filter:blur(14px) saturate(1.6)');
    expect(html).toContain('background-color:rgba(255,255,255,0.3)');
    expect(html).toContain('border-radius:18px;corner-shape:squircle');
    // The dark theme casts the darker shadow.
    expect(html).toContain('rgba(0,0,0,0.25)');
  });
});
