import { forwardRef, useId, useRef, useState } from 'react';
import type { HTMLAttributes, KeyboardEvent, ReactNode } from 'react';
import type { GlassOptions, ResolvedGlassOptions } from '../core/options';
import { PILL, Surface, splitOptions, useSlide, useSurfaceOptions } from './shared';

/** Inset of the selection lens and of the items inside their glass, CSS px. */
const INSET = 4;
/** Tint the lens of the selection adds to half the tint of its bar: 0.06 over a default bar. */
const SELECTION_TINT = 0.04;

/**
 * The lens of the selection, from the bar it lies in, so that a provider or a preset that
 * changes the bar changes it too: corners concentric with the bar's, a little whiter than the
 * bar (it shows by how it bends and catches the light, not by a milky fill), a little lower.
 */
const selectionLook = (bar: ResolvedGlassOptions): GlassOptions => ({
  radius: Math.max(0, bar.radius - INSET),
  tint: SELECTION_TINT + bar.tint / 2,
  elevation: 0.35 * bar.elevation,
});

/**
 * The lens under the selected item of a tab bar or a dock. Items share the length of the bar
 * equally, so the lens keeps one size and only moves: a transform in multiples of its own length,
 * on a spring, stretched along the way by its speed. Its maps are made once. `options` are the
 * glass options given to the bar, `bar` what the bar resolved them to.
 */
export function Selection({ index, count, vertical, options, bar }: {
  index: number;
  count: number;
  vertical?: boolean;
  options: GlassOptions;
  bar: ResolvedGlassOptions;
}) {
  const [ref, initial] = useSlide<HTMLSpanElement>(index, (value, velocity) => {
    const stretch = Math.min(0.22, Math.abs(velocity) * 0.025);
    const along = (1 + stretch).toFixed(3);
    const across = (1 - stretch / 2).toFixed(3);
    return vertical
      ? `translateY(${(value * 100).toFixed(2)}%) scale(${across},${along})`
      : `translateX(${(value * 100).toFixed(2)}%) scale(${along},${across})`;
  });
  const length = `calc((100% - ${2 * INSET}px) / ${count})`;
  return (
    <span
      ref={ref}
      aria-hidden="true"
      data-glass-selection=""
      style={{
        position: 'absolute',
        top: INSET,
        left: INSET,
        [vertical ? 'right' : 'bottom']: INSET,
        [vertical ? 'height' : 'width']: length,
        transform: initial,
      }}
    >
      <Surface as="span" ui="selection" inner {...options} {...selectionLook(bar)} elasticity={0} />
    </span>
  );
}

export interface GlassTab {
  value: string;
  label: ReactNode;
  /** The panel of the tab. Tabs without panels are still tabs; give each a panel where there is one. */
  content?: ReactNode;
  disabled?: boolean;
}

export type GlassTabsProps = GlassOptions &
  Omit<HTMLAttributes<HTMLDivElement>, keyof GlassOptions | 'defaultValue' | 'onChange'> & {
    tabs: GlassTab[];
    value?: string;
    defaultValue?: string;
    onValueChange?(value: string): void;
  };

/**
 * Tabs after the WAI-ARIA pattern with automatic activation: one tab stop for the list, the
 * arrow keys move and select, Home and End go to the ends, disabled tabs are skipped. The list
 * is a glass bar of equal segments with a lens under the selected one; panels follow it as
 * plain elements. `aria-label` and `aria-labelledby` name the list; other props go to the outer
 * element, and the glass options to the bar.
 */
export const GlassTabs = /* @__PURE__ */ forwardRef<HTMLDivElement, GlassTabsProps>(function GlassTabs(
  { tabs, value, defaultValue, onValueChange, 'aria-label': label, 'aria-labelledby': labelledBy, ...props },
  ref,
) {
  const [options, attributes] = splitOptions(props);
  const [own, setOwn] = useState(defaultValue ?? tabs.find((tab) => !tab.disabled)?.value);
  const selected = tabs.findIndex((tab) => tab.value === (value ?? own));
  // The one tab stop is never a disabled tab, which Tab would skip and take the list with it.
  const focusable = selected >= 0 && !tabs[selected].disabled ? selected : tabs.findIndex((tab) => !tab.disabled);
  const bar = useSurfaceOptions(PILL, options);
  const id = useId();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const select = (index: number) => {
    const tab = tabs[index];
    buttons.current[index]?.focus();
    if (value === undefined) setOwn(tab.value);
    if (index !== selected) onValueChange?.(tab.value);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const enabled = tabs.flatMap((tab, index) => (tab.disabled ? [] : [index]));
    const at = enabled.indexOf(buttons.current.indexOf(event.target as HTMLButtonElement));
    const next = {
      ArrowRight: enabled[(at + 1) % enabled.length],
      ArrowLeft: enabled[(at - 1 + enabled.length) % enabled.length],
      Home: enabled[0],
      End: enabled[enabled.length - 1],
    }[event.key];
    if (at < 0 || next === undefined) return;
    event.preventDefault();
    select(next);
  };

  return (
    <div ref={ref} data-glass-ui="tabs" {...attributes}>
      <Surface
        ui="tablist"
        role="tablist"
        aria-label={label}
        aria-labelledby={labelledBy}
        defaults={PILL}
        {...options}
        elasticity={0}
        onKeyDown={onKeyDown}
        style={{ gridTemplateColumns: `repeat(${tabs.length}, 1fr)` }}
      >
        {selected >= 0 && <Selection index={selected} count={tabs.length} options={options} bar={bar} />}
        {tabs.map((tab, index) => (
          <button
            key={tab.value}
            ref={(button) => {
              buttons.current[index] = button;
            }}
            type="button"
            role="tab"
            id={`${id}t${index}`}
            aria-selected={index === selected}
            aria-controls={tab.content === undefined ? undefined : `${id}p${index}`}
            tabIndex={index === focusable ? 0 : -1}
            disabled={tab.disabled}
            data-glass-item=""
            data-glass-focus=""
            onClick={() => select(index)}
          >
            {tab.label}
          </button>
        ))}
      </Surface>
      {tabs.map(
        (tab, index) =>
          tab.content !== undefined && (
            <div
              key={tab.value}
              role="tabpanel"
              id={`${id}p${index}`}
              aria-labelledby={`${id}t${index}`}
              hidden={index !== selected}
              tabIndex={0}
              data-glass-focus=""
            >
              {tab.content}
            </div>
          ),
      )}
    </div>
  );
});
