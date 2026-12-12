import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { GLASS_DEFAULTS } from 'ultra-real-liquid-glass';
import type { GlassSourceElement, GlassTheme } from 'ultra-real-liquid-glass';
import type { SceneInput, SetId } from './code';
import { useFrameMeter, useRenderers } from './meter';
import type { PanelState } from './options';
import { INITIAL_PANEL, effectiveValue, glassOptions } from './options';
import { Panel } from './panel';
import { Backdrop, SCENES } from './scenes/backdrop';
import type { SceneId } from './scenes/backdrop';
import { Controls, Glasses, INITIAL_CONTROLS, Ten } from './sets';
import type { ControlsState } from './sets';
import { clampLayout, initialLayout } from './stage';
import type { GlassId, Layout } from './stage';
import './playground.css';

const SETS = [
  { id: 'glasses', label: 'Стёкла' },
  { id: 'controls', label: 'Контролы' },
  { id: 'ten', label: '10 стёкол' },
] as const satisfies readonly { id: SetId; label: string }[];

const MODES = [
  { id: 'real', label: 'Ultra Real' },
  { id: 'naive', label: 'Наивное' },
  { id: 'compare', label: 'Рядом' },
] as const;
type Mode = (typeof MODES)[number]['id'];

const pick = <T extends { id: string }>(list: readonly T[], value: string | null): T['id'] =>
  (list.find(({ id }) => id === value) ?? list[0]).id;

/** `?scene=video&set=ten&mode=compare&panel` opens the playground in that state; the address follows the choice. */
function readAddress() {
  const query = new URLSearchParams(location.search);
  return {
    scene: pick(SCENES, query.get('scene')),
    set: pick(SETS, query.get('set')),
    mode: pick(MODES, query.get('mode')),
    panel: query.has('panel'),
  };
}

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (listener) => {
      const list = matchMedia(query);
      list.addEventListener('change', listener);
      return () => list.removeEventListener('change', listener);
    },
    () => matchMedia(query).matches,
  );
}

/**
 * A row of choices of the chrome. The chrome is solid and quiet, in the tone of the scene: glass
 * in the chrome looked like the naive glassmorphism next to the glass on trial and argued with it
 * (review 2), so the only glass on screen is the glass being shown.
 */
