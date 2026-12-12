import { describe, expect, it } from 'vitest';
import type { GlassEnvironment } from './environment';
import type { GlassOptions } from './options';
import { resolveGlassOptions } from './options';
import type { SurfaceInput } from './surface';
import { chooseText, lightGradients, plateVeil, surfaceStyles, tintOpacity } from './surface';

const browser: GlassEnvironment = {
  mounted: true,
  reducedMotion: false,
  reducedTransparency: false,
  moreContrast: false,
  darkScheme: false,
  dpr: 2,
};
const server: GlassEnvironment = { ...browser, mounted: false, dpr: 1 };
const stops = [
  { position: 0, x: 0, y: -1 },
  { position: 90, x: 1, y: 0 },
  { position: 180, x: 0, y: 1 },
  { position: 270, x: -1, y: 0 },
];
const assets = {
  filterId: 'urlg-7',
  lightUrl: 'blob:test/light',
  bandUrl: 'blob:test/band',
  stops,
  margin: 0,
  bezel: 20,
};

function styles(
  own: GlassOptions = {},
  rest: Partial<Omit<SurfaceInput, 'options'>> = {},
) {
  return surfaceStyles({
    options: resolveGlassOptions(undefined, own),
    environment: browser,
    renderer: 'svg',
    ...rest,
  });
}

describe('backdrop filter of the lens', () => {
  it('is only the prefixed blur on the server, which Safari applies and Chromium ignores', () => {
    const { lens } = styles({}, { environment: server, renderer: 'fallback' });

    expect(lens.WebkitBackdropFilter).toBe('blur(8px) saturate(1.2)');
    expect(lens.backdropFilter).toBeUndefined();
  });

  it('is the blur in both spellings once the fallback is the chosen renderer', () => {
    const { lens } = styles({}, { renderer: 'fallback' });

    expect(lens.WebkitBackdropFilter).toBe('blur(8px) saturate(1.2)');
    expect(lens.backdropFilter).toBe('blur(8px) saturate(1.2)');
  });

  it('never blurs less than the fallback needs and never caps what frost asks for', () => {
    expect(styles({ frost: 3 }, { renderer: 'fallback' }).lens.backdropFilter).toBe('blur(8px) saturate(1.2)');
    expect(styles({ frost: 20 }, { renderer: 'fallback' }).lens.backdropFilter).toBe('blur(20px) saturate(1.2)');
  });

  it('carries no blur and no url() in the SVG renderer until the filter exists', () => {
    const { lens } = styles();

    expect(lens.backdropFilter).toBe('saturate(1.2)');
    expect(lens.WebkitBackdropFilter).toBeUndefined();
  });

  it('references the filter by id before the saturation; frost is inside the filter', () => {
    expect(styles({}, { assets }).lens.backdropFilter).toBe('url(#urlg-7) saturate(1.2)');
    expect(styles({ frost: 6 }, { assets }).lens.backdropFilter).toBe('url(#urlg-7) saturate(1.2)');
    // Until there is a filter, frost is a plain blur.
    expect(styles({ frost: 6 }).lens.backdropFilter).toBe('blur(6px) saturate(1.2)');
    expect(styles({ saturation: 1 }, { assets }).lens.backdropFilter).toBe('url(#urlg-7)');
  });

  it('drops url() while there is no filter for the current size', () => {
    expect(styles({}, { assets: { ...assets, filterId: undefined } }).lens.backdropFilter).toBe('saturate(1.2)');
  });

  it('never hands url() to a renderer other than svg', () => {
    for (const renderer of ['fallback', 'webgl'] as const) {
      const { lens } = styles({}, { renderer, assets });

      expect(lens.backdropFilter ?? '').not.toContain('url(');
      expect(lens.WebkitBackdropFilter ?? '').not.toContain('url(');
    }
  });

  it('is absent under WebGL, where the canvas draws the backdrop', () => {
    const { lens } = styles({}, { renderer: 'webgl', assets });

    expect(lens.backdropFilter).toBeUndefined();
    expect(lens.WebkitBackdropFilter).toBeUndefined();
  });
});

