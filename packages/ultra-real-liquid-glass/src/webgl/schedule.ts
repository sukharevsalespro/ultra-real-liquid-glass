import type { FrameTask } from '../core/frame';
import { addFrameTask, removeFrameTask } from '../core/frame';

/** Frames without a change after which a renderer stops asking for frames. */
const IDLE_FRAMES = 8;
/**
 * Interval of a look at every renderer for moves that come with no event, such as content above
 * the glass that loads and pushes it down. Reading two rectangles is all it costs.
 */
const LOOK_MS = 500;

const sentries = /* @__PURE__ */ new Set<Sentry>();
let timer: ReturnType<typeof setInterval> | undefined;

const wakeAll = () => {
  for (const sentry of sentries) sentry.wake();
};
const lookAll = () => {
  if (document.visibilityState === 'hidden') return;
  for (const sentry of sentries) sentry.look();
};

// Moves by CSS (a transition or an animation of the glass or of anything around it) announce
// themselves only by the transition and animation events.
function listen(): void {
  window.addEventListener('scroll', wakeAll, { capture: true, passive: true });
  window.addEventListener('resize', wakeAll);
  document.addEventListener('transitionrun', wakeAll, true);
  document.addEventListener('animationstart', wakeAll, true);
  timer = setInterval(lookAll, LOOK_MS);
}

function unlisten(): void {
  window.removeEventListener('scroll', wakeAll, { capture: true });
  window.removeEventListener('resize', wakeAll);
  document.removeEventListener('transitionrun', wakeAll, true);
  document.removeEventListener('animationstart', wakeAll, true);
  clearInterval(timer);
}

/**
 * Keeps a renderer in step with the page and idle when nothing moves. `refresh` reads where
 * things are, draws if anything changed and says whether it did. It runs in a microtask after
 * the frame tasks of `core/frame`, so it sees the transform a spring wrote in the same frame
 * whatever the order of the tasks, and still draws before the frame is painted.
 *
 * A wake-up (an event, a mutation of the glass element, a new video frame) looks on every frame
 * until IDLE_FRAMES frames in a row have changed nothing; then the frame task retires.
 */
export class Sentry {
  private idle = IDLE_FRAMES;
  private queued = false;
  private readonly refresh: () => boolean;

  constructor(refresh: () => boolean) {
    this.refresh = refresh;
  }

  private readonly task: FrameTask = () => {
    this.look();
    return this.idle < IDLE_FRAMES;
  };

  private readonly flush = () => {
    this.queued = false;
    if (!sentries.has(this)) return;
    if (!this.refresh()) {
      this.idle++;
      return;
    }
    // Something changed, maybe found by the periodic look while no frames were asked for: follow
    // it on the next frames.
    this.idle = 0;
    addFrameTask(this.task);
  };

  start(): void {
    if (sentries.size === 0) listen();
    sentries.add(this);
    this.wake();
  }

  /** Something may be moving: look now and on the next frames. */
  wake(): void {
    this.idle = 0;
    addFrameTask(this.task);
    this.look();
  }

  /** Look once, after the tasks of the current frame. */
  look(): void {
    if (this.queued) return;
    this.queued = true;
    queueMicrotask(this.flush);
  }

  stop(): void {
    sentries.delete(this);
    removeFrameTask(this.task);
    if (sentries.size === 0) unlisten();
  }
}

const visibility = /* @__PURE__ */ new Map<Element, (visible: boolean) => void>();
let intersections: IntersectionObserver | undefined;

/**
 * Reports whether an element is in or near the viewport; off screen a renderer neither draws
 * nor uploads (the brief: off-screen elements are not animated). Until the first report the
 * element counts as visible.
 */
export function watchVisibility(element: Element, listener: (visible: boolean) => void): () => void {
  intersections ??= new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) visibility.get(target)?.(isIntersecting);
    },
    { rootMargin: '64px' },
  );
  visibility.set(element, listener);
  intersections.observe(element);
  return () => {
    visibility.delete(element);
    intersections?.unobserve(element);
  };
}
