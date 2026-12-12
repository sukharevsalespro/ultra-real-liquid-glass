import { addFrameTask, removeFrameTask } from '../core/frame';
import type { FrameTask } from '../core/frame';
import type { SpringConfig } from './integrator';
import { restingSpring, springAtRest, stepSpring } from './integrator';
import { watchVisibility } from './visibility';

/** Damping ratio 0.39: about three swings a second, each a quarter of the one before. */
export const PRESS_SPRING: SpringConfig = { stiffness: 420, damping: 16, mass: 1 };
/** How far the long side moves in on a press and out at full stretch, CSS px at elasticity 1. */
const SQUEEZE = 7;
const STRETCH = 12;
/** Pointer speed in px/s at which the stretch reaches 63 % of its limit. */
const SPEED = 700;
/** Time constant of the pointer velocity, s: how long a pointer that stopped keeps the stretch. */
const MEMORY = 0.06;
/**
 * Seconds without input after which a spring still moving is put at rest. The springs of the
 * library rest within a second; this only bounds a spring given a damping ratio near the floor
 * of `restingSpring` or a damping far above critical, which creeps towards rest for minutes.
 */
const SETTLE_LIMIT = 3;
/**
 * Elements inside the glass that answer a press themselves. A press that starts on one is theirs:
 * a field, a link or a native button inside a panel does not squeeze the panel.
 */
const CONTROLS = 'a[href],button,input,select,textarea,label,summary,[contenteditable]:not([contenteditable="false"])';

export interface GlassSpringAttachOptions extends Partial<SpringConfig> {
  /** Strength of the response, above 0. */
  elasticity: number;
  /** The element that takes the pointer and the keys, when it is not the one that moves. */
  trigger?: HTMLElement;
}

/** The event an inner spring already answered: a press inside nested glass squeezes the innermost only. */
let claimed: Event | undefined;
const isPress = (event: KeyboardEvent) => event.key === ' ' || event.key === 'Enter';

/**
 * The liquid response of a glass element: a press squeezes it and lets go with a bounce, a drag
 * stretches it along the pointer's velocity up to a limit, and on release it rings down. Writes
 * only `transform` on `host`, through the frame loop of the library, and stops asking for frames
 * once every spring rests; off screen it snaps to rest.
 */
