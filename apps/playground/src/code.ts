import type { CSSProperties } from 'react';
import { GLASS_DEFAULTS } from 'ultra-real-liquid-glass';
import type { GlassTheme } from 'ultra-real-liquid-glass';
import type { PanelState, Tunable } from './options';
import { PRESETS, TUNABLE_KEYS, effectiveValue } from './options';
import { FULL_DOCS, PACKAGE } from './package';
import type { SceneId } from './scenes/backdrop';
import { PHOTOS } from './scenes/photos';
import type { ControlsState } from './sets';
import type { Expression, Layout, Literal, Part } from './stage';
import {
  BUTTON_ROW,
  COVER,
  DROPS_STYLE,
  FONT,
  GLASS_IDS,
  GRADIENT,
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
  plateOptions,
  tenGrid,
  tenPart,
} from './stage';

/*
 * «Копировать код» and «Скопировать для ИИ»: the scene on screen as a component to paste, built
 * from the same parts the stage renders (stage.ts), and the same code with what an assistant
 * needs to reproduce it in someone else's project.
 */

export type CodeLanguage = 'tsx' | 'jsx';
export type SetId = 'glasses' | 'controls' | 'ten';

/** The options of the panel worth writing down: those that differ from the preset or the library's defaults. */
export function panelAttributes(state: PanelState, sceneTheme: GlassTheme): [keyof Tunable, Literal][] {
  const preset: Tunable | undefined = state.preset ? PRESETS[state.preset] : undefined;
  const result: [keyof Tunable, Literal][] = [];
  for (const key of TUNABLE_KEYS) {
    const value = effectiveValue(state, key, sceneTheme);
    const base = preset?.[key] ?? (GLASS_DEFAULTS as Tunable)[key];
    // The scene's theme counts as set by hand: the library does not know the scene.
    if (value !== undefined && value !== base) result.push([key, value as Literal]);
  }
  return result;
}

export function codeKeys(state: PanelState, sceneTheme: GlassTheme): Set<keyof Tunable> {
  return new Set(panelAttributes(state, sceneTheme).map(([key]) => key));
}

export interface SceneInput {
  scene: SceneId;
  sceneLabel: string;
  set: SetId;
  setLabel: string;
  panel: PanelState;
  sceneTheme: GlassTheme;
  /** Where the glasses of «Стёкла» stand, CSS px from the top left of the stage. */
  layout: Layout | null;
  /** Radius of the card and the index the card shows. */
  radius: number;
  ior: number;
  plates: boolean;
  /** The text on the glass is light. */
  dark: boolean;
  controls: ControlsState;
  /** The stage is laid out for a wide screen (the grid of ten and the controls sit differently). */
  wide: boolean;
}

/** Scenes whose backdrop the glass gets as a texture, and what the copied code puts there. */
type Texture = { tag: 'img'; file: string } | { tag: 'board' };
const TEXTURES: Partial<Record<SceneId, Texture>> = {
  evening: { tag: 'img', file: PHOTOS.evening.file },
  photo: { tag: 'img', file: PHOTOS.photo.file },
  own: { tag: 'img', file: 'my-photo.jpg' },
  video: { tag: 'board' },
};

function backdropInstructions(scene: SceneId): string {
  switch (scene) {
    case 'evening':
    case 'photo':
      return `Скачай ${PHOTOS[scene].file} по ссылке «Скачать фон» рядом с кнопкой копирования и положи файл в public/${PHOTOS[scene].file}.`;
    case 'own':
      return 'Своё фото остаётся у тебя. Положи исходное изображение в public/my-photo.jpg или укажи его путь в BACKDROP.';
    case 'video':
      return 'Компонент DepartureBoard из пакета рисует то же анимированное табло, что и песочница. Отдельный видеофайл не нужен.';
    case 'gradient':
      return 'Код содержит градиент из песочницы.';
    default:
      return 'Текстовый фон в коде — сокращённый образец. Замени его содержимым своей страницы.';
  }
}

const quote = (value: string) => (value.includes("'") ? JSON.stringify(value) : `'${value.replace(/\\/g, '\\\\')}'`);

