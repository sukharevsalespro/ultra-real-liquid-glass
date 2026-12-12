// Springs: the liquid response of glass to touch (attachGlassSpring, used by the core through
// core/spring-seam.ts) and the same response for any element (useGlassSpring).
import { useContext, useEffect, useState } from 'react';
import { useGlassEnvironment } from '../core/environment';
import { resolveGlassOptions } from '../core/options';
import { GlassContext } from '../core/provider';
import { attachGlassSpring } from './attach';
import type { SpringConfig } from './integrator';

export { attachGlassSpring };
export type { GlassSpringAttachOptions } from './attach';
export type { SpringConfig };

export interface UseGlassSpringOptions extends Partial<SpringConfig> {
  /** Strength of the response; by default the `elasticity` of the nearest provider, else 1. */
  elasticity?: number;
  /**
   * The element that takes the pointer and the keys, when it is not the one that moves: a
   * handle, or a native input laid over a custom thumb. `null` waits until it exists.
   */
  trigger?: HTMLElement | null;
}

/**
 * The press, stretch and release of glass for an element that is not glass itself: returns a
 * ref for it. Off under `prefers-reduced-motion`, and frozen while the element is off screen.
 */
export function useGlassSpring<E extends HTMLElement = HTMLElement>(
  options: UseGlassSpringOptions = {},
): (element: E | null) => void {
  const { elasticity } = resolveGlassOptions(useContext(GlassContext), { elasticity: options.elasticity });
  const { mounted, reducedMotion } = useGlassEnvironment();
  const [element, setElement] = useState<E | null>(null);
  const { stiffness, damping, mass, trigger } = options;
  useEffect(() => {
    if (!element || !mounted || reducedMotion || elasticity <= 0 || trigger === null) return;
    return attachGlassSpring(element, { elasticity, stiffness, damping, mass, trigger });
  }, [element, mounted, reducedMotion, elasticity, stiffness, damping, mass, trigger]);
  return setElement;
}
