import { forwardRef, useState } from 'react';
import type { HTMLAttributes, ReactNode } from 'react';
import type { GlassOptions } from '../core/options';
import { PILL, SIDEBAR, Surface, splitOptions, useSurfaceOptions } from './shared';
import { Selection } from './tabs';

export interface GlassNavItem {
  value: string;
  label: ReactNode;
  /** A link when given, a button otherwise. */
  href?: string;
  /** Decorative; hidden from assistive technology, the label names the item. */
  icon?: ReactNode;
}

export type GlassNavProps = GlassOptions &
  Omit<HTMLAttributes<HTMLElement>, keyof GlassOptions | 'defaultValue' | 'onChange'> & {
    items: GlassNavItem[];
    /** The current item, marked `aria-current="page"` and carried by the lens. */
    value?: string;
    defaultValue?: string;
    onValueChange?(value: string): void;
    /** `horizontal`: a dock of equal cells, icon over label. `vertical`: a sidebar of rows. */
    orientation?: 'horizontal' | 'vertical';
  };

/**
 * Navigation as a glass dock or sidebar: a `<nav>` landmark (name it with `aria-label`) with a
 * list of links, reached with Tab like any links. The current item sits under a lens that
 * slides to the next one on a spring.
 */
export const GlassNav = /* @__PURE__ */ forwardRef<HTMLElement, GlassNavProps>(function GlassNav(
  { items, value, defaultValue, onValueChange, orientation = 'horizontal', ...props },
  ref,
) {
  const [options, attributes] = splitOptions(props);
  const [own, setOwn] = useState(defaultValue ?? items[0]?.value);
  const current = items.findIndex((item) => item.value === (value ?? own));
  const vertical = orientation === 'vertical';
  const bar = useSurfaceOptions(vertical ? SIDEBAR : PILL, options);
  return (
    <Surface
      as="nav"
      ui="nav"
      ref={ref}
      data-orientation={orientation}
      defaults={vertical ? SIDEBAR : PILL}
      {...attributes}
      {...options}
      elasticity={0}
    >
      {current >= 0 && <Selection index={current} count={items.length} vertical={vertical} options={options} bar={bar} />}
      <ul role="list" style={{ [vertical ? 'gridTemplateRows' : 'gridTemplateColumns']: `repeat(${items.length}, 1fr)` }}>
        {items.map((item, index) => {
          const Item = item.href === undefined ? 'button' : 'a';
          return (
            <li key={item.value}>
              <Item
                {...(item.href === undefined ? { type: 'button' } : { href: item.href })}
                aria-current={index === current ? 'page' : undefined}
                data-glass-item=""
                data-glass-focus=""
                onClick={() => {
                  if (value === undefined) setOwn(item.value);
                  if (index !== current) onValueChange?.(item.value);
                }}
              >
                {item.icon !== undefined && <span aria-hidden="true">{item.icon}</span>}
                <span>{item.label}</span>
              </Item>
            </li>
          );
        })}
      </ul>
    </Surface>
  );
});
