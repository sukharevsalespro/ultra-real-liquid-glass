import type { CSSProperties } from 'react';
import type { GlassOptions } from 'ultra-real-liquid-glass';

/*
 * What stands on the stage, as data: the playground renders it (sets.tsx) and «Копировать код»
 * prints it (code.ts), so the copied code is the glass on screen, sizes and styles included.
 * Everything a glass of the stage looks like is here, inline; playground.css keeps only what an
 * inline style cannot say (focus rings, the naive look).
 */

/** The type of the playground; copied with the scene, so the glass carries the same text. */
export const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

/** A backdrop over the whole stage, a photograph or a video cut to fit (WebGL reads `object-fit`). */
export const COVER: CSSProperties = {
  position: 'absolute',
  inset: 0,
  display: 'block',
  width: '100%',
  height: '100%',
  objectFit: 'cover',
};

/**
 * Colour fields with crisp stripes across them: a plain gradient gives the rim nothing to bend,
 * and glass over it looked like the naive blur (review 2). The stripes are light enough for dark
 * text on clear glass.
 */
export const GRADIENT = [
  'repeating-linear-gradient(118deg, rgb(255 255 255 / 0.28) 0 13px, rgb(255 255 255 / 0) 13px 30px)',
  'radial-gradient(60% 50% at 18% 22%, #ff8a3d 0%, rgb(255 138 61 / 0) 70%)',
  'radial-gradient(55% 45% at 82% 26%, #f2c14e 0%, rgb(242 193 78 / 0) 70%)',
  'radial-gradient(70% 60% at 74% 86%, #1f7a6d 0%, rgb(31 122 109 / 0) 70%)',
  'radial-gradient(60% 55% at 12% 84%, #c2405a 0%, rgb(194 64 90 / 0) 72%)',
  'linear-gradient(160deg, #f6e7cf, #e9d3b4)',
].join(', ');

/** The group of drops spans the stage: its canvas draws the merged drops over the backdrop. */
export const DROPS_STYLE: CSSProperties = { position: 'absolute', inset: 0, pointerEvents: 'none' };

/** Reach of the merge, CSS px: drops this close flow into one. */
export const SMOOTHNESS = 30;

/** A press that travels less than this, CSS px, stays a click. */
export const DRAG_THRESHOLD = 4;

export interface Placement {
  x: number;
  y: number;
  width: number;
  height: number;
}
export type GlassId = 'card' | 'pill' | 'round';
export const GLASS_IDS: readonly GlassId[] = ['card', 'pill', 'round'];
export type Layout = Record<GlassId, Placement>;

/** A card with a large figure and two buttons above it, around the middle of the stage (higher on a phone, above the sheet). */
export function initialLayout(width: number, height: number): Layout {
  const narrow = width < 600;
  const cardWidth = Math.min(narrow ? 340 : 400, width - 32);
  const cardHeight = Math.round(cardWidth * 0.58);
  const card = {
    x: Math.round((width - cardWidth) / 2),
    y: Math.round((narrow ? 0.42 : 0.5) * height - cardHeight / 2),
    width: cardWidth,
    height: cardHeight,
  };
  // Apart by more than the reach of the merge (SMOOTHNESS), so that the drops start separate and
  // flow together only when dragged close.
  return {
    card,
    pill: { x: card.x, y: card.y - 104, width: 196, height: 56 },
    round: { x: card.x + cardWidth - 72, y: card.y - 120, width: 72, height: 72 },
  };
}

/** Keeps at least half of every glass on a stage of the new size. */
export function clampLayout(layout: Layout, width: number, height: number): Layout {
  const clamp = (place: Placement): Placement => ({
    ...place,
    x: Math.min(width - place.width / 2, Math.max(-place.width / 2, place.x)),
    y: Math.min(height - place.height / 2, Math.max(-place.height / 2, place.y)),
  });
  return { card: clamp(layout.card), pill: clamp(layout.pill), round: clamp(layout.round) };
}

/** A value a printed prop or style can hold. */
export type Literal = string | number | boolean;

/** A child that is a JavaScript expression in the copied code (`{label}`), not text. */
export interface Expression {
  expression: string;
}

