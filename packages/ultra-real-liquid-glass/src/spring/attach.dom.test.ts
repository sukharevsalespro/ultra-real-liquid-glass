import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachGlassSpring } from './index';

// The frame loop of the core is driven by hand: `frames(n)` runs n frames of 1/60 s.
let pending: Map<number, FrameRequestCallback>;
let handle = 0;
let clock = 0;
let visibility: ((entries: { target: Element; isIntersecting: boolean }[]) => void) | undefined;

function frames(count: number): string[] {
  const seen: string[] = [];
  for (let index = 0; index < count && pending.size > 0; index++) {
    clock += 1000 / 60;
    const callbacks = [...pending.values()];
    pending.clear();
    for (const callback of callbacks) callback(clock);
    seen.push(host.style.transform);
  }
  return seen;
}

/** Scale along x and y of a `matrix(a, b, c, d, 0, 0)` transform, and its shear. */
function matrix(transform: string) {
  const match = /matrix\(([^)]+)\)/.exec(transform);
  if (!match) return { x: 1, y: 1, shear: 0 };
  const [a, b, , d] = match[1].split(',').map(Number);
  return { x: a, y: d, shear: b };
}

function pointer(type: string, x: number, y: number, time: number, target: EventTarget = host, id = 1) {
  const event = new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerId: id, button: 0 });
  Object.defineProperty(event, 'timeStamp', { value: time });
  target.dispatchEvent(event);
}

let host: HTMLElement;

beforeEach(() => {
  pending = new Map();
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    pending.set(++handle, callback);
    return handle;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => pending.delete(id));
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: typeof visibility) {
        visibility = callback;
      }
      observe() {}
      unobserve() {}
    },
  );
  host = document.createElement('button');
  Object.defineProperty(host, 'offsetWidth', { value: 168 });
  Object.defineProperty(host, 'offsetHeight', { value: 52 });
  document.body.append(host);
});

afterEach(() => {
  frames(600);
  host.remove();
  vi.unstubAllGlobals();
});

