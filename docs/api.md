# Ultra Real Liquid Glass · API

## Примеры / Examples

**1. Стекло без единого пропса / Glass with no props**

```tsx
import { Glass } from 'ultra-real-liquid-glass';

export function Card() {
  return (
    <Glass style={{ width: 320, height: 200, padding: 24 }}>
      <h2>Коэффициент преломления</h2>
      <p>1,50</p>
    </Glass>
  );
}
```

**2. Провайдер, пресет и готовые контролы / Provider, preset and ready-made controls**

```tsx
import { GlassButton, GlassPanel, GlassProvider, GlassToggle, frosted } from 'ultra-real-liquid-glass';

export function Settings() {
  return (
    <GlassProvider lightAngle={-30} quality="auto">
      <GlassPanel {...frosted} as="section" aria-label="Настройки">
        <GlassToggle defaultChecked>Свет за указателем</GlassToggle>
        <GlassButton type="submit">Сохранить</GlassButton>
      </GlassPanel>
    </GlassProvider>
  );
}
```

Пропсы элемента переопределяют пресет, пресет — провайдер. Пресеты — обычные объекты, их можно читать в серверном компоненте.
An element's own props override the preset, and the preset overrides the provider. Presets are plain objects and can be read in a Server Component.

**3. Фон-текстура: WebGL при поддержке WebGL2 и слияние капель / A texture backdrop: WebGL on supported browsers and merging drops**

```tsx
import { useRef } from 'react';
import { GlassButton, GlassGroup } from 'ultra-real-liquid-glass';

export function Hero() {
  const photo = useRef<HTMLImageElement>(null);
  return (
    <div style={{ position: 'relative' }}>
      <img ref={photo} src="/hero.jpg" alt="" style={{ width: '100%', display: 'block' }} />
      <GlassGroup source={photo} smoothness={24} style={{ position: 'absolute', inset: 0 }}>
        <GlassButton style={{ position: 'absolute', left: 40, top: 40 }}>Купить</GlassButton>
        <GlassButton style={{ position: 'absolute', left: 170, top: 40 }}>Подробнее</GlassButton>
      </GlassGroup>
    </div>
  );
}
```

С `source` (картинка, видео или canvas, свой origin или CORS) стекло рисует WebGL2 и меряет фон под собой: среднюю яркость, самую тёмную и самую светлую десятую долю. По ним одно правило выбирает цвет текста (`#fff` или `#111`, он же в `--glass-text`) и ореол противоположного цвета ровно той силы, какая нужна для 4,5:1; где текст держит контраст сам, ореола нет. Любой цвет страницы (класс, `style`) перекрывает выбранный — тогда ореол считается под него. Капли внутри `<GlassGroup>` ближе `smoothness` CSS px сливаются в один контур; каждая капля меряет фон под собой и выбирает цвет текста так же. Без `source` или без WebGL2 капли не сливаются: каждая остаётся отдельным стеклом.
With a `source` (an image, video or canvas, same origin or CORS) the glass is drawn with WebGL2 and measures the backdrop under it: the mean, the darkest and the brightest tenth. One rule picks the text colour from them (`#fff` or `#111`, also in `--glass-text`) and a halo of the opposite colour just as strong as 4.5:1 needs; where the text holds by itself there is no halo. Any colour the page sets (a class, `style`) wins, and the halo is then sized for it. Drops inside `<GlassGroup>` closer than `smoothness` CSS px flow into one outline; each drop measures the backdrop under it and picks its text colour the same way. Without a `source` or WebGL2 drops do not merge: each stays a glass of its own.

Свой компонент: `useGlass()` возвращает пропсы хоста и слои стекла; `useGlassSpring()` даёт ту же пружину любому элементу.
For your own component, `useGlass()` returns the host props and the glass layers, and `useGlassSpring()` gives the same spring to any element.

## Пропсы / Props

Все пропсы есть у `<Glass>`, у каждого компонента и у `<GlassProvider>`. Числа в CSS px, если не сказано иначе.
Every prop is accepted by `<Glass>`, by each component and by `<GlassProvider>`. Lengths are CSS px unless stated otherwise.

