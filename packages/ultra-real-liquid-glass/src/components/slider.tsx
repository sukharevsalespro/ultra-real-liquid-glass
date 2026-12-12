import { forwardRef, useCallback, useState } from 'react';
import type { InputHTMLAttributes } from 'react';
import type { GlassOptions } from '../core/options';
import { useGlassSpring } from '../spring/index';
import { ACCENT, DIM, Surface, assignRef, splitOptions, useInk } from './shared';

/**
 * A clear lens over the groove, deeper than glass of its size by default (12 against 7.3 px): it
 * reads as the thing to grab by how it bends the groove and the fill, not by a coat of white.
 */
const THUMB: GlassOptions = { radius: 999, tint: 0.03, thickness: 12 };

/**
 * The value a native range input settles on for `value`: within min and max (min when max is
 * below it), on a whole number of steps from min with a tie rounded up, and never past max
 * (HTML, the range state: value sanitization and step mismatch).
 */
function rangeValue(value: number, min: number, max: number, step: number): number {
  const top = Math.max(min, max);
  const clamped = Math.min(top, Math.max(min, value));
  if (!(step > 0)) return clamped;
  let snapped = min + Math.round((clamped - min) / step) * step;
  if (snapped > top) snapped -= step;
  // 0.1 · 3 is 0.30000000000000004: back to the digits the input would show.
  return Number(snapped.toFixed(10));
}

export type GlassSliderProps = GlassOptions &
  Omit<
    InputHTMLAttributes<HTMLInputElement>,
    keyof GlassOptions | 'type' | 'value' | 'defaultValue' | 'min' | 'max' | 'step'
  > & {
    value?: number;
    defaultValue?: number;
    min?: number;
    max?: number;
    step?: number;
    onValueChange?(value: number): void;
  };

/**
 * A native `<input type="range">` laid transparent over a groove and a glass thumb: the input
 * keeps the keys (arrows, Page Up/Down, Home, End), touch, forms and the screen reader; the
 * thumb is a lens over the groove that squeezes when grabbed and stretches as it is dragged.
 * The ref is the input; `className` and `style` go to the outer element, other props to the input.
 * The thumb of the input is styled 44 px wide like the visible one, so both map a value to the
 * same place, and the value is put on a step as the input puts it.
 */
export const GlassSlider = /* @__PURE__ */ forwardRef<HTMLInputElement, GlassSliderProps>(function GlassSlider(
  { value, defaultValue, min = 0, max = 100, step = 1, onValueChange, onChange, disabled, className, style, ...props },
  ref,
) {
  const [options, input] = splitOptions(props);
  const [own, setOwn] = useState(defaultValue ?? (min + max) / 2);
  const current = rangeValue(value ?? own, min, max, step);
  const share = max > min ? (current - min) / (max - min) : 0;
  const [field, setField] = useState<HTMLInputElement | null>(null);
  const attach = useCallback(
    (element: HTMLInputElement | null) => {
      setField(element);
      assignRef(ref, element);
    },
    [ref],
  );
  const spring = useGlassSpring({ elasticity: disabled ? 0 : options.elasticity, trigger: field });
  const ink = useInk(options);
  return (
    <span data-glass-ui="slider" className={className} style={{ ...ink, ...style }}>
      {/* Disabled, the groove fades. The thumb dims by its tint: opacity on glass would make it the root of its own backdrop. */}
      <span data-glass-track="" style={{ opacity: disabled ? 0.45 : undefined }}>
        <span style={{ display: 'block', height: '100%', width: `calc(${share} * (100% - 44px) + 22px)`, background: ACCENT }} />
      </span>
      <input
        {...input}
        ref={attach}
        type="range"
        min={min}
        max={max}
        step={step}
        value={current}
        disabled={disabled}
        onChange={(event) => {
          onChange?.(event);
          const next = Number(event.target.value);
          if (value === undefined) setOwn(next);
          onValueChange?.(next);
        }}
      />
      <Surface
        as="span"
        ui="thumb"
        inner
        aria-hidden="true"
        data-glass-ring=""
        ref={spring}
        defaults={THUMB}
        {...options}
        {...(disabled && DIM)}
        elasticity={0}
        style={{ left: `calc(${share} * (100% - 44px))` }}
      />
    </span>
  );
});
