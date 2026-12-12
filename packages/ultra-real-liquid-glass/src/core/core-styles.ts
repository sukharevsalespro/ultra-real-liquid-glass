/**
 * The one stylesheet of the core, added once per document or shadow root, first in it.
 *
 * The core colours the text of the glass with `--glass-text`: by the theme (`light`: dark text,
 * `dark`: light text), the colour its halo is drawn for, and over a backdrop the WebGL renderer
 * measures, by the backdrop (core/surface.ts, `chooseText`). The rule sits in a cascade layer
 * declared before any other, so every style the page gives the glass element outranks it: a
 * class, an inline style, a layer of a framework, the stylesheet of the components. A colour set
 * that way stays, and over a measured backdrop the core then sizes the plate under the text for
 * that colour instead (use-glass.tsx). A colour the glass would only inherit does not: the text
 * and its halo are then of the theme, as the README promises (review: a copied
 * `<Glass theme="dark">` showed the page's black text in a black halo on a dark photograph).
 *
 * Native controls reset the inherited text-shadow of the halo in their UA style but not the
 * inherited -webkit-text-stroke, so a button or a select inside glass would show a bare outline
 * around its text (review of the components, Chromium, Firefox and WebKit): the second rule gives
 * them back their own, at zero specificity, so any style of the page wins.
 */
const CSS =
  '@layer ultra-real-liquid-glass{:where([data-glass-renderer]){color:var(--glass-text)}}' +
  ':where([data-glass-renderer]) :where(button,input,select,textarea){-webkit-text-stroke:0;paint-order:normal}';

const roots = /* @__PURE__ */ new WeakSet<Node>();

export function addCoreStyles(host: Element): void {
  const root = host.getRootNode();
  const target = typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot ? root : document.head;
  if (roots.has(target)) return;
  roots.add(target);
  const style = document.createElement('style');
  style.setAttribute('data-glass-core', '');
  style.textContent = CSS;
  target.prepend(style);
}

/**
 * Relative luminance of an opaque computed colour (`rgb()`, or `color(srgb …)` as Chromium gives
 * a `color-mix()`); undefined for anything else, a translucent colour included, whose look
 * depends on what lies under it, unless `translucent` asks for the colour alone (a tint).
 */
export function colourLuminance(colour: string, translucent?: boolean): number | undefined {
  const rgb = /^rgba?\(([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\)$/.exec(colour);
  const srgb = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+%?))?\)$/.exec(colour);
  const match = rgb ?? srgb;
  if (!match) return undefined;
  const alpha = match[4] === undefined ? 1 : match[4].endsWith('%') ? parseFloat(match[4]) / 100 : Number(match[4]);
  if (alpha < 1 && !translucent) return undefined;
  const scale = rgb ? 255 : 1;
  const [red, green, blue] = [match[1], match[2], match[3]].map((channel) => {
    const value = Number(channel) / scale;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}