| Пропс / Prop | По умолчанию / Default | Что делает / What it does |
| --- | --- | --- |
| `radius` | `24` | Радиус углов, не больше половины короткой стороны. / Corner radius, at most half the short side. |
| `shape` | `'round'` | `'squircle'` — углы-суперэллипс там, где браузер знает `corner-shape`. / Superellipse corners where the browser has `corner-shape`. |
| `bezel` | 0,4 короткой стороны, 10…56 / 0.4 of the short side, 10…56 | Ширина изогнутой кромки. / Width of the curved rim. |
| `profile` | `'convex'` | Сечение кромки: `convex` (h = (1 − (1 − x)⁴)^¼), `squircle`, `concave`, `lip`. / Cross-section of the rim. |
| `ior` | `1.5` | Показатель преломления. / Index of refraction. |
| `thickness` | 0,65 · `bezel` | Глубина стекла: насколько кромка гнёт фон. / Depth of the glass: how far the rim bends the backdrop. |
| `dispersion` | `0.1` | Разведение каналов: 0,1 — красный на 1 % меньше, синий на 1 % больше. В dev выше 0,3 — предупреждение. В SVG-режиме кайму рисует только `quality: 'high'`, в WebGL — и `'auto'`. / Channel spread; a dev warning above 0.3. In the SVG mode only `quality: 'high'` draws the fringe; in WebGL `'auto'` does too. |
| `frost` | `0` | Размытие фона. / Blur of the backdrop. |
| `tint`, `tintColor` | `0.04`, белый / white | Тонировка тела стекла. / Tint of the glass body. |
| `minTint` | `0.6` | Сила ореола под текстом: мягкое свечение со слабой обводкой внутри (держит WCAG AA на демо-фонах). В WebGL масштабирует ореол, который нужен измеренному фону. `0` убирает везде. Само стекло остаётся прозрачным. / Strength of the halo behind text: a soft glow with a faint stroke inside (keeps WCAG AA on the demo backdrops). In WebGL it scales the halo the measured backdrop needs. `0` removes it everywhere. The glass itself stays clear. |
| `saturation` | `1.2` | Насыщенность фона под стеклом. / Saturation of the backdrop. |
| `specular` | `0.9` | Сила блика, 0…1. / Strength of the highlight. |
| `lightAngle` | `-45` | Откуда свет, градусы по часовой от «вверх». / Where the light comes from, degrees clockwise from up. |
| `lightFollowsPointer` | `true` | Свет поворачивается к указателю: к мыши или к пальцу, и остаётся, где его оставили; сам не движется (в покое страница не перерисовывается); выключено при reduced motion. / The light turns towards the pointer, a mouse or a finger, and stays where it was left; it never moves by itself (a still page is not redrawn); off under reduced motion. |
| `elevation` | `1` | Высота над страницей — внешняя тень; `0` убирает. / Height above the page, i.e. the outer shadow. |
| `elasticity` | `1` | Сила пружины; `0` — жёсткое стекло. / Strength of the spring; `0` keeps the glass rigid. |
| `renderer` | `'auto'` | `'svg'`, `'webgl'`, `'fallback'`; режим, которого браузер не умеет, не навязывается. Активный — в `data-glass-renderer`. / A mode the browser cannot do is not forced. The active one is in `data-glass-renderer`. |
| `quality` | `'auto'` | Плотность карт и состав SVG-фильтра. `'auto'` и `'low'` — лёгкий фильтр на любом устройстве: один проход, карта смещения 1 px на CSS px (блики — 2), без дисперсии и без смягчения складки. `'high'` — полный: карты в плотности экрана (до 3), смягчение, дисперсия; браузер пересчитывает фильтр каждого стекла на каждом кадре, где страница изменилась, и полный фильтр стоил и телефону, и настольному ПК 60 к/с — его включает сама страница. В WebGL `'auto'` — полное качество. / Map density and the chain of the SVG filter. `'auto'` and `'low'` build the light filter on any device: one pass, a displacement map of 1 map px per CSS px (lights at 2), no dispersion, no softened fold. `'high'` builds the full one: maps at the density of the screen (up to 3), softening, dispersion; the browser runs the filter of every glass again on every frame the page changes, and the full one cost both a phone and a desktop their 60 fps, so the page asks for it itself. In WebGL `'auto'` is full quality. |
| `theme` | `'light'` | `'light'` — тёмный текст, `'dark'` — светлый, `'auto'` — по `prefers-color-scheme`. / Text colour on the glass. |
| `source` | — | Фон как картинка, видео или canvas (элемент или ref) — включает WebGL. / The backdrop as a texture; enables WebGL. |
| `preset` | — | `clear`, `frosted`, `thick`, `subtle`. |

