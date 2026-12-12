import { useEffect, useId, useState } from 'react';
import type { GlassTheme } from 'ultra-real-liquid-glass';
import type { CodeLanguage, SceneInput } from './code';
import { aiPrompt, codeKeys, sceneCode } from './code';
import type { ChoiceControl, ColorControl, Control, NumberControl, PanelState, Plates, PresetName, ToggleControl, Tunable } from './options';
import { GROUPS, PRESETS, effectiveValue } from './options';
import { PHOTOS } from './scenes/photos';

const decimals = (step: number) => (step >= 1 ? 0 : step >= 0.1 ? 1 : 2);

function formatNumber(value: number, { step, unit }: NumberControl): string {
  const text = value.toFixed(decimals(step)).replace('.', ',').replace('-', '−');
  if (!unit) return text;
  return unit === '°' ? `${text}°` : `${text} ${unit}`;
}

interface RowProps<C extends Control> {
  control: C;
  value: Tunable[C['key']];
  marked: boolean;
  onChange: (value: Tunable[C['key']]) => void;
}

function Name({ control, htmlFor }: { control: Control; htmlFor: string }) {
  return (
    <label className="pg-name" htmlFor={htmlFor}>
      {control.label}
      <code>{control.key}</code>
    </label>
  );
}

function NumberRow({ control, value, marked, onChange }: RowProps<NumberControl>) {
  const id = useId();
  const shown = value === undefined ? 'авто' : formatNumber(value, control);
  return (
    <div className="pg-row" data-marked={marked || undefined}>
      <Name control={control} htmlFor={id} />
      <span className="pg-value" aria-hidden="true">
        {shown}
      </span>
      <input
        id={id}
        type="range"
        aria-valuetext={shown}
        min={control.min}
        max={control.max}
        step={control.step}
        value={value ?? 0}
        onChange={(event) => {
          const next = Number(event.target.value);
          onChange(control.auto && next === 0 ? undefined : next);
        }}
      />
    </div>
  );
}

function Choices<T extends string>({
  name,
  choices,
  value,
  onChange,
}: {
  name: string;
  choices: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="pg-segmented pg-segmented-small">
      {choices.map((choice) => (
        <label key={choice.value}>
          <input type="radio" name={name} checked={value === choice.value} onChange={() => onChange(choice.value)} />
          <span>{choice.label}</span>
        </label>
      ))}
    </div>
  );
}

function ChoiceRow({ control, value, marked, onChange }: RowProps<ChoiceControl>) {
  const name = useId();
  return (
    <fieldset className="pg-row" data-marked={marked || undefined}>
      <legend className="pg-name">
        {control.label}
        <code>{control.key}</code>
      </legend>
      <Choices
        name={name}
        choices={control.choices}
        value={(value ?? '') as string}
        onChange={(choice) => onChange((choice || undefined) as Tunable[ChoiceControl['key']])}
      />
    </fieldset>
  );
}