function Segmented<T extends string>({
  legend,
  items,
  value,
  onChange,
  theme,
  className = '',
}: {
  legend: string;
  items: readonly { id: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  theme: GlassTheme;
  className?: string;
}) {
  return (
    <div className={`pg-chrome ${className}`} data-chrome-theme={theme}>
      <fieldset className="pg-segmented">
        <legend className="pg-sr-only">{legend}</legend>
        {items.map((item) => (
          <label key={item.id}>
            <input type="radio" name={legend} checked={value === item.id} onChange={() => onChange(item.id)} />
            <span>{item.label}</span>
          </label>
        ))}
      </fieldset>
    </div>
  );
}

const decimal = (value: number, digits: number) => value.toFixed(digits).replace('.', ',');

/** Frames per second as the counter shows them: whole numbers, and tenths below ten, where a whole number would lie. */
const rate = (fps: number) => (fps >= 9.95 ? String(Math.round(fps)) : decimal(fps, 1));

export function App() {
  const [initial] = useState(readAddress);
  const [scene, setScene] = useState<SceneId>(initial.scene);
  const [set, setSet] = useState<SetId>(initial.set);
  const [mode, setMode] = useState<Mode>(initial.mode);
  const [sheetOpen, setSheetOpen] = useState(initial.panel);
  const [panel, setPanel] = useState<PanelState>(INITIAL_PANEL);
  const [controls, setControls] = useState<ControlsState>(INITIAL_CONTROLS);
  const [ownPhoto, setOwnPhoto] = useState<string | null>(null);
  const [source, setSource] = useState<GlassSourceElement | null>(null);
  const [stage, setStage] = useState<HTMLElement | null>(null);
  const [layout, setLayout] = useState<Layout | null>(null);
  const [split, setSplit] = useState(0.5);
  // The drops merge only while the group draws them itself (WebGL over a texture).
  const [merging, setMerging] = useState(false);
  const [moved, setMoved] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const scenes = useRef<HTMLDivElement>(null);
  const wide = useMedia('(min-width: 900px)');
  const systemDark = useMedia('(prefers-color-scheme: dark)');
  const frames = useFrameMeter();
  const renderers = useRenderers(stage);

  useEffect(() => {
    if (!stage) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setLayout((current) => (current ? clampLayout(current, width, height) : initialLayout(width, height)));
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, [stage]);

  useEffect(() => {
    const query = new URLSearchParams(location.search);
    query.set('scene', scene);
    query.set('set', set);
    query.set('mode', mode);
    try {
      history.replaceState(null, '', `?${query}`);
    } catch {
      // A sandboxed frame (an embed, a preview) may refuse to change the address: the state stays on screen.
    }
  }, [scene, set, mode]);

  useEffect(() => (ownPhoto ? () => URL.revokeObjectURL(ownPhoto) : undefined), [ownPhoto]);

  // On a phone the row of scenes scrolls; the chosen one is brought clear of the fade at its end.
  useEffect(() => {
    const row = scenes.current?.querySelector('fieldset');
    const chosen = row?.querySelector('input:checked')?.parentElement;
    if (!row || !chosen) return;
    const fade = 28;
    if (chosen.offsetLeft + chosen.offsetWidth > row.scrollLeft + row.clientWidth - fade) {
      row.scrollLeft = chosen.offsetLeft + chosen.offsetWidth - row.clientWidth + fade;
    } else if (chosen.offsetLeft < row.scrollLeft) {
      row.scrollLeft = chosen.offsetLeft;
    }
  }, [scene]);

  const sceneInfo = SCENES.find(({ id }) => id === scene) ?? SCENES[0];
  const sceneTheme = sceneInfo.theme;
  const options = glassOptions(panel, sceneTheme);
  const theme = options.theme === 'auto' ? undefined : options.theme;
  const dark = options.theme === 'dark' || (options.theme === 'auto' && systemDark);
  const plates = panel.plates === 'auto' ? sceneInfo.plates : panel.plates === 'on';
  const radius = effectiveValue(panel, 'radius', sceneTheme) ?? GLASS_DEFAULTS.radius;
  const ior = effectiveValue(panel, 'ior', sceneTheme) ?? GLASS_DEFAULTS.ior;
  const code: SceneInput = {
    scene,
    sceneLabel: sceneInfo.label,
    set,
    setLabel: SETS.find(({ id }) => id === set)?.label ?? set,
    panel,
    sceneTheme,
    layout,
    radius,
    ior,
    plates,
    dark,
    controls,
    wide,
  };

  const chooseScene = (next: SceneId) => {
    setScene(next);
    if (next === 'own' && !ownPhoto) file.current?.click();
  };
  const move = (id: GlassId, x: number, y: number) => {
    if (!stage) return;
    setMoved(true);
    setLayout((current) => current && clampLayout({ ...current, [id]: { ...current[id], x, y } }, stage.clientWidth, stage.clientHeight));
  };
  const reset = () => {
    setPanel(INITIAL_PANEL);
    if (stage) setLayout(initialLayout(stage.clientWidth, stage.clientHeight));
  };

  const comparing = mode === 'compare';
  const layer = (naive: boolean) => {
    // Only the glass over the real backdrop gets the texture: the naive copy has no use for it.
    const look = { naive, options, source: naive ? undefined : (source ?? undefined), plates, dark };
    return (
      <div
        className="pg-layer"
        data-variant={naive ? 'naive' : 'real'}
        data-theme={theme}
        // In the comparison the naive copy only shows; touches pass through to the same glass below.
        inert={naive && comparing}
        aria-hidden={naive && comparing ? true : undefined}
        style={naive && comparing ? { clipPath: `inset(0 ${(1 - split) * 100}% 0 0)` } : undefined}
      >
        <Backdrop scene={scene} ownPhoto={ownPhoto} onSource={naive ? undefined : setSource} />
        {set === 'glasses' && layout && (
          <Glasses {...look} radius={radius} ior={ior} layout={layout} onMove={move} onLive={naive ? undefined : setMerging} />
        )}
        {set === 'controls' && <Controls {...look} wide={wide} state={controls} onChange={setControls} />}
        {set === 'ten' && <Ten {...look} wide={wide} />}
      </div>
    );
  };

  return (
    <div className="pg" lang="ru">
      <main className="pg-stage" ref={setStage} data-testid="stage">
        {mode !== 'naive' && layer(false)}
        {mode !== 'real' && layer(true)}
        {comparing && <SplitHandle split={split} onChange={setSplit} stage={stage} />}
        {scene === 'own' && !ownPhoto && (
          <div className="pg-empty">
            <p>Фото не выбрано. Стекло ляжет поверх вашего снимка, файл никуда не отправляется.</p>
            <button type="button" className="pg-solid-button" onClick={() => file.current?.click()}>
              Выбрать фото
            </button>
          </div>
        )}
      </main>

      <header className="pg-top">
        <h1 className="pg-sr-only">Ultra Real Liquid Glass: песочница</h1>
        <div className="pg-scroll" ref={scenes}>
          <Segmented legend="Фон" items={SCENES} value={scene} onChange={chooseScene} theme={sceneTheme} />
        </div>
        <p
          className="pg-status"
          data-testid="status"
          data-chrome-theme={sceneTheme}
          data-fps={frames?.fps.toFixed(1)}
          data-frame-ms={frames?.average.toFixed(2)}
          data-worst-ms={frames?.worst.toFixed(0)}
        >
          <span data-testid="renderer">{renderers || '—'}</span>
          <span>{frames ? `${rate(frames.fps)} к/с` : '… к/с'}</span>
          <span>{frames ? `${decimal(frames.average, 1)} мс` : '… мс'}</span>
          <span>{frames ? `макс ${Math.round(frames.worst)}` : ''}</span>
        </p>
        {renderers === 'fallback' && (
          <p className="pg-hint">Этот браузер не даёт SVG-фильтр фону: стекло без преломления, с размытием.</p>
        )}
        {scene === 'own' && ownPhoto && (
          <button type="button" className="pg-solid-button pg-small" onClick={() => file.current?.click()}>
            Другое фото
          </button>
        )}
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          data-testid="own-photo-input"
          onChange={(event) => {
            const picked = event.target.files?.[0];
            if (picked) {
              setOwnPhoto(URL.createObjectURL(picked));
              setScene('own');
            }
            event.target.value = '';
          }}
        />
      </header>

      <section className="pg-bottom" aria-label="Сцена">
        {merging && !moved && set === 'glasses' && mode !== 'naive' && (
          <p className="pg-drag-hint">Потяните «+» к «Продолжить»: капли сольются</p>
        )}
        <Segmented legend="На сцене" items={SETS} value={set} onChange={setSet} theme={sceneTheme} />
        <div className="pg-bottom-row">
          <Segmented legend="Стекло" items={MODES} value={mode} onChange={setMode} theme={sceneTheme} />
          <button
            type="button"
            className="pg-chrome-button pg-panel-toggle"
            data-chrome-theme={sceneTheme}
            aria-expanded={sheetOpen}
            onClick={() => setSheetOpen(!sheetOpen)}
          >
            Параметры
          </button>
        </div>
      </section>

      <Panel
        state={panel}
        onChange={setPanel}
        onReset={reset}
        sceneTheme={sceneTheme}
        scenePlates={sceneInfo.plates}
        scene={code}
        mode={mode}
        hidden={!wide && !sheetOpen}
        onClose={() => setSheetOpen(false)}
      />
    </div>
  );
}

/** The border of the comparison: naive glassmorphism to the left of it, the library to the right. */
function SplitHandle({ split, onChange, stage }: { split: number; onChange: (split: number) => void; stage: HTMLElement | null }) {
  const dragging = useRef(false);
  const follow = (event: ReactPointerEvent) => {
    if (!dragging.current || !stage) return;
    const box = stage.getBoundingClientRect();
    onChange(Math.min(0.95, Math.max(0.05, (event.clientX - box.left) / box.width)));
  };
  const keys = (event: ReactKeyboardEvent) => {
    const step = { ArrowLeft: -0.05, ArrowRight: 0.05, Home: -1, End: 1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    onChange(Math.min(0.95, Math.max(0.05, split + step)));
  };
  const percent = Math.round(split * 100);
  return (
    <>
      <span className="pg-split-label pg-split-left" style={{ right: `${100 - percent}%` }}>
        Наивное
      </span>
      <span className="pg-split-label pg-split-right" style={{ left: `${percent}%` }}>
        Ultra Real
      </span>
      <div
        className="pg-split"
        style={{ left: `${percent}%` }}
        role="slider"
        tabIndex={0}
        aria-label="Граница сравнения"
        aria-valuemin={5}
        aria-valuemax={95}
        aria-valuenow={percent}
        aria-valuetext={`${percent} % слева — наивное стекло`}
        onKeyDown={keys}
        onPointerDown={(event) => {
          dragging.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={follow}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
      >
        <span className="pg-split-knob" />
      </div>
    </>
  );
}