Компоненты / Components: `GlassButton` (`button`), `GlassPanel` (полиморфная, в том числе в типах / polymorphic, typed too, `as`), `GlassToggle` (checkbox с `role="switch"`; ручка — прозрачная стеклянная бусина, цвет «вкл» — под стеклом дорожки / the knob is a clear glass bead, the «on» colour lies under the glass of the track), `GlassSlider` (`input type="range"`: `value`, `min`, `max`, `step`), `GlassTabs` (`tabs: { value, label, content?, disabled? }[]`, клавиатура по WAI-ARIA APG / keyboard per WAI-ARIA APG), `GlassNav` (`items: { value, label, href?, icon? }[]`, док или сайдбар / dock or sidebar, `aria-current`), `GlassGroup` (`smoothness`, по умолчанию / default `24`; каплями становятся `GlassButton` и `GlassPanel` — с пружиной, светом за указателем и одной тенью слитого контура / `GlassButton` and `GlassPanel` become drops, with the spring, the light following the pointer and one shadow of the merged outline). Ручка, бегунок, линза выделения и переключатель рисуются SVG или фолбэком, без WebGL, даже под `source`: под ними другая часть контрола, а не фон. / Knobs, thumbs, the selection lens and the switch use SVG or the fallback, never WebGL, even under a `source`: what lies under them is another part of the control, not the backdrop. Все — настоящие элементы с фокусом с клавиатуры, `focus-visible` и `disabled`. Акцент — CSS-переменная `--glass-accent`. / All are real elements with keyboard focus, `focus-visible` and `disabled`. The accent is the `--glass-accent` CSS variable.

## Матрица браузеров и режимов / Browsers and render modes

| Движок / Engine | Фон — любой DOM / Any DOM backdrop | Фон — текстура (`source`) / Texture backdrop | Слияние капель (WebGL) / Merging drops (WebGL) |
| --- | --- | --- | --- |
| Chromium: Chrome, Edge, Яндекс Браузер, Chrome на Android | `svg`: преломление, блик; дисперсия — с `quality: 'high'` / refraction, highlight; dispersion with `quality: 'high'` | `webgl` | над текстурой (`source`) / over a texture (`source`) |
| Firefox | `fallback`: размытие + насыщенность, тот же блик, тень и пружина, без преломления / blur + saturation, the same highlight, shadow and spring, no refraction | `webgl` | над текстурой (`source`) / over a texture (`source`) |
| WebKit: Safari, браузеры на WebKit для iOS / WebKit browsers on iOS | `fallback` | `webgl` | над текстурой (`source`) / over a texture (`source`) |

- `backdrop-filter: url(#…)` применяется только в Blink; в Firefox (Mozilla 1961378) и WebKit (WebKit 245510) — нет, а `CSS.supports` отвечает «да» во всех трёх, поэтому режим выбирается по движку. Подделки преломления в фолбэке нет.
  `backdrop-filter: url(#…)` applies in Blink only (Firefox: Mozilla 1961378, WebKit: 245510), while `CSS.supports` says yes in all three, so the mode is picked by engine. The fallback does not fake refraction.
- Проверено: Playwright 1.65 в Chromium 159, Firefox 159 и WebKit в Linux-контейнере, графика программная (SwiftShader / Mesa llvmpipe). Кромка WebGL сверена с формулой задания по пикселям во всех трёх движках (≤ 0,05 CSS px), мост слитых капель — тоже во всех трёх. WebGL в Firefox проверен только в оконном режиме под Xvfb: headless Firefox в контейнере GL-драйвера не находит и остаётся на фолбэке. Размытие фолбэка Firefox и WebKit в контейнере не рисуют — его вид на кадрах не подтверждён. На настоящих телефонах (iOS, Android), в настоящем Safari и в Firefox для рабочего стола не проверялось.
  Tested with Playwright 1.65 in Chromium 159, Firefox 159 and WebKit in a Linux container with software graphics (SwiftShader / Mesa llvmpipe). The WebGL rim is checked against the formula of the brief per pixel in all three engines (≤ 0.05 CSS px), and so is the bridge of merged drops. WebGL in Firefox was tested headed under Xvfb only: headless Firefox finds no GL driver there and stays on the fallback. Firefox and WebKit in the container do not paint the fallback blur, so its look is not confirmed by screenshots. Not tested on real phones (iOS, Android), real Safari or desktop Firefox.
