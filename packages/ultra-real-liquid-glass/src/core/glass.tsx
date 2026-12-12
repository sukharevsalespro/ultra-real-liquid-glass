import { forwardRef, useCallback } from 'react';
import type {
  CSSProperties,
  ComponentPropsWithRef,
  ElementType,
  ForwardedRef,
  ReactElement,
  ReactNode,
} from 'react';
import type { GlassOptions } from './options';
import { useGlass } from './use-glass';

export type GlassProps<T extends ElementType = 'div'> = GlassOptions & {
  /** The element or component to render; `div` by default. It must accept children. */
  as?: T;
} & Omit<ComponentPropsWithRef<T>, keyof GlassOptions | 'as'>;

// Listing every option by name is what keeps them off the DOM element; the type makes the list
// fail to compile when an option is added to GlassOptions and not here.
const OPTION_NAMES: Record<keyof GlassOptions, true> = {
  radius: true,
  shape: true,
  bezel: true,
  profile: true,
  ior: true,
  thickness: true,
  dispersion: true,
  frost: true,
  tint: true,
  tintColor: true,
  minTint: true,
  saturation: true,
  specular: true,
  lightAngle: true,
  lightFollowsPointer: true,
  elevation: true,
  elasticity: true,
  renderer: true,
  quality: true,
  theme: true,
  source: true,
  preset: true,
};

interface LooseProps extends GlassOptions {
  as?: ElementType;
  style?: CSSProperties;
  children?: ReactNode;
  [attribute: string]: unknown;
}

function GlassElement(
  { as: Tag = 'div', style, children, ...props }: LooseProps,
  forwardedRef: ForwardedRef<HTMLElement>,
) {
  const options: Record<string, unknown> = {};
  const attributes: Record<string, unknown> = {};
  for (const name of Object.keys(props)) {
    (Object.hasOwn(OPTION_NAMES, name) ? options : attributes)[name] = props[name];
  }
  const glass = useGlass(options);

  const attach = glass.ref;
  const ref = useCallback(
    (element: HTMLElement | null) => {
      attach(element);
      if (typeof forwardedRef === 'function') forwardedRef(element);
      else if (forwardedRef) forwardedRef.current = element;
    },
    [attach, forwardedRef],
  );

  return (
    <Tag {...attributes} {...glass.hostProps} ref={ref} style={{ ...glass.hostProps.style, ...style }}>
      {glass.backdrop}
      {children}
    </Tag>
  );
}

/**
 * A glass element. Polymorphic: `<Glass as="button" onClick={…}>` renders a real button and
 * takes its props. The optics come from the options, a `preset`, and the nearest
 * `<GlassProvider>`, in that order of precedence.
 */
export const Glass = /* @__PURE__ */ forwardRef(GlassElement) as <T extends ElementType = 'div'>(
  props: GlassProps<T>,
) => ReactElement | null;
