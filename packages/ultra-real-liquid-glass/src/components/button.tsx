import { forwardRef } from 'react';
import type { ButtonHTMLAttributes, ComponentPropsWithRef, ElementType, ForwardedRef, ReactElement, Ref } from 'react';
import type { GlassOptions } from '../core/options';
import { PANEL, PILL, Surface } from './shared';

export type GlassButtonProps = GlassOptions & Omit<ButtonHTMLAttributes<HTMLButtonElement>, keyof GlassOptions>;

/**
 * A real `<button>` (`type="button"` unless set) made of glass: a pill by default. Disabled, it
 * keeps its glass, dims its label and does not spring.
 */
export const GlassButton = /* @__PURE__ */ forwardRef<HTMLButtonElement, GlassButtonProps>(function GlassButton(
  { type = 'button', ...props },
  ref,
) {
  return (
    <Surface
      as="button"
      ui="button"
      type={type}
      defaults={PILL}
      data-glass-focus=""
      drop
      ref={ref as Ref<HTMLElement>}
      {...props}
      {...(props.disabled && { elasticity: 0 })}
    />
  );
});

export type GlassPanelProps<T extends ElementType = 'div'> = GlassOptions & {
  /** The element to render; `div` by default (`section`, `aside`, `article`, `a`, `form`…). */
  as?: T;
} & Omit<ComponentPropsWithRef<T>, keyof GlassOptions | 'as'>;

interface LoosePanelProps extends GlassOptions {
  as?: ElementType;
  [attribute: string]: unknown;
}

function PanelElement(props: LoosePanelProps, ref: ForwardedRef<HTMLElement>) {
  return <Surface ui="panel" defaults={PANEL} drop ref={ref} {...props} />;
}

/**
 * A pane of glass for content. Polymorphic like `<Glass>`: `as="a"` takes `href`, `as="form"`
 * takes `action`. Inside a `<GlassGroup>` with a texture it merges with its neighbours.
 */
export const GlassPanel = /* @__PURE__ */ forwardRef(PanelElement) as <T extends ElementType = 'div'>(
  props: GlassPanelProps<T>,
) => ReactElement | null;
