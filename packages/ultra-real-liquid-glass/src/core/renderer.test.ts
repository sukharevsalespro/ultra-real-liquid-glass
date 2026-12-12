import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isChromiumEngine } from './renderer';

const UA = {
  chrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36',
  chromeAndroid:
    'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36',
  edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0',
  headless:
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/159.0.8154.6 Safari/537.36',
  firefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:159.0) Gecko/20100101 Firefox/159.0',
  safari:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15',
  safariIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1',
  chromeIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/159.0.8154.10 Mobile/15E148 Safari/604.1',
  firefoxIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/159.0 Mobile/15E148 Safari/605.1.15',
  edgeIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 EdgiOS/159.0.0.0 Mobile/15E148 Safari/605.1.15',
};

describe('isChromiumEngine', () => {
  it.each(['chrome', 'chromeAndroid', 'edge', 'headless'] as const)('accepts %s', (name) => {
    expect(isChromiumEngine({ userAgent: UA[name] })).toBe(true);
  });

  it.each(['firefox', 'safari', 'safariIos', 'chromeIos', 'firefoxIos', 'edgeIos'] as const)(
    'rejects %s',
    (name) => {
      expect(isChromiumEngine({ userAgent: UA[name] })).toBe(false);
    },
  );

  it('trusts the Chromium brand of userAgentData over a user agent string that hides it', () => {
    const userAgentData = { brands: [{ brand: 'Not A;Brand' }, { brand: 'Chromium' }] };

    expect(isChromiumEngine({ userAgent: 'Mozilla/5.0 (reduced)', userAgentData })).toBe(true);
  });

  it('falls back to the user agent string when userAgentData names no engine', () => {
    expect(isChromiumEngine({ userAgent: UA.chrome, userAgentData: { brands: [] } })).toBe(true);
    expect(isChromiumEngine({ userAgent: UA.firefox, userAgentData: {} })).toBe(false);
  });
});

describe('renderer choice', () => {
  const mounted = { requested: 'auto', hasSource: false, mounted: true, reducedTransparency: false } as const;

  async function rendererIn(userAgent: string) {
    vi.resetModules();
    vi.stubGlobal('navigator', { userAgent });
    return import('./renderer');
  }

  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is the fallback on the server and while hydrating, whatever was requested', async () => {
    // No navigator is stubbed here: the server path must not look at the browser at all.
    const { baseRenderer, wantsWebGL } = await import('./renderer');

    for (const requested of ['auto', 'svg', 'webgl', 'fallback'] as const) {
      const request = { ...mounted, requested, hasSource: true, mounted: false };
      expect(baseRenderer(request)).toBe('fallback');
      expect(wantsWebGL(request)).toBe(false);
    }
  });

  it('bends the live backdrop in Chromium', async () => {
    const { baseRenderer } = await rendererIn(UA.chromeAndroid);

    expect(baseRenderer(mounted)).toBe('svg');
    expect(baseRenderer({ ...mounted, requested: 'svg' })).toBe('svg');
  });

  it('falls back in Firefox and Safari, even when svg is requested by hand', async () => {
    for (const userAgent of [UA.firefox, UA.safari, UA.chromeIos]) {
      const { baseRenderer } = await rendererIn(userAgent);

      expect(baseRenderer(mounted)).toBe('fallback');
      expect(baseRenderer({ ...mounted, requested: 'svg' })).toBe('fallback');
    }
  });

  it('obeys an explicit fallback and prefers-reduced-transparency in Chromium', async () => {
    const { baseRenderer } = await rendererIn(UA.chrome);

    expect(baseRenderer({ ...mounted, requested: 'fallback' })).toBe('fallback');
    expect(baseRenderer({ ...mounted, reducedTransparency: true })).toBe('fallback');
  });

  it('detects the engine once and keeps the answer', async () => {
    const { baseRenderer } = await rendererIn(UA.chrome);
    expect(baseRenderer(mounted)).toBe('svg');

    vi.stubGlobal('navigator', { userAgent: UA.firefox });
    expect(baseRenderer(mounted)).toBe('svg');
  });

  it('asks for WebGL only with a backdrop source, and not when told svg or fallback', async () => {
    const { wantsWebGL } = await rendererIn(UA.firefox);
    const withSource = { ...mounted, hasSource: true };

    expect(wantsWebGL(withSource)).toBe(true);
    expect(wantsWebGL({ ...withSource, requested: 'webgl' })).toBe(true);
    expect(wantsWebGL({ ...mounted, requested: 'webgl' })).toBe(false);
    expect(wantsWebGL({ ...withSource, requested: 'svg' })).toBe(false);
    expect(wantsWebGL({ ...withSource, requested: 'fallback' })).toBe(false);
    expect(wantsWebGL({ ...withSource, reducedTransparency: true })).toBe(false);
  });
});
