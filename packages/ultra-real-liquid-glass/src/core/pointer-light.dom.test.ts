import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { followLight, lightVector } from './pointer-light';

const visibility = vi.hoisted(() => ({ report: undefined as ((visible: boolean) => void) | undefined }));

vi.mock('./observe', () => ({
  observeVisibility: (_element: Element, listener: (visible: boolean) => void) => {
    visibility.report = listener;
    return () => undefined;
  },
}));

let pending: Map<number, FrameRequestCallback>;
let lastHandle = 0;
let clock = 1000;

/** Runs frames 16 ms apart until none is requested any more; returns how many ran. */
function settle(limit = 600): number {
  let frames = 0;
  while (pending.size > 0 && frames < limit) {
    const callbacks = [...pending.values()];
    pending.clear();
    clock += 16;
    for (const callback of callbacks) callback(clock);
    frames++;
  }
  return frames;
}

function frame(): void {
  const callbacks = [...pending.values()];
  pending.clear();
  clock += 16;
  for (const callback of callbacks) callback(clock);
}

function glass(left = 100, top = 100, width = 200, height = 60) {
  const host = document.createElement('div');
  host.getBoundingClientRect = () => ({ left, top, width, height }) as DOMRect;
  const writes: [number, number][] = [];
  const write = (x: number, y: number) => writes.push([x, y]);
  const read = () => writes[writes.length - 1] ?? [NaN, NaN];
  return { host, write, writes, read };
}

/** A follower of the pointer. */
const follow = (target: ReturnType<typeof glass>, restX: number, restY: number) =>
  followLight(target.host, target.write, restX, restY);

const movePointer = (clientX: number, clientY: number) =>
  window.dispatchEvent(new MouseEvent('pointermove', { clientX, clientY }));