describe('attachGlassSpring', () => {
  it('squeezes on a press with a bounce, rings down on release and stops asking for frames', () => {
    const detach = attachGlassSpring(host, { elasticity: 1 });
    pointer('pointerdown', 50, 20, 0);
    const pressed = frames(60).map((transform) => matrix(transform).x);
    // Squeezed by 7 CSS px on the long side, 168 px: down to 0.958, past it and back.
    const deepest = Math.min(...pressed);
    expect(deepest).toBeLessThan(1 - 7 / 168);
    expect(pressed[pressed.length - 1]).toBeCloseTo(1 - 7 / 168, 3);
    expect(pending.size).toBe(0);

    pointer('pointerup', 50, 20, 1000);
    const released = frames(120).map((transform) => matrix(transform).x);
    // Past rest on the way back (the bounce), then rest, with the transform removed.
    expect(Math.max(...released)).toBeGreaterThan(1.01);
    expect(host.style.transform).toBe('');
    expect(pending.size).toBe(0);
    detach();
  });

  it('stretches along the velocity of a drag, within a limit, and lets go with a wobble', () => {
    const detach = attachGlassSpring(host, { elasticity: 1 });
    pointer('pointerdown', 50, 20, 0);
    frames(30);
    // A fast drag to the right: 30 px every 10 ms, 3000 px/s.
    for (let step = 1; step <= 10; step++) {
      pointer('pointermove', 50 + 30 * step, 20, step * 10, window);
      frames(1);
    }
    const dragged = matrix(host.style.transform);
    expect(dragged.x).toBeGreaterThan(dragged.y);
    expect(Math.abs(dragged.shear)).toBeLessThan(1e-3);
    // The stretch aims at most 12 CSS px out on the long side; the spring may swing a quarter past it.
    const squeeze = 1 - 7 / 168;
    expect(dragged.x / squeeze).toBeLessThanOrEqual(1 + (1.3 * 12) / 168);

    // A diagonal drag turns the axis: the shear term appears.
    for (let step = 11; step <= 20; step++) {
      pointer('pointermove', 350 + 30 * (step - 10), 20 + 30 * (step - 10), step * 10, window);
      frames(1);
    }
    expect(matrix(host.style.transform).shear).toBeGreaterThan(0.005);

    pointer('pointerup', 650, 320, 210, window);
    // Released along the diagonal, the stretch swings through rest into a squeeze along it.
    const after = frames(120).map((transform) => matrix(transform));
    expect(after.some(({ shear }) => shear < 0)).toBe(true);
    expect(host.style.transform).toBe('');
    expect(pending.size).toBe(0);
    detach();
  });

  it('gives back the inline transform the element had and removes everything on detach', () => {
    host.style.transform = 'translateX(10px)';
    const detach = attachGlassSpring(host, { elasticity: 1 });
    pointer('pointerdown', 50, 20, 0);
    frames(2);
    expect(host.style.transform).toMatch(/^translateX\(10px\) matrix\(/);
    detach();
    expect(host.style.transform).toBe('translateX(10px)');
    expect(pending.size).toBe(0);
    pointer('pointerdown', 50, 20, 10);
    expect(pending.size).toBe(0);
  });

  it('keeps the transform a stylesheet gives the element under its own, and the inline one empty at rest', () => {
    // Review: a dialog centred by a class with translate(-50%, -50%) jumped by half its size on a press.
    const sheet = document.createElement('style');
    sheet.textContent = '.centred { transform: translate(-50%, -50%); }';
    document.head.append(sheet);
    host.className = 'centred';
    const detach = attachGlassSpring(host, { elasticity: 1 });
    try {
      pointer('pointerdown', 50, 20, 0);
      frames(2);
      expect(host.style.transform.replaceAll(' ', '')).toMatch(/^translate\(-50%,-50%\)matrix\(/);
      pointer('pointerup', 50, 20, 40);
      frames(120);
      expect(host.style.transform).toBe('');
    } finally {
      detach();
      sheet.remove();
      host.className = '';
    }
  });

  it('squeezes on Space and Enter like on a press', () => {
    const detach = attachGlassSpring(host, { elasticity: 1 });
    host.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    frames(60);
    expect(matrix(host.style.transform).x).toBeLessThan(1);
    host.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true }));
    frames(120);
    expect(host.style.transform).toBe('');
    // A space typed into a field inside the glass does not squeeze it.
    const field = document.createElement('input');
    host.append(field);
    field.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(pending.size).toBe(0);
    detach();
  });

  it('answers a press in nested glass with the innermost element only', () => {
    const outer = document.createElement('div');
    document.body.append(outer);
    outer.append(host);
    const detachOuter = attachGlassSpring(outer, { elasticity: 1 });
    const detachInner = attachGlassSpring(host, { elasticity: 1 });
    pointer('pointerdown', 50, 20, 0);
    frames(10);
    expect(host.style.transform).toMatch(/matrix/);
    expect(outer.style.transform).toBe('');
    pointer('pointerup', 50, 20, 100, window);
    detachInner();
    detachOuter();
    outer.remove();
  });

  it('listens on the trigger and moves the host, and ignores a disabled trigger', () => {
    const input = document.createElement('input');
    document.body.append(input);
    const detach = attachGlassSpring(host, { elasticity: 1, trigger: input });
    pointer('pointerdown', 10, 10, 0, input);
    frames(10);
    expect(matrix(host.style.transform).x).toBeLessThan(1);
    pointer('pointerup', 10, 10, 100, window);
    frames(120);
    input.disabled = true;
    pointer('pointerdown', 10, 10, 200, input);
    expect(pending.size).toBe(0);
    detach();
    input.remove();
  });

  it('snaps to rest and stops when the element leaves the screen', () => {
    const detach = attachGlassSpring(host, { elasticity: 1 });
    pointer('pointerdown', 50, 20, 0);
    frames(3);
    expect(host.style.transform).not.toBe('');
    visibility?.([{ target: host, isIntersecting: false }]);
    frames(1);
    expect(host.style.transform).toBe('');
    expect(pending.size).toBe(0);
    detach();
  });

  it('ends a key press when the key comes up anywhere, when focus leaves, or when the page hides', () => {
    const detach = attachGlassSpring(host, { elasticity: 1 });
    const press = (key: string) => host.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    // Enter opens a dialog that takes the focus: the key comes up on another element.
    const dialog = document.createElement('div');
    document.body.append(dialog);
    press('Enter');
    frames(30);
    expect(matrix(host.style.transform).x).toBeLessThan(1);
    dialog.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
    frames(120);
    expect(host.style.transform).toBe('');

    // Space held, then Tab moves the focus on.
    press(' ');
    frames(30);
    host.dispatchEvent(new FocusEvent('blur'));
    frames(120);
    expect(host.style.transform).toBe('');

    press(' ');
    frames(30);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    vi.restoreAllMocks();
    frames(120);
    expect(host.style.transform).toBe('');

    // Not stuck: the pointer presses it again.
    pointer('pointerdown', 50, 20, 0);
    frames(60);
    expect(matrix(host.style.transform).x).toBeCloseTo(1 - 7 / 168, 3);
    pointer('pointerup', 50, 20, 1000, window);
    frames(120);
    expect(host.style.transform).toBe('');
    dialog.remove();
    detach();
  });

  it('leaves a press on a control inside the glass to the control', () => {
    const detach = attachGlassSpring(host, { elasticity: 1 });
    const field = document.createElement('input');
    const link = document.createElement('a');
    link.href = '#x';
    link.append(document.createElement('span'));
    host.append(field, link);
    pointer('pointerdown', 10, 10, 0, field);
    pointer('pointerdown', 10, 10, 10, link.firstChild as Element);
    expect(pending.size).toBe(0);
    expect(host.style.transform).toBe('');
    detach();
  });

  it('stands down when a drag inside a pane selects its text, and keeps a button pressed', () => {
    const pane = document.createElement('div');
    Object.defineProperty(pane, 'offsetWidth', { value: 300 });
    const text = document.createElement('p');
    text.textContent = '1.50';
    pane.append(text);
    document.body.append(pane);
    const label = document.createElement('span');
    label.textContent = 'Press';
    host.append(label);
    const detachPane = attachGlassSpring(pane, { elasticity: 1 });
    const detachButton = attachGlassSpring(host, { elasticity: 1 });
    // The pointer goes down, moves on, and the browser selects the text under it.
    const select = (element: Element, start: number) => {
      pointer('pointerdown', 50, 20, start, element);
      frames(10);
      document.getSelection()?.selectAllChildren(element);
      document.dispatchEvent(new Event('selectionchange'));
      for (let step = 1; step <= 5; step++) {
        pointer('pointermove', 50 + 30 * step, 20, start + step * 10, window);
        frames(1);
      }
      frames(120);
    };

    select(text, 0);
    expect(pane.style.transform).toBe('');
    document.getSelection()?.removeAllRanges();
    pointer('pointerup', 200, 20, 100, window);

    // WebKit selects the label of a button dragged with the mouse; the button is pressed all the same.
    select(label, 1000);
    expect(host.style.transform).toMatch(/matrix/);
    document.getSelection()?.removeAllRanges();
    pointer('pointerup', 200, 20, 1100, window);
    frames(120);
    detachButton();
    detachPane();
    pane.remove();
  });

  it('comes to rest whatever spring it is given: no damping, or a stiffness that is not a number', () => {
    for (const given of [{ damping: 0 }, { stiffness: Number.NaN }, { damping: 1e6 }, { mass: -1, damping: -3 }]) {
      const detach = attachGlassSpring(host, { elasticity: 1, ...given });
      pointer('pointerdown', 50, 20, 0);
      frames(30);
      pointer('pointerup', 50, 20, 500, window);
      const after = frames(100_000);
      // At most the 3 s of SETTLE_LIMIT, at 60 frames a second, and never a transform of NaN.
      expect(after.length).toBeLessThanOrEqual(3 * 60 + 2);
      expect(after.some((transform) => transform.includes('NaN'))).toBe(false);
      expect(host.style.transform).toBe('');
      expect(pending.size).toBe(0);
      detach();
    }
  });

  it('scales the response with elasticity', () => {
    const depth = (elasticity: number) => {
      const detach = attachGlassSpring(host, { elasticity });
      pointer('pointerdown', 50, 20, 0);
      frames(90);
      const x = matrix(host.style.transform).x;
      pointer('pointerup', 50, 20, 2000, window);
      frames(240);
      detach();
      return 1 - x;
    };
    expect(depth(2)).toBeCloseTo(2 * depth(1), 3);
  });
});