function ToggleRow({ control, value, marked, onChange }: RowProps<ToggleControl>) {
  return (
    <label className="pg-row pg-row-toggle" data-marked={marked || undefined}>
      <span className="pg-name">
        {control.label}
        <code>{control.key}</code>
      </span>
      <input type="checkbox" checked={value ?? false} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

function ColorRow({ control, value, marked, onChange }: RowProps<ColorControl>) {
  const id = useId();
  return (
    <div className="pg-row pg-row-color" data-marked={marked || undefined}>
      <Name control={control} htmlFor={id} />
      <span className="pg-value">{value ?? 'по теме'}</span>
      <span className="pg-color">
        <input id={id} type="color" value={value ?? '#ffffff'} onChange={(event) => onChange(event.target.value)} />
        {value && (
          <button type="button" onClick={() => onChange(undefined)}>
            Убрать
          </button>
        )}
      </span>
    </div>
  );
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // No Clipboard API outside a secure context (a phone opening the dev server by IP): the old way.
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const copied = document.execCommand('copy');
    area.remove();
    return copied;
  }
}

const PLATES: { value: Plates; label: string }[] = [
  { value: 'auto', label: 'по фону' },
  { value: 'off', label: 'на стекле' },
  { value: 'on', label: 'на подложке' },
];

const LANGUAGES: { value: CodeLanguage; label: string }[] = [
  { value: 'tsx', label: 'TSX' },
  { value: 'jsx', label: 'JSX' },
];

interface PanelProps {
  state: PanelState;
  onChange: (next: PanelState) => void;
  onReset: () => void;
  sceneTheme: GlassTheme;
  /** Whether the scene puts captions on plates when the panel leaves it to the scene. */
  scenePlates: boolean;
  /** The scene as the copied code describes it. */
  scene: SceneInput;
  mode: string;
  /** Hidden from the keyboard and screen readers while it is a closed sheet. */
  hidden: boolean;
  onClose: () => void;
}

export function Panel({ state, onChange, onReset, sceneTheme, scenePlates, scene, mode, hidden, onClose }: PanelProps) {
  const [message, setMessage] = useState('');
  const [lang, setLang] = useState<CodeLanguage>('tsx');
  const [showCode, setShowCode] = useState(() => matchMedia('(min-width: 900px)').matches);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(''), 2500);
    return () => clearTimeout(timer);
  }, [message]);
  const presetName = useId();
  const platesName = useId();
  const languageName = useId();
  const photo = scene.scene === 'evening' || scene.scene === 'photo' ? PHOTOS[scene.scene] : null;
  const code = sceneCode(scene, lang);
  const marked = codeKeys(state, sceneTheme);

  const set = (key: keyof Tunable, value: unknown) => onChange({ ...state, own: { ...state.own, [key]: value } });
  const pickPreset = (preset: PresetName | null) => onChange({ ...state, preset, own: state.own.theme ? { theme: state.own.theme } : {} });
  const copy = (text: string, done: string) =>
    copyText(text).then((copied) => setMessage(copied ? done : 'Не удалось скопировать: выделите код вручную'));

  const row = (control: Control) => {
    const common = { marked: marked.has(control.key), onChange: (value: unknown) => set(control.key, value) };
    const value = effectiveValue(state, control.key, sceneTheme);
    switch (control.kind) {
      case 'number':
        return <NumberRow key={control.key} control={control} value={value as number | undefined} {...common} />;
      case 'choice':
        // The theme the scene picked shows as "по фону" until it is chosen by hand.
        return (
          <ChoiceRow
            key={control.key}
            control={control}
            value={(control.key === 'theme' ? state.own.theme : value) as Tunable[ChoiceControl['key']]}
            {...common}
          />
        );
      case 'toggle':
        return <ToggleRow key={control.key} control={control} value={value as boolean | undefined} {...common} />;
      case 'color':
        return <ColorRow key={control.key} control={control} value={value as string | undefined} {...common} />;
    }
  };

  return (
    <aside className="pg-panel" aria-label="Параметры стекла" inert={hidden} data-open={!hidden || undefined}>
      <div className="pg-panel-head">
        <h2>Параметры</h2>
        <button type="button" className="pg-quiet-button" onClick={onReset}>
          Сбросить
        </button>
        <button type="button" className="pg-quiet-button pg-panel-close" onClick={onClose}>
          Готово
        </button>
      </div>
      <div className="pg-panel-body">
        <fieldset className="pg-row">
          <legend className="pg-name">
            Пресет<code>preset</code>
          </legend>
          <Choices
            name={presetName}
            choices={[{ value: '', label: 'без' }, ...(Object.keys(PRESETS) as PresetName[]).map((preset) => ({ value: preset, label: preset }))]}
            value={state.preset ?? ''}
            onChange={(preset) => pickPreset((preset || null) as PresetName | null)}
          />
        </fieldset>
        <fieldset className="pg-row" data-marked={scene.plates || undefined}>
          <legend className="pg-name">Подписи{scenePlates && state.plates === 'auto' ? ' · над текстом — на подложке' : ''}</legend>
          <Choices name={platesName} choices={PLATES} value={state.plates} onChange={(plates) => onChange({ ...state, plates })} />
        </fieldset>
        {GROUPS.map(({ title, controls }) => (
          <section key={title} className="pg-group" aria-label={title}>
            <h3>{title}</h3>
            {controls.map(row)}
          </section>
        ))}
        <p className="pg-note">
          Точкой отмечено то, что попадёт в код. Код переносит компоненты, размеры, стили, параметры,{' '}
          {scene.set === 'glasses' ? 'перетаскивание, ' : ''}фон-текстура (<code>source</code>), если сцена на снимке или видео.
          {(scene.scene === 'article' || scene.scene === 'interface') && ' Текстовый фон в коде — сокращённый образец.'}
          {mode === 'naive' ? ' На экране наивное стекло — код описывает Ultra Real.' : ''}
        </p>
        <section className="pg-code" aria-label="Код сцены">
          <div className="pg-copy-row">
            <Choices name={languageName} choices={LANGUAGES} value={lang} onChange={setLang} />
            <button type="button" className="pg-quiet-button" aria-expanded={showCode} onClick={() => setShowCode(!showCode)}>
              {showCode ? 'Скрыть код' : 'Показать код'}
            </button>
          </div>
          {showCode && (
            <pre data-testid="code" tabIndex={0}>
              <code>{code}</code>
            </pre>
          )}
        </section>
      </div>
      <div className="pg-copy">
        <div className="pg-copy-row">
          <button type="button" className="pg-copy-button" onClick={() => copy(code, 'Код скопирован')}>
            Копировать код
          </button>
          <button type="button" className="pg-copy-button pg-copy-ai" onClick={() => copy(aiPrompt(scene, lang), 'Задание для ИИ скопировано')}>
            Скопировать для ИИ
          </button>
        </div>
        {photo && (
          <a className="pg-download-backdrop" href={photo.url} download={photo.file}>
            Скачать фон · {photo.file}
          </a>
        )}
        <p className="pg-toast" role="status">
          {message}
        </p>
      </div>
    </aside>
  );
}
