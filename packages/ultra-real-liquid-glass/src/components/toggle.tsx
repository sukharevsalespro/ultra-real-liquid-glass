import { forwardRef, useCallback, useState } from 'react';
import type { InputHTMLAttributes, ReactNode } from 'react';
import type { GlassOptions } from '../core/options';
import { useGlassSpring } from '../spring/index';
import { DIM, Surface, assignRef, splitOptions, useSlide } from './shared';

export type GlassToggleProps = GlassOptions &
  Omit<InputHTMLAttributes<HTMLInputElement>, keyof GlassOptions | 'type' | 'checked' | 'defaultChecked' | 'children'> & {
    checked?: boolean;
    defaultChecked?: boolean;
    onCheckedChange?(checked: boolean): void;
    /** The visible label, after the switch. Without one, give the switch an `aria-label`. */
    children?: ReactNode;
  };

/** How far the knob travels, CSS px: a 52 px track less a 26 px knob and two 3 px gaps. */
const TRAVEL = 20;

/** The track: a pill of neutral glass, a little frosted so that it shows over any backdrop. */
const TRACK: GlassOptions = { radius: 999, tint: 0.1 };

/**
 * The knob is a clear bead: no tint, and deeper than glass of its size by default (11 against
 * 6.8 px), so its whole rim bends the track and the colour under it.
 */
const KNOB: GlassOptions = { radius: 999, tint: 0, thickness: 11, elevation: 0.5 };

/** The knob stretches along its travel with its speed and narrows a little across it. */
const placeKnob = (value: number, velocity: number) => {
  const stretch = Math.min(0.3, Math.abs(velocity) * 0.05);
  return `translateX(${(value * TRAVEL).toFixed(2)}px) scale(${(1 + stretch).toFixed(3)},${(1 - stretch / 2).toFixed(3)})`;
};

/**
 * A switch: a native checkbox with `role="switch"` over a glass track, so Space, forms, labels
 * and screen readers work as they do with any checkbox. The knob is a bead of glass over the
 * track. On, `--glass-accent` lies under the glass of the track, inset from its outline, so the
 * rim bends the edge of the colour and the bead magnifies it (owner's review: a track tinted
 * solid green read as plastic, and green tint over a warm backdrop turns to mud). The whole switch
 * bends the page rather than a `source`: no texture holds its colour. The ref is the input. A
 * press, by the pointer or by Space, squeezes the track.
 */
export const GlassToggle = /* @__PURE__ */ forwardRef<HTMLInputElement, GlassToggleProps>(function GlassToggle(
  { checked, defaultChecked = false, onCheckedChange, onChange, disabled, children, className, style, ...props },
  ref,
) {
  const [options, input] = splitOptions(props);
  const [own, setOwn] = useState(defaultChecked);
  const on = checked ?? own;
  const [knob, initial] = useSlide<HTMLElement>(on ? 1 : 0, placeKnob);
  const [field, setField] = useState<HTMLInputElement | null>(null);
  const attach = useCallback(
    (element: HTMLInputElement | null) => {
      setField(element);
      assignRef(ref, element);
    },
    [ref],
  );
  // The input takes the pointer and the keys, so Space squeezes the track as a press does.
  const spring = useGlassSpring({ elasticity: disabled ? 0 : options.elasticity, trigger: field });
  return (
    <label data-glass-ui="toggle" className={className} style={style}>
      <Surface as="span" ui="switch" inner ref={spring} defaults={TRACK} {...options} elasticity={0}>
        <span data-glass-fill="" style={{ opacity: on ? 1 : 0, background: disabled ? DIM.tintColor : undefined }} />
        <input
          {...input}
          ref={attach}
          type="checkbox"
          role="switch"
          checked={on}
          disabled={disabled}
          onChange={(event) => {
            onChange?.(event);
            if (checked === undefined) setOwn(event.target.checked);
            onCheckedChange?.(event.target.checked);
          }}
        />
        <span data-glass-ring="" />
        <Surface
          as="span"
          ui="knob"
          inner
          aria-hidden="true"
          data-glass-knob=""
          ref={knob}
          defaults={KNOB}
          {...options}
          {...(disabled && DIM)}
          elasticity={0}
          style={{ transform: initial }}
        />
      </Surface>
      {children}
    </label>
  );
});
