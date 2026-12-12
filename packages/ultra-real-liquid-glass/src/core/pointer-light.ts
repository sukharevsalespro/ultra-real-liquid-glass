import { addFrameTask, removeFrameTask } from './frame';
import { observeVisibility } from './observe';

/** Time constant of the light's approach to the pointer, in seconds. */
const SMOOTHING = 0.12;
/** Angle in radians within which the light counts as arrived. */
const SETTLED = 0.002;
/**
 * Sine of the smallest turn of the light worth a write while it follows the pointer, 0.25°:
 * the highlight changes by about one level of 255 there, and a write costs a frame of filters.
 */
const MIN_TURN = Math.sin((0.25 * Math.PI) / 180);

/** `angle` in degrees clockwise from straight up: -45 is a light at the top left. */
export function lightVector(angle: number): [x: number, y: number] {
  const radians = (angle * Math.PI) / 180;
  return [Math.sin(radians), -Math.cos(radians)];
}

export function formatLight(component: number): string {
  return component.toFixed(4);
}

/** Writes a light direction: the unit vector from the glass towards the light, x right, y down. */
export type LightWriter = (x: number, y: number) => void;

interface Follower {
  host: HTMLElement;
  write: LightWriter;
  restX: number;
  restY: number;
  x: number;
  y: number;
  /** The direction last written. */
  shownX: number;
  shownY: number;
  visible: boolean;
}

const followers = /* @__PURE__ */ new Set<Follower>();
let pointerX = 0;
let pointerY = 0;
let pointerKnown = false;

function follow(_time: number, delta: number): boolean {
  const blend = 1 - Math.exp(-delta / SMOOTHING);
  // Every rectangle is read before any style is written: a write between two reads would make
  // the browser recalculate styles once per glass instead of once per frame.
  const rects = [...followers].map((follower) =>
    follower.visible ? follower.host.getBoundingClientRect() : undefined,
  );
  let moving = false;
  let index = 0;
  for (const follower of followers) {
    const rect = rects[index++];
    if (!rect) continue;
    const dx = pointerX - (rect.left + rect.width / 2);
    const dy = pointerY - (rect.top + rect.height / 2);
    const distance = Math.hypot(dx, dy);
    // Over the glass the direction to the pointer flips as the pointer crosses the centre, so
    // there the light eases back to its resting direction.
    const pull = distance ? Math.min(1, (2 * distance) / Math.min(rect.width, rect.height)) : 0;
    const targetX = follower.restX * (1 - pull) + (distance ? dx / distance : 0) * pull;
    const targetY = follower.restY * (1 - pull) + (distance ? dy / distance : 0) * pull;
    // The light turns by an angle, along the shorter arc. Blending the two directions as vectors
    // passed through nothing when the pointer jumped to the other side of the glass, and the
    // highlight leapt 150–180° in a frame there (review); a target of no direction (the pointer
    // over the centre, pulling against the rest) leaves the light where it is.
    const { x, y } = follower;
    const left = Math.atan2(x * targetY - y * targetX, x * targetX + y * targetY);
    const angle = left * blend;
    const turned = Math.atan2(y, x) + angle;
    follower.x = Math.cos(turned);
    follower.y = Math.sin(turned);
    const settled = Math.abs(left - angle) <= SETTLED;
    if (!settled) moving = true;
    const turn = Math.abs(follower.x * follower.shownY - follower.y * follower.shownX);
    const reversed = follower.x * follower.shownX + follower.y * follower.shownY < 0;
    if (settled ? follower.x !== follower.shownX || follower.y !== follower.shownY : turn >= MIN_TURN || reversed) {
      show(follower, follower.x, follower.y);
    }
  }
  return moving;
}

function show(follower: Follower, x: number, y: number): void {
  follower.shownX = x;
  follower.shownY = y;
  follower.write(x, y);
}

function onPointer(event: PointerEvent): void {
  pointerX = event.clientX;
  pointerY = event.clientY;
  pointerKnown = true;
  addFrameTask(follow);
}

function onScroll(): void {
  if (pointerKnown) addFrameTask(follow);
}

/**
 * Keeps the light of one glass alive until the returned function is called: it turns towards the
 * pointer, smoothly, a mouse that hovers or a finger that touches, and stays where it was left.
 * All followers share one frame task, which sleeps while the pointer is still.
 *
 * Nothing moves the light by itself. A light that swayed on its own on touch screens (ten writes
 * a second) made the browser run the filters of every glass in view again on each write: 11
 * frames a second on the owner's phone at rest (08.12.2026). A glass out of view is skipped.
 *
 * The resting direction is written at once, so a new `lightAngle` shows before the pointer
 * has moved.
 */
export function followLight(host: HTMLElement, write: LightWriter, restX: number, restY: number): () => void {
  const follower: Follower = {
    host,
    write,
    restX,
    restY,
    x: restX,
    y: restY,
    shownX: restX,
    shownY: restY,
    visible: true,
  };
  write(restX, restY);
  if (followers.size === 0) {
    window.addEventListener('pointermove', onPointer, { passive: true });
    window.addEventListener('pointerdown', onPointer, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
  }
  followers.add(follower);
  const wake = () => {
    if (pointerKnown) addFrameTask(follow);
  };
  const unobserve = observeVisibility(host, (visible) => {
    follower.visible = visible;
    if (visible) wake();
  });
  wake();

  return () => {
    unobserve();
    followers.delete(follower);
    if (followers.size > 0) return;
    window.removeEventListener('pointermove', onPointer);
    window.removeEventListener('pointerdown', onPointer);
    window.removeEventListener('scroll', onScroll, { capture: true });
    removeFrameTask(follow);
  };
}
