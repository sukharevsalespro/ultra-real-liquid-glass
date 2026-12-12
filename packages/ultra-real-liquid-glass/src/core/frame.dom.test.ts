import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FrameTask } from './frame';
import { addFrameTask, removeFrameTask } from './frame';

let pending: Map<number, FrameRequestCallback>;
let lastHandle = 0;

function frame(time: number): void {
  const callbacks = [...pending.values()];
  pending.clear();
  for (const callback of callbacks) callback(time);
}

/** A task that runs for the given number of frames and records what it was called with. */
function taskFor(frames: number) {
  const calls: [time: number, delta: number][] = [];
  const task: FrameTask = (time, delta) => {
    calls.push([time, delta]);
    return calls.length < frames;
  };
  return { task, calls };
}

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

describe('frame loop', () => {
  it('requests one frame for any number of tasks and runs each task once per frame', () => {
    const first = taskFor(2);
    const second = taskFor(2);
    addFrameTask(first.task);
    addFrameTask(second.task);
    addFrameTask(first.task);

    expect(pending.size).toBe(1);
    frame(1000);
    expect(first.calls).toHaveLength(1);
    expect(second.calls).toHaveLength(1);
    expect(pending.size).toBe(1);
    frame(1016);
  });

  it('stops asking for frames when the last task retires', () => {
    const short = taskFor(1);
    const long = taskFor(3);
    addFrameTask(short.task);
    addFrameTask(long.task);

    frame(1000);
    expect(pending.size).toBe(1);
    frame(1016);
    expect(pending.size).toBe(1);
    frame(1032);
    expect(pending.size).toBe(0);
    expect(short.calls).toHaveLength(1);
    expect(long.calls).toHaveLength(3);
  });

  it('passes the time between frames in seconds, a nominal frame first, never more than 0.1 s', () => {
    const { task, calls } = taskFor(4);
    addFrameTask(task);

    frame(5000);
    frame(5020);
    frame(5045);
    frame(9000);
    expect(calls[0]).toEqual([5000, 1 / 60]);
    expect(calls[1][1]).toBeCloseTo(0.02, 10);
    expect(calls[2][1]).toBeCloseTo(0.025, 10);
    expect(calls[3][1]).toBe(0.1);
  });

  it('starts again from a nominal frame after it has been idle', () => {
    const before = taskFor(1);
    addFrameTask(before.task);
    frame(1000);
    expect(pending.size).toBe(0);

    const after = taskFor(1);
    addFrameTask(after.task);
    frame(60_000);
    expect(after.calls[0]).toEqual([60_000, 1 / 60]);
  });

  it('cancels the pending frame when the last task is removed', () => {
    const { task, calls } = taskFor(5);
    addFrameTask(task);
    removeFrameTask(task);

    expect(pending.size).toBe(0);
    frame(1000);
    expect(calls).toHaveLength(0);
  });

  it('does not call a task that an earlier task removed in the same frame', () => {
    const victim = taskFor(5);
    const remover: FrameTask = () => {
      removeFrameTask(victim.task);
      return false;
    };
    addFrameTask(remover);
    addFrameTask(victim.task);

    frame(1000);
    expect(victim.calls).toHaveLength(0);
    expect(pending.size).toBe(0);
  });

  it('retires a task by its return value even if it added itself again during the run', () => {
    let runs = 0;
    const task: FrameTask = () => {
      runs++;
      if (runs === 1) addFrameTask(task);
      return false;
    };
    addFrameTask(task);

    frame(1000);
    expect(pending.size).toBe(0);
    expect(runs).toBe(1);
  });

  it('retires a task that throws and keeps the others running', () => {
    const steady = taskFor(3);
    const broken: FrameTask = () => {
      throw new Error('broken task');
    };
    addFrameTask(broken);
    addFrameTask(steady.task);

    expect(() => frame(1000)).toThrow('broken task');
    expect(pending.size).toBe(1);
    frame(1016);
    frame(1032);
    frame(1048);
    expect(steady.calls).toHaveLength(3);
    expect(pending.size).toBe(0);
  });
});