export function attachGlassSpring(
  host: HTMLElement,
  { elasticity, trigger = host, stiffness, damping, mass }: GlassSpringAttachOptions,
): () => void {
  const config = restingSpring({ stiffness, damping, mass }, PRESS_SPRING);
  // The squeeze, then the stretch as a traceless strain e·(cos 2φ, sin 2φ) along the axis φ:
  // overshooting through zero turns a stretch along the axis into a squeeze along it, as jelly
  // does, and a turning drag turns the axis smoothly instead of flipping it.
  const position = [0, 0, 0];
  const velocity = [0, 0, 0];
  const goal = [0, 0, 0];
  let pointer: number | undefined;
  let pressed = false;
  let visible = true;
  let squeeze = 0;
  let stretch = 0;
  let x = 0;
  let y = 0;
  let time = 0;
  let vx = 0;
  let vy = 0;
  /** Seconds since the last input. */
  let quiet = 0;
  /** The element's own inline transform, given back at rest; undefined while the spring rests. */
  let own: string | undefined;
  /**
   * The transform the spring's matrix goes after while it moves: the inline one, or else the one
   * a stylesheet gives the element. Written inline, the spring's matrix replaced the transform of
   * a class (a dialog centred with translate(-50%, -50%) jumped by half its size on a press, review).
   */
  let base = '';

  const rest = () => {
    position.fill(0);
    velocity.fill(0);
    vx = vy = 0;
    if (own !== undefined) host.style.transform = own;
    own = undefined;
  };

  const tick: FrameTask = (_time, delta) => {
    if (!visible) {
      rest();
      return false;
    }
    quiet += delta;
    const fade = Math.exp(-delta / MEMORY);
    vx *= fade;
    vy *= fade;
    const speed2 = vx * vx + vy * vy;
    const strain = pressed && speed2 > 1 ? (stretch * (1 - Math.exp(-Math.sqrt(speed2) / SPEED))) / speed2 : 0;
    goal[0] = pressed ? squeeze : 0;
    goal[1] = strain * (vx * vx - vy * vy);
    goal[2] = strain * 2 * vx * vy;
    let busy = strain > 0;
    for (let index = 0; index < 3; index++) {
      [position[index], velocity[index]] = stepSpring(position[index], velocity[index], goal[index], delta, config);
      if (springAtRest(position[index] - goal[index], velocity[index]) || quiet > SETTLE_LIMIT) {
        position[index] = goal[index];
        velocity[index] = 0;
      } else {
        busy = true;
      }
    }
    if (!busy && !pressed) {
      rest();
      return false;
    }
    if (own === undefined) {
      own = host.style.transform;
      base = own || getComputedStyle(host).transform;
      if (base === 'none') base = '';
    }
    const k = 1 - position[0];
    const shear = (k * position[2]).toFixed(4);
    const along = (sign: number) => (k * (1 + sign * position[1])).toFixed(4);
    host.style.transform = `${base && `${base} `}matrix(${along(1)},${shear},${shear},${along(-1)},0,0)`;
    return busy;
  };
  const wake = () => {
    quiet = 0;
    addFrameTask(tick);
  };

  const begin = (event: Event) => {
    if (event === claimed || pressed || trigger.matches(':disabled')) return false;
    claimed = event;
    const size = Math.max(host.offsetWidth, host.offsetHeight, 1);
    squeeze = Math.min(0.2, (SQUEEZE * elasticity) / size);
    stretch = Math.min(0.3, (STRETCH * elasticity) / size);
    pressed = true;
    vx = vy = 0;
    wake();
    return true;
  };
  const end = () => {
    if (!pressed) return;
    pressed = false;
    pointer = undefined;
    track(false);
    keys(false);
    wake();
  };

  const move = (event: PointerEvent) => {
    if (event.pointerId !== pointer) return;
    const dt = (event.timeStamp - time) / 1000;
    if (dt > 0) {
      const blend = 1 - Math.exp(-dt / MEMORY);
      vx += ((event.clientX - x) / dt - vx) * blend;
      vy += ((event.clientY - y) / dt - vy) * blend;
    }
    x = event.clientX;
    y = event.clientY;
    time = event.timeStamp;
    wake();
  };
  const up = (event: PointerEvent) => {
    if (event.pointerId === pointer) end();
  };
  // A drag over the text of a pane that selects it is reading, not a press: the glass stands
  // down. A control is pressed whatever its label does (WebKit selects the label of a button
  // dragged with the mouse).
  const reads = !trigger.matches(CONTROLS);
  const selecting = () => {
    const selection = document.getSelection();
    if (selection && !selection.isCollapsed && (host.contains(selection.anchorNode) || host.contains(selection.focusNode))) end();
  };
  // The pointer is followed on the window: a drag leaves the element long before it ends.
  const track = (on: boolean) => {
    for (const [type, listener] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]] as const) {
      if (on) addEventListener(type, listener);
      else removeEventListener(type, listener);
    }
    if (on && reads) document.addEventListener('selectionchange', selecting);
    else document.removeEventListener('selectionchange', selecting);
  };
  const down = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const control = event.target instanceof Element ? event.target.closest(CONTROLS) : null;
    if (control && control !== trigger && trigger.contains(control)) return;
    if (!begin(event)) return;
    pointer = event.pointerId;
    x = event.clientX;
    y = event.clientY;
    time = event.timeStamp;
    track(true);
  };

  // A key press ends with the release of the key wherever focus has gone by then (Enter may open
  // a dialog that takes focus), with the trigger losing focus, or with the page being hidden.
  const keyUp = (event: KeyboardEvent) => {
    if (isPress(event)) end();
  };
  const hidden = () => {
    if (document.visibilityState === 'hidden') end();
  };
  const keys = (on: boolean) => {
    if (on) {
      addEventListener('keyup', keyUp, true);
      trigger.addEventListener('blur', end);
      document.addEventListener('visibilitychange', hidden);
    } else {
      removeEventListener('keyup', keyUp, true);
      trigger.removeEventListener('blur', end);
      document.removeEventListener('visibilitychange', hidden);
    }
  };
  // Keys count only on the element itself: a space typed into a field inside a panel is no press.
  const keyDown = (event: KeyboardEvent) => {
    if (event.target === trigger && isPress(event) && !event.repeat && begin(event)) keys(true);
  };

  trigger.addEventListener('pointerdown', down);
  trigger.addEventListener('keydown', keyDown);
  const unwatch = watchVisibility(host, (seen) => {
    visible = seen;
    if (!seen) addFrameTask(tick);
  });
  return () => {
    trigger.removeEventListener('pointerdown', down);
    trigger.removeEventListener('keydown', keyDown);
    track(false);
    keys(false);
    unwatch();
    removeFrameTask(tick);
    pressed = false;
    pointer = undefined;
    rest();
  };
}
