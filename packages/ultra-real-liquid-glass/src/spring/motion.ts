import { addFrameTask, removeFrameTask } from '../core/frame';
import type { FrameTask } from '../core/frame';
import type { SpringConfig } from './integrator';
import { springAtRest, stepSpring } from './integrator';
import { watchVisibility } from './visibility';

/** Damping ratio 0.62: one overshoot of about a tenth of the way, then rest within half a second. */
export const MOTION_SPRING: SpringConfig = { stiffness: 380, damping: 24, mass: 1 };

export interface Motion {
  /** Sends the value to `target`, along the spring or, with `animate` false, at once. */
  to(target: number, animate: boolean): void;
  stop(): void;
}

/**
 * One value on a spring, written through `write` on every frame of the shared loop until it
 * rests. Used for what slides inside the components (the knob of a toggle, the lens of the
 * selected tab); `element` is what has to be on screen for the motion to play.
 */
export function springMotion(
  element: Element,
  write: (value: number, velocity: number) => void,
  start: number,
): Motion {
  let value = start;
  let velocity = 0;
  let goal = start;
  let visible = true;
  const tick: FrameTask = (_time, delta) => {
    let done = !visible;
    if (!done) {
      [value, velocity] = stepSpring(value, velocity, goal, delta, MOTION_SPRING);
      done = springAtRest(value - goal, velocity);
    }
    if (done) {
      value = goal;
      velocity = 0;
    }
    write(value, velocity);
    return !done;
  };
  const unwatch = watchVisibility(element, (seen) => {
    visible = seen;
  });
  return {
    to(target, animate) {
      goal = target;
      if (animate) {
        addFrameTask(tick);
      } else {
        removeFrameTask(tick);
        value = goal;
        velocity = 0;
        write(value, 0);
      }
    },
    stop() {
      unwatch();
      removeFrameTask(tick);
    },
  };
}