/**
 * One element of the stage: a component of the library or a tag, its props, an inline style and
 * its children. `spread` is a named options object laid under the props (`{...PLATE}`).
 */
export interface Part {
  type: 'Glass' | 'GlassPanel' | 'GlassButton' | 'span';
  props: Record<string, Literal | undefined>;
  spread?: { name: 'PLATE'; values: GlassOptions };
  style?: CSSProperties;
  children: (Part | string | Expression)[];
  /** Attributes for the playground and its tests only, left out of the copied code. */
  local?: Record<string, string>;
}

/**
 * The plate under the captions of glass over text: frosted glass without a rim, a highlight, a
 * shadow or a spring of its own, so that the clear glass around it keeps its sharp, bending rim.
 * Clear glass with a caption right over a page of text did not read with any halo (review 2:
 * the naive blur read better on the article, the interface and the video); the plate is the
 * frosted middle of a real glass pane, not a halo around the letters.
 */
export function plateOptions(dark: boolean): GlassOptions {
  return {
    frost: 10,
    tint: dark ? 0.55 : 0.62,
    tintColor: dark ? '#0d1013' : '#ffffff',
    minTint: 0,
    thickness: 0,
    specular: 0,
    elevation: 0,
    elasticity: 0,
    lightFollowsPointer: false,
  };
}

/** Text on a plate: the colour the plate's tint is made for. */
export const plateInk = (dark: boolean) => (dark ? '#ffffff' : '#10131a');

const text = (value: string, style: CSSProperties): Part => ({ type: 'span', props: {}, style, children: [value] });

const FILL_CENTRED: CSSProperties = { width: '100%', height: '100%', display: 'grid', placeItems: 'center' };

/** A plate inside a glass: by default filling its padding box with the caption centred on it. */
function plate(dark: boolean, radius: number, children: Part['children'], layout: CSSProperties = FILL_CENTRED): Part {
  return {
    type: 'Glass',
    props: { as: 'span', radius },
    spread: { name: 'PLATE', values: plateOptions(dark) },
    style: { ...layout, color: plateInk(dark) },
    children,
    local: { 'data-plate': '' },
  };
}

export interface DropsInput {
  layout: Layout;
  /** Radius of the card, from the panel; the buttons stay pills. */
  radius: number;
  /** The index of refraction the card shows. */
  ior: number;
  /** Captions on frosted plates. */
  plates: boolean;
  /** Light text and dark plates (the theme of the glass). */
  dark: boolean;
}

const decimal = (value: number, digits: number) => value.toFixed(digits).replace('.', ',');

/** Space between the card and its plate, CSS px. */
const CARD_INSET = 12;

/**
 * The three glasses of the set «Стёкла»: a card with a large figure, a pill and a round button.
 * With plates the card keeps a clear window above its caption, where the rim bends the page.
 */
export function dropParts({ layout, radius, ior, plates, dark }: DropsInput): Record<GlassId, Part> {
  const label = text('Показатель преломления', { fontSize: 14, fontWeight: 600 });
  const value = text(decimal(ior, 2), {
    fontSize: 78,
    fontWeight: 200,
    lineHeight: 0.95,
    letterSpacing: '-0.045em',
    fontVariantNumeric: 'tabular-nums',
  });
  const size = ({ width, height }: Placement): CSSProperties => ({ boxSizing: 'border-box', width, height });
  const card: Part = {
    type: 'GlassPanel',
    props: { radius, minTint: plates ? 0 : undefined },
    style: {
      ...size(layout.card),
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'flex-end',
      alignItems: plates ? 'flex-start' : undefined,
      padding: plates ? CARD_INSET : '18px 22px 14px',
    },
    children: plates
      ? [plate(dark, Math.max(0, radius - CARD_INSET), [label, value], { display: 'flex', flexDirection: 'column', padding: '10px 16px 8px' })]
      : [label, value],
    local: { 'data-testid': 'card' },
  };
  const button = (place: Placement, inset: number, style: CSSProperties, children: string[], aria?: string): Part => ({
    type: 'GlassButton',
    props: { radius: 999, 'aria-label': aria, minTint: plates ? 0 : undefined },
    style: { ...size(place), padding: plates ? inset : 0, cursor: 'inherit', ...style },
    children: plates ? [plate(dark, 999, children)] : children,
  });
  return {
    card,
    pill: button(layout.pill, 7, { fontSize: 17 }, ['Продолжить']),
    round: button(layout.round, 12, { fontSize: 38, fontWeight: 400, lineHeight: 1 }, ['+'], 'Добавить'),
  };
}

