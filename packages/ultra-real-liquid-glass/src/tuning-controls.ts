import type { GlassOptions } from './core/options';

/** What the panel edits: every option of `<Glass>` except the backdrop element and the preset. */
export type Tunable = Omit<GlassOptions, 'source' | 'preset'>;
type NumberKey = {
  [K in keyof Tunable]-?: NonNullable<Tunable[K]> extends number ? K : never;
}[keyof Tunable];
type ChoiceKey = 'shape' | 'profile' | 'renderer' | 'quality' | 'theme';

export interface NumberControl {
  kind: 'number';
  key: NumberKey;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
  /** 0 on the slider means "not set": the size of the element decides. */
  auto?: boolean;
}
export interface ChoiceControl {
  kind: 'choice';
  key: ChoiceKey;
  label: string;
  /** An empty value leaves the option unset. */
  choices: { value: string; label: string }[];
}
export interface ToggleControl {
  kind: 'toggle';
  key: 'lightFollowsPointer';
  label: string;
}
export interface ColorControl {
  kind: 'color';
  key: 'tintColor';
  label: string;
}
export type Control = NumberControl | ChoiceControl | ToggleControl | ColorControl;

export const GROUPS: { title: string; controls: Control[] }[] = [
  {
    title: 'Форма',
    controls: [
      { kind: 'number', key: 'radius', label: 'Скругление', min: 0, max: 80, step: 1, unit: 'px' },
      {
        kind: 'choice',
        key: 'shape',
        label: 'Углы',
        choices: [
          { value: 'round', label: 'круг' },
          { value: 'squircle', label: 'суперэллипс' },
        ],
      },
      {
        kind: 'choice',
        key: 'profile',
        label: 'Профиль кромки',
        choices: [
          { value: 'convex', label: 'выпуклый' },
          { value: 'squircle', label: 'мягкий' },
          { value: 'concave', label: 'вогнутый' },
          { value: 'lip', label: 'губа' },
        ],
      },
      { kind: 'number', key: 'bezel', label: 'Кромка', min: 0, max: 80, step: 1, unit: 'px', auto: true },
      { kind: 'number', key: 'thickness', label: 'Толщина', min: 0, max: 80, step: 1, unit: 'px', auto: true },
    ],
  },
  {
    title: 'Оптика',
    controls: [
      { kind: 'number', key: 'ior', label: 'Преломление', min: 1, max: 2.4, step: 0.01 },
      { kind: 'number', key: 'dispersion', label: 'Дисперсия', min: 0, max: 0.6, step: 0.01 },
      { kind: 'number', key: 'frost', label: 'Матовость', min: 0, max: 24, step: 0.5, unit: 'px' },
      { kind: 'number', key: 'saturation', label: 'Насыщенность', min: 0.5, max: 2.2, step: 0.05 },
    ],
  },
  {
    title: 'Тело',
    controls: [
      { kind: 'number', key: 'tint', label: 'Тонировка', min: 0, max: 0.6, step: 0.01 },
      { kind: 'color', key: 'tintColor', label: 'Цвет тонировки' },
      { kind: 'number', key: 'minTint', label: 'Ореол текста', min: 0, max: 1, step: 0.01 },
      { kind: 'number', key: 'elevation', label: 'Тень', min: 0, max: 2.5, step: 0.05 },
    ],
  },
  {
    title: 'Свет',
    controls: [
      { kind: 'number', key: 'specular', label: 'Блик', min: 0, max: 1, step: 0.01 },
      { kind: 'number', key: 'lightAngle', label: 'Откуда свет', min: -180, max: 180, step: 1, unit: '°' },
      { kind: 'toggle', key: 'lightFollowsPointer', label: 'Свет за указателем' },
    ],
  },
  {
    title: 'Поведение',
    controls: [
      { kind: 'number', key: 'elasticity', label: 'Упругость', min: 0, max: 3, step: 0.05 },
      {
        kind: 'choice',
        key: 'renderer',
        label: 'Режим',
        choices: ['auto', 'svg', 'webgl', 'fallback'].map((value) => ({ value, label: value })),
      },
      {
        kind: 'choice',
        key: 'quality',
        label: 'Качество',
        choices: ['auto', 'high', 'low'].map((value) => ({ value, label: value })),
      },
      {
        kind: 'choice',
        key: 'theme',
        label: 'Текст на стекле',
        choices: [
          { value: '', label: 'по фону' },
          { value: 'light', label: 'тёмный' },
          { value: 'dark', label: 'светлый' },
          { value: 'auto', label: 'по системе' },
        ],
      },
    ],
  },
];
