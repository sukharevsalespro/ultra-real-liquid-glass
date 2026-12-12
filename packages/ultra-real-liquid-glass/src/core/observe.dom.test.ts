import { afterEach, describe, expect, it, vi } from 'vitest';

// The observers are created lazily and shared by every element, so the constructors are
// replaced before the module is loaded and the instances are kept to drive them.
const observers = vi.hoisted(() => {
  class Recorder<Entry> {
    callback: (entries: Entry[]) => void;
    observed = new Set<Element>();
    constructor(callback: (entries: Entry[]) => void) {
      this.callback = callback;
      instances.push(this as Recorder<unknown>);
    }
    observe(element: Element) {
      this.observed.add(element);
    }
    unobserve(element: Element) {
      this.observed.delete(element);
    }
    disconnect() {
      this.observed.clear();
    }
  }
  const instances: Recorder<unknown>[] = [];
  return { Recorder, instances };
});

vi.stubGlobal('ResizeObserver', observers.Recorder);
vi.stubGlobal('IntersectionObserver', observers.Recorder);

const { observeSize, observeViewportCut, observeVisibility } = await import('./observe');

function element(rect: Partial<DOMRect> = {}): HTMLElement {
  const node = document.createElement('div');
  node.getBoundingClientRect = () => ({ top: 0, left: 0, width: 100, height: 40, ...rect }) as DOMRect;
  document.body.append(node);
  return node;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('observeSize', () => {
  it('serves every element from one ResizeObserver and lets go of each on its own', () => {
    const first = element();
    const second = element();
    const stopFirst = observeSize(first, () => undefined);
    const stopSecond = observeSize(second, () => undefined);
    const resize = observers.instances.find((instance) => instance.observed.has(first));

    expect(resize?.observed.has(second)).toBe(true);
    stopFirst();
    expect(resize?.observed.has(first)).toBe(false);
    expect(resize?.observed.has(second)).toBe(true);
    stopSecond();
    expect(resize?.observed.size).toBe(0);
  });

  it('reports the border box, and nothing to a listener that has stopped', () => {
    const node = element();
    const listener = vi.fn();
    const stop = observeSize(node, listener);
    const resize = observers.instances.find((instance) => instance.observed.has(node));
    const entry = { target: node, borderBoxSize: [{ inlineSize: 240, blockSize: 160 }] };

    resize?.callback([entry]);
    expect(listener).toHaveBeenCalledWith(240, 160);
    stop();
    resize?.callback([entry]);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('observeVisibility', () => {
  it('reports entering and leaving the viewport and stops observing when told to', () => {
    const node = element();
    const listener = vi.fn();
    const stop = observeVisibility(node, listener);
    const intersection = observers.instances.find(
      (instance) => instance.observed.has(node) && instance !== observers.instances[0],
    );

    intersection?.callback([{ target: node, isIntersecting: false }]);
    intersection?.callback([{ target: node, isIntersecting: true }]);
    expect(listener.mock.calls).toEqual([[false], [true]]);
    stop();
    expect(intersection?.observed.has(node)).toBe(false);
  });
});

describe('observeViewportCut', () => {
  const viewport = Object.assign(new EventTarget(), { scale: 1, offsetTop: 0, offsetLeft: 0 });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.stubGlobal('ResizeObserver', observers.Recorder);
    vi.stubGlobal('IntersectionObserver', observers.Recorder);
  });

  it('reports a glass cut by the top or left edge of a pinch-zoomed page, and only then', () => {
    vi.stubGlobal('visualViewport', viewport);
    Object.assign(viewport, { scale: 1, offsetTop: 0, offsetLeft: 0 });
    const top = { value: 50 };
    const node = element();
    node.getBoundingClientRect = () => ({ top: top.value, left: 200, width: 240, height: 160 }) as DOMRect;
    const listener = vi.fn();
    const stop = observeViewportCut(node, listener);
    expect(listener).not.toHaveBeenCalled();

    // Zoomed in twice and panned 100 px down: the glass starts 50 px above what is on screen.
    Object.assign(viewport, { scale: 2, offsetTop: 100 });
    viewport.dispatchEvent(new Event('resize'));
    expect(listener.mock.calls).toEqual([[true]]);

    // Scrolled so that it starts inside the screen; cut only by the bottom edge, which is fine.
    top.value = 120;
    window.dispatchEvent(new Event('scroll'));
    expect(listener.mock.calls).toEqual([[true], [false]]);

    // Back to no zoom: never cut.
    top.value = 50;
    Object.assign(viewport, { scale: 1, offsetTop: 0 });
    viewport.dispatchEvent(new Event('scroll'));
    expect(listener).toHaveBeenCalledTimes(2);

    stop();
    Object.assign(viewport, { scale: 2, offsetTop: 100 });
    viewport.dispatchEvent(new Event('resize'));
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