beforeEach(() => {
  pending = new Map();
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    pending.set(++lastHandle, callback);
    return lastHandle;
  });
  vi.stubGlobal('cancelAnimationFrame', (handle: number) => {
    pending.delete(handle);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('lightVector', () => {
  it('measures the angle clockwise from straight up, with y pointing down', () => {
    const [topLeftX, topLeftY] = lightVector(-45);

    expect(topLeftX).toBeCloseTo(-Math.SQRT1_2, 12);
    expect(topLeftY).toBeCloseTo(-Math.SQRT1_2, 12);
    expect(lightVector(0)).toEqual([0, -1]);
    expect(lightVector(90)[0]).toBeCloseTo(1, 12);
    expect(lightVector(180)[1]).toBeCloseTo(1, 12);
  });
});

describe('followLight with a pointer that hovers', () => {
  it('writes the resting direction at once and then waits for the pointer', () => {
    const target = glass();
    const stop = follow(target, -0.7071, -0.7071);

    expect(target.writes).toEqual([[-0.7071, -0.7071]]);
    expect(pending.size).toBe(0);
    stop();
  });

  it('shows a new resting direction before the pointer has ever moved', () => {
    // The light angle changed on a touch screen or with the keyboard: the old follower stops,
    // a new one starts with the new rest, and no pointer position is known.
    const target = glass();
    follow(target, -0.7071, -0.7071)();
    const stop = follow(target, 0.7071, 0.7071);

    expect(target.read()).toEqual([0.7071, 0.7071]);
    stop();
  });

  it('turns the light towards the pointer gradually and comes to rest on it', () => {
    const target = glass();
    const { read } = target;
    const stop = follow(target, -0.7071, -0.7071);

    // Far to the right of the glass, level with its centre: the light should end at (1, 0).
    movePointer(1200, 130);
    frame();
    const [firstX, firstY] = read();
    // Turning clockwise, over the top, as a unit vector.
    expect(firstX).toBeGreaterThan(-0.7071);
    expect(firstX).toBeLessThan(0);
    expect(Math.hypot(firstX, firstY)).toBeCloseTo(1, 9);

    const frames = settle();
    const [x, y] = read();
    expect(x).toBeCloseTo(1, 2);
    expect(y).toBeCloseTo(0, 2);
    // Settled, the loop is idle: about half a second of frames, then none.
    expect(frames).toBeGreaterThan(10);
    expect(frames).toBeLessThan(120);
    expect(pending.size).toBe(0);
    stop();
  });

  it('turns along the shorter arc when the pointer jumps to the other side, without a leap', () => {
    // Review: blending the two directions as vectors passed through nothing, and the light
    // jumped 171° in one frame (from 180° to −9°).
    const target = glass();
    const { writes } = target;
    const stop = follow(target, -0.7071, -0.7071);
    const angle = ([x, y]: [number, number]) => (Math.atan2(x, -y) * 180) / Math.PI;
    const apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
    movePointer(200, 1200);
    settle();
    expect(apart(angle(target.read()), 180)).toBeLessThan(0.5);
    for (const [side, toward] of [
      [[200, -1200], 0],
      [[1400, 130], 90],
      [[-1100, 130], -90],
    ] as const) {
      const from = writes.length;
      movePointer(side[0], side[1]);
      settle();
      const turns = writes.slice(from - 1).map(angle);
      expect(apart(turns.at(-1) ?? 0, toward)).toBeLessThan(0.5);
      // Frames of 1/60 s (the first after a rest counts as that) and a time constant of 0.12 s: no
      // frame turns it by more than 1 − e^(−1/7.2) of the way, 23.3° of 180°.
      const steps = turns.slice(1).map((value, index) => apart(value, turns[index]));
      expect(Math.max(...steps)).toBeLessThanOrEqual(23.4);
      expect(steps.length).toBeGreaterThan(8);
    }
    stop();
  });

  it('wakes on the next pointer move and sleeps again', () => {
    const target = glass();
    const { read } = target;
    const stop = follow(target, -0.7071, -0.7071);
    movePointer(1200, 130);
    settle();

    movePointer(200, 900);
    expect(pending.size).toBe(1);
    settle();
    const [x, y] = read();
    expect(x).toBeCloseTo(0, 2);
    expect(y).toBeCloseTo(1, 2);
    expect(pending.size).toBe(0);
    stop();
  });

  it('eases back to the resting direction while the pointer is over the middle of the glass', () => {
    const target = glass();
    const { read } = target;
    const stop = follow(target, -0.7071, -0.7071);
    movePointer(1200, 130);
    settle();

    movePointer(200, 130);
    settle();
    const [x, y] = read();
    expect(x).toBeCloseTo(-0.7071, 2);
    expect(y).toBeCloseTo(-0.7071, 2);
    stop();
  });

  it('never makes the light longer than a unit vector, so the highlight cannot overshoot', () => {
    const target = glass();
    const { read } = target;
    const stop = follow(target, 0, -1);
    movePointer(100, 500);

    while (pending.size > 0) {
      frame();
      const [x, y] = read();
      expect(Math.hypot(x, y)).toBeLessThanOrEqual(1.0001);
    }
    expect(Math.hypot(...read())).toBeCloseTo(1, 2);
    stop();
  });

  it('moves every follower in the same frame, each towards the pointer from where it stands', () => {
    const left = glass(0, 100, 100, 60);
    const right = glass(900, 100, 100, 60);
    const stops = [left, right].map((target) => follow(target, 0, -1));

    movePointer(500, 130);
    expect(pending.size).toBe(1);
    settle();
    expect(left.read()[0]).toBeCloseTo(1, 2);
    expect(right.read()[0]).toBeCloseTo(-1, 2);
    for (const stop of stops) stop();
  });

  it('leaves an off-screen glass alone and catches up when it comes back', () => {
    const target = glass();
    const { read } = target;
    const stop = follow(target, 0, -1);
    visibility.report?.(false);

    movePointer(1200, 130);
    settle();
    expect(target.writes).toEqual([[0, -1]]);

    visibility.report?.(true);
    settle();
    expect(read()[0]).toBeCloseTo(1, 2);
    stop();
  });

  it('skips turns of less than a quarter of a degree and writes where it comes to rest', () => {
    const target = glass();
    const stop = follow(target, -0.7071, -0.7071);
    movePointer(1200, 130);
    settle();
    const before = target.writes.length;
    expect(before).toBeGreaterThan(10);

    // A pixel of pointer movement 1000 px away turns the light by 0.06°: one write, at rest.
    movePointer(1200, 131);
    settle();
    expect(target.writes.length).toBe(before + 1);
    const [x, y] = target.read();
    expect(Math.abs(Math.atan2(y, x) - Math.atan2(1, 1000))).toBeLessThan(0.003);
    stop();
  });

  it('stops listening when told to stop, and leaves putting the light back to its owner', () => {
    const target = glass();
    const stop = follow(target, -0.7071, -0.7071);
    movePointer(1200, 130);
    frame();
    const written = target.writes.length;

    stop();
    expect(target.writes).toHaveLength(written);
    expect(pending.size).toBe(0);
    movePointer(100, 900);
    expect(pending.size).toBe(0);
  });
});

describe('followLight on a touch screen', () => {
  const touch = (type: 'pointerdown' | 'pointermove', clientX: number, clientY: number) =>
    window.dispatchEvent(new MouseEvent(type, { clientX, clientY }));
  const angle = ([x, y]: number[]) => (Math.atan2(x, -y) * 180) / Math.PI;

  it('stays still without a touch: no timer, no frame', () => {
    // A light that swayed by itself made the browser redraw every glass ten times a second:
    // 11 frames a second on the owner's phone at rest (08.12.2026).
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval'] });
    const target = glass();
    const stop = follow(target, ...lightVector(-45));
    // Towards where the last pointer of the page was, if any, then still.
    settle();
    const written = target.writes.length;
    vi.advanceTimersByTime(7000);
    expect(settle()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(target.writes).toHaveLength(written);
    stop();
    vi.useRealTimers();
  });

  it('turns towards the finger that touches, and stays where it was left', () => {
    const target = glass(100, 100, 200, 60);
    const stop = follow(target, ...lightVector(-45));
    // A finger to the right of the glass, level with its centre.
    touch('pointerdown', 1200, 130);
    settle();
    expect(angle(target.read())).toBeCloseTo(90, 0);
    touch('pointermove', 200, -900);
    settle();
    expect(angle(target.read())).toBeCloseTo(0, 0);
    const written = target.writes.length;
    // The finger is gone: nothing more to write, no frame asked for.
    expect(settle()).toBe(0);
    expect(target.writes).toHaveLength(written);
    stop();
    expect(pending.size).toBe(0);
  });
});
