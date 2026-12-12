import { act, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGlassEnvironment } from './environment';
import {
  DARK_SCHEME,
  MORE_CONTRAST,
  REDUCED_MOTION,
  REDUCED_TRANSPARENCY,
  stubMatchMedia,
} from './test/media';

function Probe() {
  return <output>{JSON.stringify(useGlassEnvironment())}</output>;
}

const shown = () => JSON.parse(screen.getByRole('status').textContent ?? '');

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useGlassEnvironment', () => {
  it('reads every preference and the pixel ratio once mounted', () => {
    stubMatchMedia({ [REDUCED_MOTION]: true, [MORE_CONTRAST]: true });
    vi.stubGlobal('devicePixelRatio', 2.625);
    render(<Probe />);

    expect(shown()).toEqual({
      mounted: true,
      reducedMotion: true,
      reducedTransparency: false,
      moreContrast: true,
      darkScheme: false,
      dpr: 2.625,
    });
  });

  it('follows a preference that changes while the page is open', () => {
    const media = stubMatchMedia();
    render(<Probe />);
    expect(shown().reducedTransparency).toBe(false);

    act(() => media.set(REDUCED_TRANSPARENCY, true));
    expect(shown().reducedTransparency).toBe(true);

    act(() => media.set(DARK_SCHEME, true));
    expect(shown()).toMatchObject({ reducedTransparency: true, darkScheme: true });

    act(() => media.set(REDUCED_TRANSPARENCY, false));
    expect(shown().reducedTransparency).toBe(false);
  });

  it('picks up a new pixel ratio when the viewport is resized by zoom', () => {
    stubMatchMedia();
    vi.stubGlobal('devicePixelRatio', 1);
    render(<Probe />);
    expect(shown().dpr).toBe(1);

    act(() => {
      vi.stubGlobal('devicePixelRatio', 1.5);
      window.dispatchEvent(new Event('resize'));
    });
    expect(shown().dpr).toBe(1.5);
  });

  it('reports nothing about the browser in a server render, whatever the browser says', () => {
    stubMatchMedia({ [REDUCED_MOTION]: true, [REDUCED_TRANSPARENCY]: true, [DARK_SCHEME]: true });
    vi.stubGlobal('devicePixelRatio', 3);

    const html = renderToString(<Probe />).replaceAll('&quot;', '"');
    expect(html).toContain(
      JSON.stringify({
        mounted: false,
        reducedMotion: false,
        reducedTransparency: false,
        moreContrast: false,
        darkScheme: false,
        dpr: 1,
      }),
    );
  });

  it('stops listening when the last consumer unmounts and reads afresh for the next one', () => {
    const media = stubMatchMedia();
    const first = render(<Probe />);
    const second = render(<Probe />);
    expect(media.listenerCount()).toBe(4);

    first.unmount();
    expect(media.listenerCount()).toBe(4);
    second.unmount();
    expect(media.listenerCount()).toBe(0);

    media.set(MORE_CONTRAST, true);
    render(<Probe />);
    expect(shown().moreContrast).toBe(true);
  });
});