describe('tint', () => {
  it('is white in either theme: glass reflects a little at normal incidence', () => {
    expect(styles().lens.backgroundColor).toBe('rgba(255,255,255,0.04)');
    expect(styles({ tint: 0.1 }).lens.backgroundColor).toBe('rgba(255,255,255,0.1)');
    expect(styles({ tint: 0.1, theme: 'dark' }).lens.backgroundColor).toBe('rgba(255,255,255,0.1)');
  });

  it('mixes a custom colour at the tint strength', () => {
    expect(styles({ tint: 0.3, tintColor: 'rgb(0 122 255)' }).lens.backgroundColor).toBe(
      'color-mix(in srgb,rgb(0 122 255) 30%,transparent)',
    );
  });

  it('is absent at zero', () => {
    expect(styles({ tint: 0 }).lens.backgroundColor).toBeUndefined();
  });

  it('is not raised by minTint, which belongs to the halo behind text', () => {
    expect(tintOpacity(resolveGlassOptions(undefined, { tint: 0.05, minTint: 0.4 }), browser)).toBe(0.05);
  });
});

describe('halo behind text', () => {
  // Blink and Gecko unless a test says otherwise: there the halo has its stroke.
  const halo = (own: GlassOptions = {}, rest: Partial<Omit<SurfaceInput, 'options'>> = {}) => {
    const { host } = styles(own, { strokeHalo: true, ...rest });
    return [host.WebkitTextStroke, host.paintOrder, host.textShadow];
  };

  const GLOW = (colour: string, scale = 1) =>
    [4, 4, 4, 10]
      .map((blur) => `0 0 ${blur}px rgba(${colour},${Math.min(1, scale)})`)
      .concat(`0 0 18px rgba(${colour},${Math.round(50 * scale) / 100})`)
      .join(',');

  it('is a soft glow with a faint stroke inside it, white around dark text and black around light', () => {
    expect(halo()).toEqual(['3px rgba(255,255,255,0.25)', 'stroke fill', GLOW('255,255,255')]);
    expect(halo({ theme: 'dark' })).toEqual(['3px rgba(0,0,0,0.08)', 'stroke fill', GLOW('0,0,0')]);
    const dark = { ...browser, darkScheme: true };
    expect(halo({ theme: 'auto' }, { environment: dark })[0]).toBe('3px rgba(0,0,0,0.08)');
  });

  it('never ends in a hard outline: the stroke stays fainter than the glow it sits in', () => {
    // Review: a stroke of 0.6, and later one of 0.3 under a glow of 3 px, ended in a line that
    // read as a sticker outline around the text. The glow is at full strength where it ends.
    const strokeOpacity = (own: GlassOptions) => Number(/,([\d.]+)\)$/.exec(String(halo(own)[0]))?.[1]);
    for (const theme of ['light', 'dark'] as const) {
      expect(strokeOpacity({ theme })).toBeLessThanOrEqual(0.25);
      expect(strokeOpacity({ theme, minTint: 1 })).toBeLessThanOrEqual(0.42);
      expect(String(halo({ theme })[2])).not.toMatch(/ [0-3]px /);
    }
  });

  it('scales every part with minTint', () => {
    expect(halo({ minTint: 0.3 })).toEqual(['3px rgba(255,255,255,0.13)', 'stroke fill', GLOW('255,255,255', 0.5)]);
  });

  it('lays the tint of the body over the WebGL canvas, which would hide the lens behind it', () => {
    const { lens, tint } = styles({}, { renderer: 'webgl' });
    expect(lens.backgroundColor).toBeUndefined();
    expect(tint?.backgroundColor).toBe('rgba(255,255,255,0.04)');
    expect(styles({}, { renderer: 'svg' }).tint).toBeUndefined();
    expect(styles({ tint: 0 }, { renderer: 'webgl' }).tint).toBeUndefined();
  });

  it('leaves the glass itself clear: there is no veil layer in the lens', () => {
    const all = styles({}, { assets });
    expect(Object.keys(all)).not.toContain('scrim');
    expect(all.lens.backgroundColor).toBe('rgba(255,255,255,0.04)');
  });

  const SHADOWS_ONLY = `0 0 2px rgba(255,255,255,1),${GLOW('255,255,255')}`;

  it('is there from the server render on, as shadows only until the engine is known', () => {
    // The server cannot tell WebKit, where a stroke under a shadow drops the shadow; the first
    // client render matches it, and the stroke comes after mount where the engine allows.
    expect(halo({}, { environment: server, renderer: 'fallback', strokeHalo: false })).toEqual([
      undefined,
      undefined,
      SHADOWS_ONLY,
    ]);
  });

  it('is shadows hugging the glyphs in WebKit, without the stroke that would cancel them', () => {
    expect(halo({}, { strokeHalo: false })).toEqual([undefined, undefined, SHADOWS_ONLY]);
  });

  it('is absent at zero and where the tint or the surface already carry the text', () => {
    expect(halo({ minTint: 0 })).toEqual([undefined, undefined, undefined]);
    expect(halo({}, { environment: { ...browser, moreContrast: true } })).toEqual([undefined, undefined, undefined]);
    expect(halo({}, { environment: { ...browser, reducedTransparency: true }, renderer: 'fallback' })).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

});

/** WCAG 2.2 contrast, straight from its definitions, independent of the library. */
const toLinear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const toValue = (luminance: number) =>
  luminance <= 0.0031308 ? 12.92 * luminance : 1.055 * luminance ** (1 / 2.4) - 0.055;
const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
/** A backdrop of relative luminance `under` seen through 4 % of white, under a veil of black or white. */
function veiled(under: number, veil: number, white: boolean, tint = 0.04): number {
  const value = toValue(under) * (1 - tint) + tint;
  return toLinear(white ? value + (1 - value) * veil : value * (1 - veil));
}
const WHITE = 1;
const NEAR_BLACK = toLinear(17 / 255);

describe('text over a backdrop the WebGL renderer measured', () => {
  const tint = 0.04;
  /** Contrast of the chosen text with the worst tenth of the backdrop, under the chosen veil. */
  function worst(backdrop: { mean: number; low: number; high: number }, text?: number) {
    const choice = chooseText(backdrop, tint, undefined, text);
    const colour = text ?? (choice.light ? WHITE : NEAR_BLACK);
    const under = choice.light ? backdrop.high : backdrop.low;
    return { ...choice, contrast: ratio(colour, veiled(under, choice.veil, !choice.light)) };
  }

  it('gives white text no halo over a dark slate and dark text no halo over paper', () => {
    expect(chooseText({ mean: 0.015, low: 0.012, high: 0.02 }, tint)).toEqual({ light: true, veil: 0 });
    expect(chooseText({ mean: 0.8, low: 0.75, high: 0.85 }, tint)).toEqual({ light: false, veil: 0 });
  });

  it('holds a bright slice through a dark slate with dark text and a white halo, not by the mean', () => {
    // The mean, 0.2, is what the old rule read: it gave white text, 1.3:1 on the slice (review).
    const slice = { mean: 0.2, low: 0.015, high: 0.85 };
    const choice = worst(slice);

    expect(choice.light).toBe(false);
    expect(choice.contrast).toBeGreaterThanOrEqual(4.5);
    // White text would have needed the stronger veil, black over the slice.
    const white = 1 - toValue(1.05 / 4.5 - 0.05) / (toValue(0.85) * 0.96 + 0.04);
    expect(choice.veil).toBeLessThan(white);
    expect(chooseText(slice, tint).veil).toBeGreaterThan(0.3);
  });

  it('reaches 4.5:1 against the worst tenth of any backdrop, with the weaker of the two veils', () => {
    for (let low = 0; low <= 1; low += 0.05) {
      for (let high = low; high <= 1; high += 0.05) {
        const backdrop = { mean: (low + high) / 2, low, high };
        const choice = worst(backdrop);
        expect(choice.contrast).toBeGreaterThanOrEqual(4.5);
        const other = chooseText(backdrop, tint, !choice.light);
        expect(choice.veil).toBeLessThanOrEqual(other.veil + 0.05);
      }
    }
  });

  it('does not flip between white and dark text over the crossing point', () => {
    // Grey of relative luminance 0.17, which the white tint of the body lifts to the crossing:
    // either colour needs a veil of about 0.02.
    const grey = { mean: 0.173, low: 0.17, high: 0.176 };
    expect(chooseText(grey, tint, true).light).toBe(true);
    expect(chooseText(grey, tint, false).light).toBe(false);
    expect(worst(grey).contrast).toBeGreaterThanOrEqual(4.5);
    // Further off the crossing the better colour wins whatever was shown.
    expect(chooseText({ mean: 0.4, low: 0.35, high: 0.45 }, tint, true).light).toBe(false);
  });

  it('sizes the halo for a colour the page set on the text, on the side that needs less of it', () => {
    // Near-black text of the page over the slate: only a white veil can carry it.
    const slate = { mean: 0.015, low: 0.012, high: 0.02 };
    const ink = toLinear(16 / 255) * 0.2126 + toLinear(19 / 255) * 0.7152 + toLinear(26 / 255) * 0.0722;
    const forced = worst(slate, ink);
    expect(forced.light).toBe(false);
    expect(forced.veil).toBeGreaterThan(0.3);
    expect(forced.contrast).toBeGreaterThanOrEqual(4.5);
  });
});

describe('text colour and the plate under the text', () => {
  const measured = (light: boolean, veil: number, haloLight = light, plate = true) => ({
    light,
    halo: { light: haloLight, veil, plate },
  });

  it('publishes the chosen colour as --glass-text over a measured backdrop, and the theme’s elsewhere', () => {
    expect(styles({}, { renderer: 'webgl', text: measured(true, 0) }).host['--glass-text']).toBe('#fff');
    expect(styles({}, { renderer: 'webgl', text: measured(false, 0) }).host['--glass-text']).toBe('#111');
    // The theme decides where nothing was measured: README, `theme` is the colour of the text.
    expect(styles({}, { renderer: 'webgl' }).host['--glass-text']).toBe('#111');
    expect(styles({ theme: 'dark' }, { renderer: 'svg', text: measured(false, 0) }).host['--glass-text']).toBe('#fff');
    expect(styles({ theme: 'dark' }, { renderer: 'fallback' }).host['--glass-text']).toBe('#fff');
    expect(styles({}, { environment: server, renderer: 'fallback' }).host['--glass-text']).toBe('#111');
  });

  it('draws no halo over a measured backdrop, where the plate holds the text, and keeps it elsewhere', () => {
    expect(styles({}, { renderer: 'webgl', text: measured(true, 0.4), strokeHalo: true }).host.textShadow).toBeUndefined();
    expect(styles({}, { renderer: 'webgl', text: measured(true, 0.4), strokeHalo: true }).host.WebkitTextStroke).toBeUndefined();
    // Before the first reading the glass is drawn as elsewhere, with the halo of its theme.
    expect(styles({}, { renderer: 'webgl' }).host.textShadow).toContain('255,255,255');
  });

  it('publishes the plate as --glass-veil, opposite in colour to the text, whatever the theme says', () => {
    // Review: white text in a white halo under the default (light) theme, 1.8:1.
    const veil = (theme: 'light' | 'dark', light: boolean) =>
      styles({ theme }, { renderer: 'webgl', text: measured(light, 0.4) }).host['--glass-veil'];
    expect(veil('light', true)).toBe('rgba(0,0,0,0.4)');
    expect(veil('dark', false)).toBe('rgba(255,255,255,0.4)');
    expect(styles({}, { renderer: 'svg', text: measured(true, 0.4) }).host['--glass-veil']).toBeUndefined();
  });

  it('is as strong as the veil the blurred backdrop needs, scaled by minTint, and none without the plate', () => {
    const options = resolveGlassOptions(undefined, {});
    expect(plateVeil(options, { light: false, veil: 0.45, plate: true })).toBe(0.45);
    expect(plateVeil(resolveGlassOptions(undefined, { minTint: 0.3 }), { light: false, veil: 0.4, plate: true })).toBe(0.2);
    expect(plateVeil(resolveGlassOptions(undefined, { minTint: 1 }), { light: false, veil: 0.9, plate: true })).toBe(1);
    // The blur alone holds the text: the plate stays, with the least veil that draws it.
    expect(plateVeil(options, { light: true, veil: 0, plate: true })).toBe(0.01);
    expect(plateVeil(options, { light: true, veil: 0 })).toBe(0);
    expect(plateVeil(resolveGlassOptions(undefined, { minTint: 0 }), { light: true, veil: 0.5, plate: true })).toBe(0);
  });
});

describe('the tint of the body in the choice of the text', () => {
  const everywhere = [0, 0.02, 0.1, 0.2, 0.4, 0.7, 1];

  it('takes the black tint of the dark theme under prefers-contrast: more as black', () => {
    // Review: the white tint assumed for it gave #111 on black glass, 1.0:1.
    for (const low of everywhere) {
      for (const high of everywhere.filter((value) => value >= low)) {
        const choice = chooseText({ mean: (low + high) / 2, low, high }, 0.7, undefined, undefined, 0);
        expect(choice.light).toBe(true);
        expect(choice.veil).toBe(0);
        const shown = toValue(high) * 0.3;
        expect(ratio(WHITE, toLinear(shown))).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('takes a dark tintColor as dark and a light one as light', () => {
    const paper = { mean: 0.85, low: 0.8, high: 0.9 };
    const slate = { mean: 0.012, low: 0.01, high: 0.015 };
    // Review: #000 at 0.7 over paper gave #111 text (1.9:1), #fff at 0.7 over the slate white (1.8:1).
    expect(chooseText(paper, 0.7, undefined, undefined, 0).light).toBe(true);
    expect(chooseText(slate, 0.7, undefined, undefined, 1).light).toBe(false);
    // A navy tint (#0b1f3a) at 0.6 over paper: light text, with whatever veil 4.5:1 needs.
    const navy = 0.2126 * toLinear(11 / 255) + 0.7152 * toLinear(31 / 255) + 0.0722 * toLinear(58 / 255);
    const choice = chooseText(paper, 0.6, undefined, undefined, navy);
    expect(choice.light).toBe(true);
    const shown = toValue(paper.high) * 0.4 + toValue(navy) * 0.6;
    expect(ratio(WHITE, toLinear(shown * (1 - choice.veil)))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('the plate where the backdrop under the text is busy', () => {
  it('chooses for the blurred backdrop once the sharp one asks for a veil', () => {
    // An evening photograph: lights of 0.9 in a dark of 0.01, under the text pixel by pixel; blurred,
    // the lights fade into the dark.
    const evening = { mean: 0.05, low: 0.01, high: 0.9, soft: { low: 0.02, high: 0.09 } };
    const choice = chooseText(evening, 0.04);
    expect(choice.plate).toBe(true);
    expect(choice.light).toBe(true);
    expect(choice.veil).toBeLessThan(chooseText({ ...evening, soft: undefined }, 0.04).veil);
    expect(ratio(WHITE, veiled(0.09, choice.veil, false))).toBeGreaterThanOrEqual(4.5);
  });

  it('needs no plate where the text holds over the sharp backdrop', () => {
    const slate = { mean: 0.012, low: 0.01, high: 0.015, soft: { low: 0.011, high: 0.013 } };
    expect(chooseText(slate, 0.04)).toEqual({ light: true, veil: 0 });
  });
});

describe('prefers-contrast: more', () => {
  const environment = { ...browser, moreContrast: true };

  it('raises the tint to a level that clears AAA over any backdrop, and keeps a stronger one', () => {
    expect(styles({}, { environment }).lens.backgroundColor).toBe('rgba(255,255,255,0.7)');
    expect(styles({ theme: 'dark' }, { environment }).lens.backgroundColor).toBe('rgba(0,0,0,0.7)');
    expect(styles({ tint: 0.9 }, { environment }).lens.backgroundColor).toBe('rgba(255,255,255,0.9)');
  });

  it('draws a border in the colour of the text on a layer above the highlight', () => {
    expect(styles({}, { environment }).frame?.boxShadow).toBe('inset 0 0 0 1.5px rgba(0,0,0,0.65)');
    expect(styles({ theme: 'dark' }, { environment }).frame?.boxShadow).toBe(
      'inset 0 0 0 1.5px rgba(255,255,255,0.75)',
    );
    expect(styles().frame).toBeUndefined();
  });
});

describe('prefers-reduced-transparency', () => {
  const environment = { ...browser, reducedTransparency: true };

  it('turns the glass into an opaque matte surface with no backdrop filter at all', () => {
    const light = styles({}, { environment, renderer: 'fallback', assets }).lens;
    const dark = styles({ theme: 'dark' }, { environment, renderer: 'fallback', assets }).lens;

    expect(light.backgroundColor).toBe('rgb(244,245,247)');
    expect(dark.backgroundColor).toBe('rgb(30,31,34)');
    for (const lens of [light, dark]) {
      expect(lens.backdropFilter).toBeUndefined();
      expect(lens.WebkitBackdropFilter).toBeUndefined();
    }
  });

  it('keeps a custom tint colour, laid over the matte surface instead of the backdrop', () => {
    const { lens } = styles({ tint: 0.3, tintColor: '#0a84ff' }, { environment, renderer: 'fallback' });

    expect(lens.backgroundColor).toBe('color-mix(in srgb,#0a84ff 30%,rgb(244,245,247))');
  });
});

describe('light', () => {
  it('puts the light direction on the line layer as a unit vector, x right and y down', () => {
    const at = (lightAngle: number) => {
      const { light } = styles({ lightAngle }, { assets });
      return [light?.['--glass-light-x'], light?.['--glass-light-y']];
    };

    expect(at(-45)).toEqual(['-0.7071', '-0.7071']);
    expect(at(0)).toEqual(['0.0000', '-1.0000']);
    expect(at(90)).toEqual(['1.0000', '-0.0000']);
    expect(at(180).map(Number)).toEqual([0, 1]);
  });

  it('has no highlight layers until the light maps are ready', () => {
    expect(styles().light).toBeUndefined();
    expect(styles().band).toBeUndefined();
  });

  it('masks the line and the band with their maps, paints each with its lobe and scales both by specular', () => {
    const { light, band } = styles({ specular: 0.6, lightAngle: 0 }, { assets });
    const [line, across] = lightGradients(stops, 0, -1);

    expect(light).toMatchObject({
      backgroundImage: line,
      maskImage: 'url("blob:test/light")',
      WebkitMaskImage: 'url("blob:test/light")',
      maskSize: '100% 100%',
      WebkitMaskSize: '100% 100%',
      opacity: 0.6,
    });
    expect(band).toMatchObject({ backgroundImage: across, maskImage: 'url("blob:test/band")', opacity: 0.6 });
    // Light from above: the line lights the top and half as much the bottom, the band both alike.
    expect(line).toBe('conic-gradient(#ffffffff 0.0deg,#ffffff00 90.0deg,#ffffff80 180.0deg,#ffffff00 270.0deg)');
    expect(across).toContain('#ffffffff 180.0deg');
  });

  it('drops the highlight layers at zero specular', () => {
    expect(styles({ specular: 0 }, { assets }).light).toBeUndefined();
    expect(styles({ specular: 0 }, { assets }).band).toBeUndefined();
  });

  it('leaves the lens and its shadow out of it: nothing there depends on the light', () => {
    const left = styles({ lightAngle: -90 }, { assets });
    const right = styles({ lightAngle: 90 }, { assets });

    expect(left.lens).toEqual(right.lens);
    expect(left.backdrop).toEqual(right.backdrop);
    expect(left.lens.boxShadow).toBeUndefined();
  });
});

describe('outer shadow', () => {
  it('is soft, falls straight down and scales with elevation', () => {
    expect(styles().backdrop.boxShadow).toBe('0 12px 30px -8px rgba(0,0,0,0.12)');
    expect(styles({ theme: 'dark' }).backdrop.boxShadow).toBe('0 12px 30px -8px rgba(0,0,0,0.25)');
    expect(styles({ elevation: 2 }).backdrop.boxShadow).toBe('0 24px 60px -16px rgba(0,0,0,0.12)');
  });

  it('disappears at zero elevation', () => {
    expect(styles({ elevation: 0 }).backdrop.boxShadow).toBeUndefined();
  });
});

describe('layers', () => {
  it('makes the host a containing block without setting its position', () => {
    const { host } = styles({ radius: 30 });

    expect(host).toMatchObject({ borderRadius: 30, cornerShape: undefined, willChange: 'transform', display: undefined });
    expect(host.position).toBeUndefined();
  });

  it('makes an inline element an inline block, so it can hold the layers', () => {
    expect(styles({}, { inline: true }).host.display).toBe('inline-block');
  });

  it('cuts the WebGL canvas to the outline with the lens', () => {
    expect(styles({}, { renderer: 'webgl', assets }).lens.overflow).toBe('hidden');
    expect(styles({}, { assets }).lens.overflow).toBeUndefined();
  });

  it('puts the backdrop behind the content and out of the way of the pointer', () => {
    const { backdrop } = styles();

    expect(backdrop).toMatchObject({ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 });
    expect(backdrop).toMatchObject({ zIndex: -1, pointerEvents: 'none', borderRadius: 'inherit' });
  });

  it('asks for superellipse corners on the host and hands them down to the layers', () => {
    const { host, backdrop, lens } = styles({ shape: 'squircle' });

    expect(host.cornerShape).toBe('squircle');
    expect(backdrop.cornerShape).toBe('inherit');
    expect(lens.cornerShape).toBe('inherit');
    expect(styles().backdrop.cornerShape).toBeUndefined();
  });

  it('needs neither a clip nor a frame layer for a lens of the size of the outline', () => {
    const { clip, frame, backdrop, lens } = styles({}, { assets });

    expect(clip).toBeUndefined();
    expect(frame).toBeUndefined();
    expect(backdrop.boxShadow).toBeDefined();
    expect(lens).toMatchObject({ top: 0, right: 0, bottom: 0, left: 0, borderRadius: 'inherit' });
  });

  it('puts the outer shadow and the contrast border on one frame layer when both are needed', () => {
    const { frame } = styles(
      { profile: 'concave' },
      { assets: { ...assets, margin: 17 }, environment: { ...browser, moreContrast: true } },
    );

    expect(frame?.boxShadow).toBe(`${styles().backdrop.boxShadow},inset 0 0 0 1.5px rgba(0,0,0,0.65)`);
  });

  it('grows the lens by the margin, clips it to the outline and moves the shadow after it', () => {
    const { clip, frame, backdrop, lens, canvas } = styles(
      { profile: 'concave', radius: 28 },
      { assets: { ...assets, margin: 17 } },
    );

    expect(lens).toMatchObject({ top: -17, right: -17, bottom: -17, left: -17, borderRadius: 45 });
    expect(clip).toMatchObject({ overflow: 'hidden', borderRadius: 'inherit', top: 0, left: 0 });
    expect(backdrop.boxShadow).toBeUndefined();
    expect(frame?.boxShadow).toBe(styles().backdrop.boxShadow);
    expect(canvas).toMatchObject({ top: 17, left: 17, width: 'calc(100% - 34px)' });
  });
});
