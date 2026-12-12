import { useCallback, useEffect, useId, useRef } from 'react';
import type { ComponentType, CSSProperties, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import {
  GLASS_DEFAULTS,
  Glass,
  GlassButton,
  GlassGroup,
  GlassNav,
  GlassPanel,
  GlassProvider,
  GlassSlider,
  GlassTabs,
  GlassToggle,
} from 'ultra-real-liquid-glass';
import type { GlassOptions, GlassSourceElement } from 'ultra-real-liquid-glass';
import type { Layout, Part } from './stage';
import {
  BUTTON_ROW,
  DRAG_THRESHOLD,
  DROPS_STYLE,
  GLASS_IDS,
  PAGES,
  SECTIONS,
  SHEET,
  SHEET_ROW,
  SHEET_VALUE,
  SMOOTHNESS,
  TEN,
  controlButtons,
  controlsColumn,
  dockLook,
  dropParts,
  tenGrid,
  tenPart,
} from './stage';
import type { GlassId } from './stage';

const COMPONENTS = { Glass, GlassPanel, GlassButton } as Record<string, ComponentType<Record<string, unknown>>>;

/** Every option of `<Glass>`, and `as`: what the naive copy of a part leaves out. */
const GLASS_KEYS = new Set([...Object.keys(GLASS_DEFAULTS), 'bezel', 'thickness', 'tintColor', 'source', 'preset', 'as']);

/** The shapes the components take when no radius is given: a button is a pill, a panel has 28. */
const NAIVE_RADIUS: Record<Part['type'], number> = { Glass: GLASS_DEFAULTS.radius, GlassPanel: 28, GlassButton: 999, span: 0 };

/**
 * A part of the stage (stage.ts) as elements: the library's glass, or, for the comparison, the
 * same element in the usual glassmorphism (blur, a translucent fill and a light border).
 */
export function Render({ part, naive = false, extra }: { part: Part; naive?: boolean; extra?: Record<string, unknown> }) {
  const children = part.children.map((child, index) =>
    typeof child === 'string' ? child : 'expression' in child ? null : <Render key={index} part={child} naive={naive} />,
  );
  if (part.type === 'span') {
    return (
      <span style={part.style} {...part.local}>
        {children}
      </span>
    );
  }
  if (naive) {
    const attributes = Object.fromEntries(Object.entries(part.props).filter(([key]) => !GLASS_KEYS.has(key)));
    const style = { ...part.style, borderRadius: (part.props.radius as number | undefined) ?? NAIVE_RADIUS[part.type] };
    if (part.type === 'GlassButton') {
      return (
        <button type="button" {...attributes} {...part.local} className="pg-naive" style={style}>
          {children}
        </button>
      );
    }
    return (
      <div {...attributes} {...part.local} className="pg-naive" style={style}>
        {children}
      </div>
    );
  }
  const Component = COMPONENTS[part.type];
  return (
    <Component {...part.spread?.values} {...part.props} {...part.local} {...extra} style={part.style}>
      {children}
    </Component>
  );
}

interface DraggableProps {
  at: { x: number; y: number };
  onMove: (x: number, y: number) => void;
  children: ReactNode;
}

/**
 * Moves its glass with a finger or a mouse: the same as `Draggable` of the copied code (code.ts).
 * The glass itself stays untouched, its own transform belongs to the spring; a press that did not
 * travel is a click and reaches the button inside.
 */
function Draggable({ at, onMove, children }: DraggableProps) {
  const drag = useRef<{ pointer: number; dx: number; dy: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const end = (event: ReactPointerEvent) => {
    if (drag.current?.pointer !== event.pointerId) return;
    dragged.current = drag.current.moved;
    drag.current = null;
  };
  return (
    <div
      className="pg-drag"
      style={{ transform: `translate(${at.x}px, ${at.y}px)` }}
      onPointerDown={(event) => {
        if (event.button === 0) drag.current = { pointer: event.pointerId, dx: event.clientX - at.x, dy: event.clientY - at.y, moved: false };
      }}
      onPointerMove={(event) => {
        const state = drag.current;
        if (!state || state.pointer !== event.pointerId) return;
        const next = { x: event.clientX - state.dx, y: event.clientY - state.dy };
        if (!state.moved) {
          if (Math.hypot(next.x - at.x, next.y - at.y) < DRAG_THRESHOLD) return;
          state.moved = true;
          event.currentTarget.setPointerCapture(event.pointerId);
        }
        onMove(next.x, next.y);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onClickCapture={(event) => {
        if (!dragged.current) return;
        dragged.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {children}
    </div>
  );
}

/** The options the panel sets, as a group or a provider passes them on: the radius stays with the card. */
function shared(options: GlassOptions): GlassOptions {
  const rest = { ...options };
  delete rest.radius;
  return rest;
}

interface SetProps {
  naive: boolean;
  /** The panel's options, without the backdrop. */
  options: GlassOptions;
  /** The backdrop as a texture, where the scene has one. */
  source?: GlassSourceElement;
  plates: boolean;
  dark: boolean;
}

export function Glasses({
  naive,
  options,
  source,
  plates,
  dark,
  radius,
  ior,
  layout,
  onMove,
  onLive,
}: SetProps & {
  radius: number;
  ior: number;
  layout: Layout;
  onMove: (id: GlassId, x: number, y: number) => void;
  /** Whether the drops are drawn by the group's canvas, so that they merge. */
  onLive?: (live: boolean) => void;
}) {
  const group = useLiveGroup(onLive);
  // The naive copy is the usual glassmorphism: its blur keeps the captions readable without plates.
  const parts = dropParts({ layout, radius, ior, plates: plates && !naive, dark });
  const drops = GLASS_IDS.map((id) => (
    <Draggable key={id} at={layout[id]} onMove={(x, y) => onMove(id, x, y)}>
      <Render part={parts[id]} naive={naive} />
    </Draggable>
  ));
  if (naive) return <div style={DROPS_STYLE}>{drops}</div>;
  return (
    <GlassGroup ref={group} {...shared(options)} source={source} smoothness={SMOOTHNESS} style={DROPS_STYLE} className="pg-drops">
      {drops}
    </GlassGroup>
  );
}

/** Reports whether the group draws its drops itself (`data-glass-group="webgl"`). */
function useLiveGroup(onLive: ((live: boolean) => void) | undefined) {
  const report = useRef(onLive);
  useEffect(() => {
    report.current = onLive;
  });
  const observer = useRef<MutationObserver | null>(null);
  return useCallback((element: HTMLDivElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!element) {
      report.current?.(false);
      return;
    }
    const read = () => report.current?.(element.getAttribute('data-glass-group') === 'webgl');
    observer.current = new MutationObserver(read);
    observer.current.observe(element, { attributes: true, attributeFilter: ['data-glass-group'] });
    read();
  }, []);
}

export interface ControlsState {
  section: number;
  quiet: boolean;
  volume: number;
  page: number;
}

export const INITIAL_CONTROLS: ControlsState = { section: 0, quiet: true, volume: 60, page: 0 };

/**
 * The ready-made controls of the library: on a graphite card the tabs, the switch and the slider
 * (the card keeps the labels readable whatever the backdrop), floating over the backdrop the
 * buttons and the dock. The naive version draws the same layout with the usual glassmorphism.
 */
export function Controls({
  naive,
  options,
  source,
  plates,
  dark,
  wide,
  state,
  onChange,
}: SetProps & { wide: boolean; state: ControlsState; onChange: (next: ControlsState) => void }) {
  const id = useId();
  if (!naive) return <LibraryControls {...{ options, source, plates, dark, wide, state, onChange, id }} />;
  const pane = (radius: number): CSSProperties => ({ borderRadius: radius });
  return (
    <div style={controlsColumn(wide)}>
      <div style={SHEET} className="pg-sheet">
        <div className="pg-segments" role="group" aria-label="Раздел">
          <span className="pg-segments-lens" style={{ transform: `translateX(${state.section * 100}%)` }}>
            <span className="pg-naive pg-fill" style={pane(999)} />
          </span>
          {SECTIONS.map((section, index) => (
            <button
              key={section}
              type="button"
              aria-pressed={index === state.section}
              onClick={() => onChange({ ...state, section: index })}
            >
              {section}
            </button>
          ))}
        </div>
        <div style={SHEET_ROW}>
          <label htmlFor={`${id}-quiet`}>Не беспокоить</label>
          <button
            id={`${id}-quiet`}
            type="button"
            role="switch"
            aria-checked={state.quiet}
            className="pg-switch"
            onClick={() => onChange({ ...state, quiet: !state.quiet })}
          >
            <span className="pg-switch-track" />
            <span className="pg-switch-thumb">
              <span className="pg-naive pg-fill" style={pane(999)} />
            </span>
          </button>
        </div>
        <div style={SHEET_ROW}>
          <label htmlFor={`${id}-volume`}>Громкость</label>
          <span style={SHEET_VALUE} aria-hidden="true">
            {state.volume} %
          </span>
        </div>
        <span className="pg-slider" style={{ '--value': state.volume / 100 } as CSSProperties}>
          <span className="pg-slider-track" />
          <span className="pg-slider-thumb">
            <span className="pg-naive pg-fill" style={pane(999)} />
          </span>
          <input
            id={`${id}-volume`}
            type="range"
            min={0}
            max={100}
            value={state.volume}
            aria-valuetext={`${state.volume} %`}
            onChange={(event) => onChange({ ...state, volume: Number(event.target.value) })}
          />
        </span>
      </div>

      <div style={BUTTON_ROW}>
        {controlButtons(false, dark).map((part, index) => (
          <Render key={index} part={part} naive />
        ))}
      </div>

      <nav className="pg-naive pg-dock" style={pane(999)} aria-label="Пример навигации">
        {PAGES.map((page, index) => (
          <button
            key={page}
            type="button"
            aria-current={index === state.page ? 'page' : undefined}
            onClick={() => onChange({ ...state, page: index })}
          >
            {page}
          </button>
        ))}
      </nav>
    </div>
  );
}

/**
 * The tabs, the switch and the slider lie on the card, not on the backdrop: a texture of the
 * backdrop would show the photograph through the card. Glass over the page itself fits them, and
 * the card is dark in every scene, so their text is light. The buttons and the dock float over
 * the backdrop and take its texture, each its own: the plates inside them must not.
 */
function LibraryControls({
  options,
  source,
  plates,
  dark,
  wide,
  state,
  onChange,
  id,
}: Omit<SetProps, 'naive'> & { wide: boolean; state: ControlsState; onChange: (next: ControlsState) => void; id: string }) {
  return (
    <GlassProvider {...shared(options)}>
      <div style={controlsColumn(wide)}>
        <div style={SHEET}>
          <GlassTabs
            theme="dark"
            aria-label="Раздел"
            tabs={SECTIONS.map((section, index) => ({ value: String(index), label: section }))}
            value={String(state.section)}
            onValueChange={(value) => onChange({ ...state, section: Number(value) })}
          />
          <div style={SHEET_ROW}>
            <GlassToggle theme="dark" checked={state.quiet} onCheckedChange={(quiet) => onChange({ ...state, quiet })}>
              Не беспокоить
            </GlassToggle>
          </div>
          <div style={SHEET_ROW}>
            <label htmlFor={`${id}-volume`}>Громкость</label>
            <span style={SHEET_VALUE} aria-hidden="true">
              {state.volume} %
            </span>
          </div>
          <GlassSlider
            theme="dark"
            id={`${id}-volume`}
            min={0}
            max={100}
            value={state.volume}
            aria-valuetext={`${state.volume} %`}
            onValueChange={(volume) => onChange({ ...state, volume })}
          />
        </div>

        <div style={BUTTON_ROW}>
          {controlButtons(plates, dark).map((part, index) => (
            <Render key={index} part={part} extra={{ source }} />
          ))}
        </div>

        <GlassNav
          source={source}
          {...dockLook(plates, dark)}
          aria-label="Пример навигации"
          items={PAGES.map((page, index) => ({ value: String(index), label: page }))}
          value={String(state.page)}
          onValueChange={(value) => onChange({ ...state, page: Number(value) })}
        />
      </div>
    </GlassProvider>
  );
}

/** Ten glass buttons at once: the scene of the frame budget. */
export function Ten({ naive, options, source, plates, dark, wide }: SetProps & { wide: boolean }) {
  const buttons = TEN.map((label) => (
    <Render key={label} part={tenPart(label, plates && !naive, dark)} naive={naive} extra={{ source }} />
  ));
  return (
    <div style={tenGrid(wide)} data-testid="ten">
      {naive ? buttons : <GlassProvider {...shared(options)}>{buttons}</GlassProvider>}
    </div>
  );
}
