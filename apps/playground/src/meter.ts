import { useEffect, useState } from 'react';

export interface FrameStats {
  fps: number;
  /** Mean interval between presented frames, ms. */
  average: number;
  /** Longest interval of the window, ms. */
  worst: number;
}

const WINDOW_MS = 500;

/**
 * Intervals between animation frames, summed over half a second or over one frame longer than
 * that. This is the page as a whole (library, React, the backdrop's own animation, the
 * compositor), which is what a viewer sees. A frame of 1.4 s is a frame: the counter shows
 * 0,7 к/с, not the last figure it had (review 2). Only the time the page spent hidden is no frame
 * of it: the browser stops animation frames there, and the window starts again on return.
 */
export function useFrameMeter(): FrameStats | null {
  const [stats, setStats] = useState<FrameStats | null>(null);
  useEffect(() => {
    let handle = 0;
    let last = 0;
    let start = 0;
    let frames = 0;
    let worst = 0;
    const restart = () => {
      last = 0;
    };
    const tick = (time: number) => {
      if (last) {
        frames++;
        worst = Math.max(worst, time - last);
      } else {
        start = time;
        frames = 0;
        worst = 0;
      }
      last = time;
      if (frames > 0 && time - start >= WINDOW_MS) {
        const span = time - start;
        setStats({ fps: (frames * 1000) / span, average: span / frames, worst });
        start = time;
        frames = 0;
        worst = 0;
      }
      handle = requestAnimationFrame(tick);
    };
    handle = requestAnimationFrame(tick);
    document.addEventListener('visibilitychange', restart);
    return () => {
      cancelAnimationFrame(handle);
      document.removeEventListener('visibilitychange', restart);
    };
  }, []);
  return stats;
}

/** The renderers in effect under `root`, as `data-glass-renderer` reports them: "svg" or "svg 3 · webgl 1". */
export function useRenderers(root: HTMLElement | null): string {
  const [summary, setSummary] = useState('');
  useEffect(() => {
    if (!root) return;
    const read = () => {
      const counts = new Map<string, number>();
      for (const element of root.querySelectorAll('[data-glass-renderer]')) {
        const renderer = element.getAttribute('data-glass-renderer') ?? '';
        counts.set(renderer, (counts.get(renderer) ?? 0) + 1);
      }
      const entries = [...counts];
      setSummary(entries.length === 1 ? entries[0][0] : entries.map(([name, count]) => `${name} ${count}`).join(' · '));
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-glass-renderer'],
    });
    return () => observer.disconnect();
  }, [root]);
  return summary;
}