- SSR (Next.js App Router): сервер отдаёт фолбэк-разметку, эффект включается после монтирования, ошибок гидрации нет — и для `<Glass>`, и для всех компонентов с `GlassProvider` в Server Component (e2e на `next start` и `next dev` во всех трёх движках, гидрация проверена и с React 18).
  SSR (Next.js App Router): the server sends the fallback markup, the effect starts after mount, no hydration errors — for `<Glass>` and for every component under a `GlassProvider` in a Server Component (e2e on `next start` and `next dev` in all three engines, hydration checked with React 18 too).
- `prefers-reduced-motion` — пружины и слежение света выключены; `prefers-reduced-transparency` — плотная матовая поверхность; `prefers-contrast: more` — усиленная тонировка и граница. Контраст текста AA проверяется e2e по пикселям (каждый пиксель в 1 CSS px от глифа, Chromium, DPR 1 и 3): SVG-стекло на фото, сетке и тексте стенда; WebGL-стекло над тёмным, светлым, серым, контрастным фоном и фото. Не держит AA: подпись 13 px сцены компонентов прямо над солнцем фото (3,1:1) — это вопрос раскладки, не силы ореола. axe — без серьёзных и критичных нарушений на четырёх состояниях песочницы.
  Reduced motion turns springs and the light off; reduced transparency gives a dense frosted surface; `prefers-contrast: more` raises the tint and adds a border. AA text contrast is checked per pixel by e2e (every pixel within 1 CSS px of a glyph, Chromium, DPR 1 and 3): SVG glass on the photo, grid and text of the stand; WebGL glass over dark, light, grey, high-contrast and photo backdrops. Not AA: a 13 px caption of the components scene right over the sun of the photo (3.1:1) — a matter of layout, not of the halo's strength. axe finds no serious or critical violations in four states of the playground.

## Ограничения / Limitations

- Предок стекла с `opacity < 1`, `filter`, `backdrop-filter`, `mask`, `clip-path`, `mix-blend-mode` или `will-change` одного из них отрезает фон: преломления не будет (в dev — предупреждение).
  An ancestor with `opacity < 1`, `filter`, `backdrop-filter`, `mask`, `clip-path`, `mix-blend-mode` or `will-change` on one of these cuts the backdrop off: no refraction (a dev warning says so).
- Размер стекла лучше анимировать через `transform`: пока размер не совпадает с картами (дебаунс 120 мс), стекло идёт без преломления.
  Animate the size of glass with `transform`: while the size does not match the maps (120 ms debounce) the glass goes without refraction.
- При pinch-zoom стекло, срезанное верхним или левым краем видимой области, временно без преломления: Chromium отдаёт такому фильтру не тот фон.
  While pinch-zoomed, glass cut by the top or left edge of the visual viewport goes without refraction for the time being: Chromium hands such a filter the wrong part of the backdrop.
- Фильтры живут в своём корне — в `document` или в `ShadowRoot` хоста.
  Filters live in their own root, the `document` or the host's `ShadowRoot`.
- Прозрачное стекло с подписью прямо над плотным текстом (статьёй) не читается при любом ореоле: в SVG-режиме ядро не видит пикселей DOM-фона. Для таких мест — `preset={frosted}` или `source`.
  Clear glass with a caption right over dense text (an article) does not read with any halo: in SVG mode the core cannot see the pixels of a DOM backdrop. Use `preset={frosted}` or a `source` there.
- Каждое стекло с `source` держит свой WebGL-контекст (у браузера их около 16). WebKit считает контекст занятым до сборки мусора, поэтому больше 16 быстрых монтирований стёкол с `source` подряд могут отнять контекст у старого стекла — оно уйдёт на фолбэк. `<GlassGroup>` рисует все свои капли (до 16) одним контекстом — проверено e2e на 16 каплях во всех движках.
  Each glass with a `source` holds a WebGL context of its own (browsers allow about 16). WebKit counts a context until garbage collection, so more than 16 quick mounts of glass with a `source` in a row can take the context of an older glass, which then falls back. `<GlassGroup>` draws all its drops (up to 16) with one context — checked by e2e on 16 drops in every engine.
- Ореол текста наследуется потомками (нативные контролы его не получают); `minTint: 0` убирает его.
  The text halo is inherited by descendants (native controls are exempt); `minTint: 0` removes it.
- WebGL: один контекст на линзу (Chromium держит до 16 на страницу); анимированный canvas без движения стекла не перечитывается — для живого фона нужен `<video>`; в группе до 16 капель; капли живой группы без тонировки тела.
  WebGL: one context per lens (Chromium allows 16 per page); an animated canvas is not re-read unless the glass moves — use a `<video>` for a live backdrop; up to 16 drops in a group; drops of a live group carry no body tint.
