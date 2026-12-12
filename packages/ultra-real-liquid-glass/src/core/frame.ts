/**
 * Runs once per animation frame with the frame time in ms and the time since the previous frame
 * in seconds. Returns true to be called again on the next frame; anything else retires the task.
 */
export type FrameTask = (time: number, delta: number) => boolean;

/** A tab that was in the background resumes with one huge delta; no animation should see it. */
const MAX_DELTA = 0.1;
const NOMINAL_DELTA = 1 / 60;

const tasks = /* @__PURE__ */ new Set<FrameTask>();
let handle = 0;
let previous = 0;
let ticking = false;

function tick(time: number): void {
  const delta = previous ? Math.min((time - previous) / 1000, MAX_DELTA) : NOMINAL_DELTA;
  previous = time;
  handle = 0;
  ticking = true;
  try {
    for (const task of [...tasks]) {
      if (!tasks.has(task)) continue;
      let again = false;
      try {
        again = task(time, delta);
      } finally {
        // A task that threw is retired as well; the others keep their frames.
        if (!again) tasks.delete(task);
      }
    }
  } finally {
    ticking = false;
    if (tasks.size > 0) handle = requestAnimationFrame(tick);
    else previous = 0;
  }
}

/**
 * Adds a task to the one requestAnimationFrame loop of the library. Adding a task that is
 * already running changes nothing, so it doubles as "wake up". The loop runs only while there
 * are tasks: when the last one retires, no frame is requested.
 */
export function addFrameTask(task: FrameTask): void {
  tasks.add(task);
  if (!handle && !ticking) handle = requestAnimationFrame(tick);
}

export function removeFrameTask(task: FrameTask): void {
  tasks.delete(task);
  if (tasks.size === 0 && handle) {
    cancelAnimationFrame(handle);
    handle = 0;
    previous = 0;
  }
}