export const TEN = ['Сегодня', 'Завтра', 'Неделя', 'Месяц', 'Год', 'Все', 'Избранное', 'Архив', 'Черновики', 'Корзина'];

/** The grid of ten buttons, in the middle of the stage: two columns on a phone, five on a wide screen. */
export function tenGrid(wide: boolean): CSSProperties {
  return {
    position: 'absolute',
    top: wide ? '50%' : '44%',
    left: '50%',
    display: 'grid',
    gridTemplateColumns: wide ? 'repeat(5, 168px)' : 'repeat(2, 160px)',
    gap: 14,
    transform: 'translate(-50%, -50%)',
  };
}

/** One of the ten: a pill of glass, its caption on a plate over text. */
export function tenPart(label: string | Expression, plates: boolean, dark: boolean): Part {
  return {
    type: 'GlassButton',
    props: { minTint: plates ? 0 : undefined },
    style: { height: 52, padding: plates ? 6 : 0, fontSize: 15 },
    children: plates ? [plate(dark, 999, [label])] : [label],
  };
}

/** Layout of the set «Контролы»: a settings card, a row of buttons and a dock under it. */
export function controlsColumn(wide: boolean): CSSProperties {
  return {
    position: 'absolute',
    top: wide ? '50%' : '42%',
    left: '50%',
    display: 'flex',
    flexDirection: 'column',
    gap: 18,
    width: 'min(340px, calc(100% - 32px))',
    transform: 'translate(-50%, -50%)',
  };
}

/**
 * The settings card under the tabs, the switch and the slider: graphite, not white. Over white
 * the lens of the tabs and the thumb were white on white, a pill with a shadow (review 2: «CSS
 * plastic»); over a dark card their highlight and rim show what they are.
 */
export const SHEET: CSSProperties = {
  display: 'grid',
  gap: 6,
  padding: '16px 16px 14px',
  borderRadius: 24,
  background: '#16191c',
  color: '#f1f3f2',
  fontSize: 15,
  boxShadow: '0 1px 2px rgb(0 0 0 / 0.3), 0 10px 30px rgb(0 0 0 / 0.28)',
};

export const SHEET_ROW: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  minHeight: 44,
};

export const SHEET_VALUE: CSSProperties = { color: '#aab2ae', fontSize: 13, fontVariantNumeric: 'tabular-nums' };

export const BUTTON_ROW: CSSProperties = { display: 'flex', alignItems: 'center', gap: 12 };

export const SECTIONS = ['Обзор', 'Фото', 'Карта'];
export const PAGES = ['Главная', 'Поиск', 'Заказы', 'Профиль'];

/** The buttons under the card: two wide pills and a round one, their captions on plates over text. */
export function controlButtons(plates: boolean, dark: boolean): Part[] {
  const pill = (label: string): Part => ({
    type: 'GlassButton',
    props: { minTint: plates ? 0 : undefined },
    style: { flex: 1, height: 48, padding: plates ? 6 : 0, fontSize: 16 },
    children: plates ? [plate(dark, 999, [label])] : [label],
  });
  return [
    pill('Отмена'),
    pill('Готово'),
    {
      type: 'GlassButton',
      props: { 'aria-label': 'Добавить', minTint: plates ? 0 : undefined },
      style: { flex: 'none', width: 48, height: 48, padding: plates ? 6 : 0, fontSize: 30, fontWeight: 400, lineHeight: 1 },
      children: plates ? [plate(dark, 999, ['+'])] : ['+'],
    },
  ];
}

/**
 * The dock over text: its captions are small and spread over its whole length, so the whole
 * body is the frosted plate (as an app's tab bar over a page), and the rim still bends.
 */
export function dockLook(plates: boolean, dark: boolean): GlassOptions {
  if (!plates) return {};
  const { frost, tint, tintColor, minTint } = plateOptions(dark);
  return { frost, tint, tintColor, minTint };
}