function literal(value: Literal | CSSProperties[keyof CSSProperties]): string {
  if (typeof value === 'string') return quote(value);
  // Slider steps are decimal; four places drop the binary noise of 0.1 + 0.2 and keep every step.
  if (typeof value === 'number') return String(Number(value.toFixed(4)));
  return String(value);
}

function attribute(name: string, value: Literal): string {
  if (typeof value === 'string' && !/["{}<>\n]/.test(value)) return `${name}="${value}"`;
  return `${name}={${literal(value)}}`;
}

/** `{ width: 340, padding: '18px 22px 14px' }`, the keys in the order they were written. */
function styleObject(style: CSSProperties | Record<string, Literal | undefined>, raw: Record<string, string> = {}): string {
  const entries = Object.entries(style)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}: ${raw[key] ?? literal(value as Literal)}`);
  return entries.length ? `{ ${entries.join(', ')} }` : '{}';
}

interface Printer {
  lang: CodeLanguage;
  lines: string[];
}

/** Opening tag over one line when it fits, one attribute per line when it does not. */
function open(out: Printer, depth: number, name: string, attributes: string[], selfClosing = false) {
  const pad = '  '.repeat(depth);
  const end = selfClosing ? ' />' : '>';
  const flat = `${pad}<${name}${attributes.map((item) => ` ${item}`).join('')}${end}`;
  if (flat.length <= 110 || !attributes.length) {
    out.lines.push(flat);
    return;
  }
  out.lines.push(`${pad}<${name}`);
  for (const item of attributes) out.lines.push(`${pad}  ${item}`);
  out.lines.push(`${pad}${selfClosing ? '/>' : '>'}`);
}

function printPart(out: Printer, part: Part | string | Expression, depth: number, extra: string[] = []) {
  const pad = '  '.repeat(depth);
  if (typeof part === 'string') {
    out.lines.push(`${pad}${part}`);
    return;
  }
  if ('expression' in part) {
    out.lines.push(`${pad}{${part.expression}}`);
    return;
  }
  const attributes = [
    ...extra,
    ...(part.spread ? [`{...${part.spread.name}}`] : []),
    ...Object.entries(part.props).flatMap(([name, value]) => (value === undefined ? [] : [attribute(name, value)])),
    ...(part.style ? [`style={${styleObject(part.style)}}`] : []),
  ];
  const onlyText = part.children.length === 1 && typeof part.children[0] === 'string';
  if (onlyText) {
    const line = `${pad}<${part.type}${attributes.map((item) => ` ${item}`).join('')}>${part.children[0]}</${part.type}>`;
    if (line.length <= 110) {
      out.lines.push(line);
      return;
    }
  }
  open(out, depth, part.type, attributes, part.children.length === 0);
  if (!part.children.length) return;
  for (const child of part.children) printPart(out, child, depth + 1);
  out.lines.push(`${pad}</${part.type}>`);
}

/** Glass options of the panel as props of a provider or a group: the card carries the radius itself. */
function optionAttributes(input: SceneInput): string[] {
  return [
    ...(input.panel.preset ? [`preset={${input.panel.preset}}`] : []),
    ...panelAttributes(input.panel, input.sceneTheme)
      .filter(([key]) => key !== 'radius')
      .map(([key, value]) => attribute(key, value)),
  ];
}

const SOURCE = 'backdrop';

function backdrop(out: Printer, input: SceneInput, depth: number) {
  const pad = '  '.repeat(depth);
  const texture = TEXTURES[input.scene];
  if (texture?.tag === 'img') {
    out.lines.push(`${pad}<img ref={${SOURCE}} src={BACKDROP} alt="" style={${styleObject(COVER)}} />`);
  } else if (texture?.tag === 'board') {
    out.lines.push(`${pad}<DepartureBoard onSource={setBackdrop} style={${styleObject(COVER)}} />`);
  } else if (input.scene === 'gradient') {
    out.lines.push(`${pad}<div style={${styleObject({ position: 'absolute', inset: 0, background: 'GRADIENT' }, { background: 'GRADIENT' })}} />`);
  } else if (input.scene === 'article') {
    // The top of the article as the playground sets it on a phone (scenes/article.tsx, playground.css).
    out.lines.push(
      `${pad}{/* Фон — ваша страница: стекло гнёт то, что под ним. Здесь — начало статьи из песочницы. */}`,
      `${pad}<article lang="ru" style={${styleObject({ position: 'absolute', inset: 0, overflow: 'hidden', padding: '112px 18px 0', background: '#f7f4ec', color: '#1c1d1a', font: "16px/1.55 Georgia, 'Noto Serif', 'DejaVu Serif', 'Times New Roman', serif", hyphens: 'auto' })}}>`,
      `${pad}  <p style={${styleObject({ margin: '0 0 0.8em', color: '#8f3416', font: 'FONT', letterSpacing: '0.06em', textTransform: 'uppercase' }, { font: '`600 12px/1.2 ${FONT}`' })}}>Оптика · 6 минут чтения</p>`,
      `${pad}  <h2 style={${styleObject({ margin: '0 0 0.4em', fontSize: 34, lineHeight: 1.08, letterSpacing: '-0.01em', hyphens: 'manual' })}}>Почему у стекла светится край</h2>`,
      `${pad}  <p style={${styleObject({ margin: '0 0 0.8em', fontSize: 19, fontStyle: 'italic', lineHeight: 1.45 })}}>`,
      `${pad}    Положите стакан с водой на газету и посмотрите на буквы сквозь стенку. Посередине они почти не меняются,`,
      `${pad}    а у края сжимаются в тонкую полоску, переворачиваются и расходятся цветной каймой. Всё, что стекло делает`,
      `${pad}    со светом, видно на этих нескольких миллиметрах.`,
      `${pad}  </p>`,
      `${pad}  <p style={${styleObject({ margin: '0 0 0.8em' })}}>`,
      `${pad}    В стекле свет идёт медленнее, чем в воздухе. Луч, который входит под углом, поворачивает к перпендикуляру`,
      `${pad}    к поверхности. Закон поворота описал Ибн Сахль в трактате о зажигательных зеркалах и линзах в 984 году; в`,
      `${pad}    Европе его заново нашёл Виллеброрд Снеллиус в 1621-м, а напечатал Декарт в 1637-м. Формула короткая:`,
      `${pad}    n₁·sin θ₁ = n₂·sin θ₂. У оконного стекла показатель преломления около 1,5, у воды — 1,33, у алмаза — 2,42.`,
      `${pad}  </p>`,
      `${pad}</article>`,
    );
  } else {
    out.lines.push(
      `${pad}{/* Фон — ваш интерфейс: стекло гнёт то, что под ним. Здесь — кусок расписания из песочницы. */}`,
      `${pad}<div style={${styleObject({ position: 'absolute', inset: 0, overflow: 'hidden', padding: '112px 14px 0', background: '#f1f2ef', color: '#1b1f1d', fontSize: 13 })}}>`,
      `${pad}  <section style={${styleObject({ padding: '10px 12px', border: '1px solid #d9ddd9', borderRadius: 12, background: '#fff' })}}>`,
      `${pad}    <h2 style={${styleObject({ margin: '0 0 8px', fontSize: 14 })}}>Сегодня, 8 декабря</h2>`,
      `${pad}    {['09:30 Планёрка', '11:00 Созвон с поставщиком', '14:00 Ревью макетов', '16:30 Приёмка заказа 4821', '18:00 Тренировка'].map((line) => (`,
      `${pad}      <p key={line} style={${styleObject({ margin: 0, padding: '7px 0', borderTop: '1px solid #e8eae6' })}}>`,
      `${pad}        {line}`,
      `${pad}      </p>`,
      `${pad}    ))}`,
      `${pad}  </section>`,
      `${pad}</div>`,
    );
  }
}

/** The scene's markup inside the outer box, by set. */
function stageMarkup(out: Printer, input: SceneInput, depth: number) {
  const texture = TEXTURES[input.scene];
  const source = texture ? [texture.tag === 'board' ? `source={${SOURCE} ?? undefined}` : `source={${SOURCE}}`] : [];
  if (input.set === 'glasses') {
    const layout = input.layout;
    if (!layout) return;
    const parts = dropParts({ layout, radius: input.radius, ior: input.ior, plates: input.plates, dark: input.dark });
    open(out, depth, 'GlassGroup', [...source, `smoothness={${SMOOTHNESS}}`, ...optionAttributes(input), `style={${styleObject(DROPS_STYLE)}}`]);
    for (const id of GLASS_IDS) {
      open(out, depth + 1, 'Draggable', [`at={at.${id}}`, `onMove={move('${id}')}`]);
      printPart(out, parts[id], depth + 2);
      out.lines.push(`${'  '.repeat(depth + 1)}</Draggable>`);
    }
    out.lines.push(`${'  '.repeat(depth)}</GlassGroup>`);
    return;
  }
  const options = optionAttributes(input);
  if (input.set === 'ten') {
    // The texture goes to each button, not to the provider: the plates inside must not take it.
    open(out, depth, 'GlassProvider', options);
    out.lines.push(`${'  '.repeat(depth + 1)}<div style={${styleObject(tenGrid(input.wide))}}>`);
    out.lines.push(`${'  '.repeat(depth + 2)}{LABELS.map((label) => (`);
    printPart(out, tenPart({ expression: 'label' }, input.plates, input.dark), depth + 3, ['key={label}', ...source]);
    out.lines.push(`${'  '.repeat(depth + 2)}))}`);
    out.lines.push(`${'  '.repeat(depth + 1)}</div>`);
    out.lines.push(`${'  '.repeat(depth)}</GlassProvider>`);
    return;
  }
  const { controls } = input;
  const pad = (extra: number) => '  '.repeat(depth + extra);
  open(out, depth, 'GlassProvider', options);
  out.lines.push(`${pad(1)}<div style={${styleObject(controlsColumn(input.wide))}}>`);
  out.lines.push(`${pad(2)}{/* Карточка без текстуры: вкладки, переключатель и ползунок — стекло над самой карточкой. */}`);
  out.lines.push(`${pad(2)}<div style={${styleObject(SHEET)}}>`);
  out.lines.push(
    `${pad(3)}<GlassTabs`,
    `${pad(4)}theme="dark"`,
    `${pad(4)}aria-label="Раздел"`,
    `${pad(4)}tabs={[${SECTIONS.map((label, index) => `{ value: '${index}', label: '${label}' }`).join(', ')}]}`,
    `${pad(4)}defaultValue="${controls.section}"`,
    `${pad(3)}/>`,
  );
  out.lines.push(`${pad(3)}<div style={${styleObject(SHEET_ROW)}}>`);
  out.lines.push(`${pad(4)}<GlassToggle theme="dark"${controls.quiet ? ' defaultChecked' : ''}>Не беспокоить</GlassToggle>`);
  out.lines.push(`${pad(3)}</div>`);
  out.lines.push(`${pad(3)}<div style={${styleObject(SHEET_ROW)}}>`);
  out.lines.push(`${pad(4)}<label htmlFor="volume">Громкость</label>`);
  out.lines.push(`${pad(4)}<span style={${styleObject(SHEET_VALUE)}} aria-hidden="true">{volume} %</span>`);
  out.lines.push(`${pad(3)}</div>`);
  out.lines.push(
    `${pad(3)}<GlassSlider theme="dark" id="volume" min={0} max={100} value={volume} onValueChange={setVolume} aria-valuetext={\`\${volume} %\`} />`,
  );
  out.lines.push(`${pad(2)}</div>`);
  out.lines.push(`${pad(2)}<div style={${styleObject(BUTTON_ROW)}}>`);
  for (const button of controlButtons(input.plates, input.dark)) printPart(out, button, depth + 3, source);
  out.lines.push(`${pad(2)}</div>`);
  const dock = Object.entries(dockLook(input.plates, input.dark)).map(([key, value]) => attribute(key, value as Literal));
  out.lines.push(
    `${pad(2)}<GlassNav`,
    ...[...source, ...dock].map((item) => `${pad(3)}${item}`),
    `${pad(3)}aria-label="Пример навигации"`,
    `${pad(3)}items={[${PAGES.map((label, index) => `{ value: '${index}', label: '${label}' }`).join(', ')}]}`,
    `${pad(3)}defaultValue="${controls.page}"`,
    `${pad(2)}/>`,
  );
  out.lines.push(`${pad(1)}</div>`);
  out.lines.push(`${pad(0)}</GlassProvider>`);
}

/** The components the markup of `input` uses, for the import. */
function components(input: SceneInput): string[] {
  const names = new Set<string>();
  if (input.set === 'glasses') names.add('GlassGroup').add('GlassPanel').add('GlassButton');
  if (input.set === 'ten') names.add('GlassProvider').add('GlassButton');
  if (input.set === 'controls') {
    for (const name of ['GlassProvider', 'GlassTabs', 'GlassToggle', 'GlassSlider', 'GlassButton', 'GlassNav']) names.add(name);
  }
  if (input.plates) names.add('Glass');
  return [...[...names].sort(), ...(input.panel.preset ? [input.panel.preset] : [])];
}

const DRAGGABLE_TSX = `/** Двигает стекло пальцем или мышью; нажатие без сдвига остаётся щелчком. */
function Draggable({ at, onMove, children }: { at: Point; onMove: (next: Point) => void; children: ReactNode }) {
  const drag = useRef<{ pointer: number; dx: number; dy: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const end = (event: PointerEvent) => {
    if (drag.current?.pointer !== event.pointerId) return;
    dragged.current = drag.current.moved;
    drag.current = null;
  };
  return (
    <div
      style={{ position: 'absolute', left: 0, top: 0, display: 'flex', transform: \`translate(\${at.x}px, \${at.y}px)\`, cursor: 'grab', touchAction: 'none', userSelect: 'none', pointerEvents: 'auto' }}
      onPointerDown={(event) => {
        if (event.button === 0) drag.current = { pointer: event.pointerId, dx: event.clientX - at.x, dy: event.clientY - at.y, moved: false };
      }}
      onPointerMove={(event) => {
        const state = drag.current;
        if (!state || state.pointer !== event.pointerId) return;
        const next = { x: event.clientX - state.dx, y: event.clientY - state.dy };
        if (!state.moved) {
          if (Math.hypot(next.x - at.x, next.y - at.y) < 4) return;
          state.moved = true;
          event.currentTarget.setPointerCapture(event.pointerId);
        }
        onMove(next);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onClickCapture={(event) => {
        // Кнопка, которую тащили, не нажимается.
        if (!dragged.current) return;
        dragged.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {children}
    </div>
  );
}`;

/** The same component without the types. */
const DRAGGABLE_JSX = DRAGGABLE_TSX.replace(
  ': { at: Point; onMove: (next: Point) => void; children: ReactNode }',
  '',
)
  .replace('useRef<{ pointer: number; dx: number; dy: number; moved: boolean } | null>(null)', 'useRef(null)')
  .replace('(event: PointerEvent)', '(event)');

/** The scene as a component to paste: imports, constants, the markup, the helpers it needs. */
export function sceneCode(input: SceneInput, lang: CodeLanguage): string {
  const ts = lang === 'tsx';
  const out: Printer = { lang, lines: [] };
  const texture = TEXTURES[input.scene];
  const glasses = input.set === 'glasses' && input.layout !== null;
  const hooks = [...(texture?.tag === 'img' || glasses ? ['useRef'] : []), ...(texture?.tag === 'board' || glasses || input.set === 'controls' ? ['useState'] : [])];
  const types = glasses ? ['PointerEvent', 'ReactNode'] : [];

  out.lines.push("'use client';", '');
  out.lines.push(`// ${input.sceneLabel} · ${input.setLabel} — Ultra Real Liquid Glass, код сцены из песочницы.`);
  if (hooks.length) out.lines.push(`import { ${hooks.join(', ')} } from 'react';`);
  if (ts && types.length) out.lines.push(`import type { ${types.join(', ')} } from 'react';`);
  out.lines.push(`import { ${components(input).join(', ')} } from '${PACKAGE}';`, '');

  if (texture?.tag === 'board') out.lines.push(`import { DepartureBoard } from '${PACKAGE}/demo-board';`, '');
  if (texture?.tag === 'img') {
    out.lines.push(`// ${backdropInstructions(input.scene)}`, `const BACKDROP = '/${texture.file}';`, '');
  }
  if (input.scene === 'gradient') {
    out.lines.push(`const GRADIENT = [`, ...GRADIENT.split(/, (?=[a-z-]+gradient\()/).map((layer) => `  '${layer}',`), `].join(', ');`, '');
  }
  out.lines.push(`const FONT = ${quote(FONT)};`, '');
  if (input.plates) {
    const values = plateOptions(input.dark);
    out.lines.push(
      '// Матовая подложка под подписью: стекло без кромки, блика, тени и пружины; прозрачное стекло вокруг гнёт фон.',
      `const PLATE = ${styleObject(values as Record<string, Literal>)};`,
      '',
    );
  }
  if (input.set === 'ten') out.lines.push(`const LABELS = [${TEN.map((label) => `'${label}'`).join(', ')}];`, '');
  if (glasses && ts) out.lines.push('type Point = { x: number; y: number };', '');

  out.lines.push('export function GlassScene() {');
  if (texture?.tag === 'board') {
    out.lines.push(`  const [${SOURCE}, setBackdrop] = useState${ts ? '<HTMLVideoElement | HTMLCanvasElement | null>' : ''}(null);`);
  } else if (texture?.tag === 'img') {
    out.lines.push(`  const ${SOURCE} = useRef${ts ? '<HTMLImageElement>' : ''}(null);`);
  }
  if (glasses && input.layout) {
    const { layout } = input;
    const start = GLASS_IDS.map((id) => `${id}: { x: ${Math.round(layout[id].x)}, y: ${Math.round(layout[id].y)} }`).join(', ');
    out.lines.push(`  const [at, setAt] = useState({ ${start} });`);
    out.lines.push(
      `  const move = (id${ts ? ': keyof typeof at' : ''}) => (next${ts ? ': Point' : ''}) => setAt((last) => ({ ...last, [id]: next }));`,
    );
  }
  if (input.set === 'controls') out.lines.push(`  const [volume, setVolume] = useState(${input.controls.volume});`);
  out.lines.push('  return (');
  out.lines.push(`    <div style={${styleObject({ position: 'relative', height: '100dvh', overflow: 'hidden', fontFamily: 'FONT' }, { fontFamily: 'FONT' })}}>`);
  backdrop(out, input, 3);
  stageMarkup(out, input, 3);
  out.lines.push('    </div>', '  );', '}');
  if (glasses) out.lines.push('', ts ? DRAGGABLE_TSX : DRAGGABLE_JSX);
  return `${out.lines.join('\n')}\n`;
}

/** What each option does, for the assistant; the same words as the README's table of props. */
const MEANING: Record<string, string> = {
  radius: 'радиус углов, CSS px (не больше половины короткой стороны)',
  shape: "'round' — круглые углы, 'squircle' — суперэллипс там, где браузер знает corner-shape",
  profile: "сечение кромки: 'convex' (выпуклая, h = (1 − (1 − x)⁴)^¼), 'squircle', 'concave', 'lip'",
  bezel: 'ширина изогнутой кромки, CSS px; по умолчанию 0,4 короткой стороны, 10…56',
  thickness: 'глубина стекла — насколько кромка гнёт фон, CSS px; по умолчанию 0,65 · bezel',
  ior: 'показатель преломления (закон Снеллиуса)',
  dispersion: "разведение каналов R, G, B у кромки — цветная кайма; в SVG-режиме её рисует только quality 'high', в WebGL — всегда",
  frost: 'размытие фона под стеклом, CSS px',
  saturation: 'насыщенность фона под стеклом (1 — как есть)',
  tint: 'тонировка тела стекла, 0…1',
  tintColor: 'цвет тонировки (по умолчанию белый)',
  minTint: 'сила ореола за текстом на стекле; 0 — без ореола',
  elevation: 'высота над страницей — внешняя тень; 0 — без тени',
  specular: 'сила блика на кромке, 0…1',
  lightAngle: 'откуда свет, градусы по часовой от «вверх» (−45 — слева сверху)',
  lightFollowsPointer: 'свет поворачивается к мыши или пальцу и остаётся, где его оставили',
  elasticity: 'сила пружины нажатия и растяжения; 0 — жёсткое стекло',
  renderer: "'auto' выбирает по возможностям браузера; 'svg', 'webgl', 'fallback' — вручную (невозможный режим не навязывается)",
  quality: "'auto' и 'low' — лёгкий SVG-фильтр (один проход, без каймы); 'high' — полный (карты в плотности экрана, дисперсия); в WebGL 'auto' — полное качество",
  theme: "'light' — тёмный текст, 'dark' — светлый, 'auto' — по системе; над source цвет текста выбирает замер фона",
};

function describeValue(value: Literal | undefined): string {
  if (value === undefined) return 'авто (по размеру элемента)';
  return typeof value === 'string' ? `'${value}'` : String(value).replace('.', ',');
}

/** A brief for an assistant: install, the code, what every prop means, the mechanics and the limits. */
export function aiPrompt(input: SceneInput, lang: CodeLanguage = 'tsx'): string {
  const texture = TEXTURES[input.scene];
  const code = sceneCode(input, lang);
  const set = panelAttributes(input.panel, input.sceneTheme);
  const written = new Set(set.map(([key]) => key));
  const options = TUNABLE_KEYS.map((key) => {
    const value = key === 'radius' ? input.radius : effectiveValue(input.panel, key, input.sceneTheme);
    return `- \`${key}\`: ${describeValue(value as Literal | undefined)} — ${MEANING[key]}${written.has(key) ? ' (задано в коде)' : ''}`;
  });
  const mechanics = [
    '- Пружина нажатия: стекло сжимается с отскоком и затухает (`elasticity`, по умолчанию 1). Свой интегратор, без зависимостей.',
    '- Растяжение: при перетаскивании стекло тянется по вектору скорости с ограничением, после отпускания колеблется и затихает.',
    '- Свет за указателем: блик кромки поворачивается к мыши или к пальцу (`lightFollowsPointer`, по умолчанию true); сам свет не движется.',
    '- `prefers-reduced-motion`: пружины и слежение света выключаются сами; `prefers-reduced-transparency`: стекло — плотная матовая поверхность; `prefers-contrast: more`: тонировка и граница сильнее.',
  ];
  if (input.set === 'glasses') {
    mechanics.push(
      texture
        ? `- Слияние капель: \`GlassGroup\` с \`source\` рисует свои \`GlassPanel\` и \`GlassButton\` одним WebGL-холстом; капли ближе \`smoothness\` (${SMOOTHNESS} CSS px) сливаются в один контур с общей тенью и бликом. Подтащите «+» к «Продолжить» — увидите перемычку.`
        : '- Слияние капель: здесь фон — DOM, без `source` капли `GlassGroup` не сливаются, каждая остаётся отдельным стеклом. Дайте группе `source` (img, video, canvas) — и капли будут сливаться.',
      '- Перетаскивание: компонент `Draggable` в конце кода (двигает обёртку через `transform`; `transform` самого стекла принадлежит пружине — не трогайте его).',
    );
  }
  if (input.plates) {
    mechanics.push(
      '- Подписи — на матовой подложке (`PLATE`, вложенный `<Glass>` без кромки и блика): над текстом прозрачное стекло с подписью не читается; прозрачная рамка вокруг подложки гнёт фон.',
    );
  }
  const where = texture
    ? `У сцены есть \`source\` (${texture.tag === 'img' ? '<img>' : '<video> или <canvas>'}): стекло рисует WebGL2 во всех браузерах — Chrome, Edge, Firefox, Safari, телефоны. Без WebGL2 — то же стекло в SVG (Chromium) или фолбэк.`
    : 'У сцены нет `source`: стекло гнёт живой DOM через SVG-фильтр (`backdrop-filter: url(#…)`) — это работает только в Chromium (Chrome, Edge, Яндекс Браузер, Chrome на Android). В Firefox и Safari — честный фолбэк: размытие + насыщенность, тот же блик, тень и пружина, без преломления.';
  return [
    `Сделай в моём проекте стекло Ultra Real Liquid Glass с параметрами из песочницы для сцены «${input.sceneLabel}» и набора «${input.setLabel}». Ниже — всё, что для этого нужно; код готов, его надо вставить, а не переписывать.`,
    '',
    '## 1. Установка',
    '',
    'Скачай архив .tgz из https://github.com/sukharevsalespro/ultra-real-liquid-glass/releases/tag/v0.0.0-preview.1 или собери его из исходников в корне репозитория.',
    '',
    'pnpm install --frozen-lockfile',
    `pnpm --filter ${PACKAGE} pack --pack-destination /tmp`,
    '',
    'В своём React-проекте выполни npm install /путь/к/архиву.tgz, подставив путь к собранному файлу. Нужны react и react-dom 18 или 19. Пакет содержит ESM и типы для TypeScript.',
    '',
    '## 2. Код',
    '',
    `Файл \`GlassScene.${lang}\`, вставь целиком и покажи \`<GlassScene />\` там, где нужна сцена.${lang === 'tsx' ? ' Проект на JavaScript — файл .jsx и тот же код без типов: без `import type`, `type Point` и аннотаций после двоеточия и в угловых скобках.' : ''}`,
    backdropInstructions(input.scene),
    '',
    `\`\`\`${lang}`,
    code.trimEnd(),
    '```',
    '',
    '## 3. Параметры стекла',
    '',
    `Значения, с которыми стекло сейчас на экране; в коде записаны только отличные от умолчаний${input.panel.preset ? ` и пресет \`${input.panel.preset}\`` : ''}, остальное библиотека подставит сама.`,
    '',
    ...options,
    ...(input.set === 'glasses' ? [`- \`smoothness\` (у \`GlassGroup\`): ${SMOOTHNESS} — на каком расстоянии, CSS px, капли сливаются`] : []),
    '',
    '## 4. Механики (все уже работают, ничего дописывать не нужно)',
    '',
    ...mechanics,
    '',
    '## 5. Режим рендера',
    '',
    where,
    'Активный режим виден в атрибуте `data-glass-renderer` у стекла (`webgl`, `svg`, `fallback`); у группы капель, которая рисует сама, — `data-glass-group="webgl"`.',
    '',
    '## 6. Ограничения и подводные камни',
    '',
    '- Предок стекла с `opacity < 1`, `filter`, `backdrop-filter`, `mask`, `clip-path`, `mix-blend-mode` (или `will-change` одного из них) отрезает фон: преломления не будет. Не оборачивай сцену в такие элементы.',
    '- `transform` стекла принадлежит пружине: двигай обёртку (как `Draggable`), а не само стекло.',
    '- Фон-текстура (`source`) — картинка своего домена или с CORS (`crossOrigin="anonymous"`), иначе браузер не даст её прочитать.',
    '- Каждое стекло с `source` держит свой WebGL-контекст (браузер даёт около 16); `GlassGroup` рисует все свои капли одним.',
    "- Без фона под стеклом преломлять нечего: на белом прозрачное стекло почти не видно, нужен снимок, текст или узор под ним.",
    '- Не заменяй стекло своим CSS (`backdrop-filter: blur`, полупрозрачная заливка, рамка) и не добавляй свои тени и обводки: это наивный glassmorphism, всё стекло рисует библиотека.',
    '- Не меняй числа и не убирай пропсы без просьбы: вид держится на них.',
    '',
    '## 7. Как проверить, что получилось то же',
    '',
    ...(input.set === 'glasses' && input.layout
      ? [
          `- Карточка ${Math.round(input.layout.card.width)} × ${Math.round(input.layout.card.height)} CSS px, «Продолжить» ${input.layout.pill.width} × ${input.layout.pill.height}, «+» ${input.layout.round.width} × ${input.layout.round.height}.`,
        ]
      : []),
    `- В Chromium: \`data-glass-renderer="${texture ? 'webgl' : 'svg'}"\` у стекла${texture && input.set === 'glasses' ? ', `data-glass-group="webgl"` у группы' : ''}; в консоли нет ошибок.`,
    '- Кромка гнёт то, что под ней, середина остаётся резкой; блик поворачивается за указателем; нажатие сжимает стекло с отскоком.',
    '',
    `Полное описание API: ${FULL_DOCS}.`,
    '',
  ].join('\n');
}
