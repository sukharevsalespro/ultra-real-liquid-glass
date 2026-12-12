# Ultra Real Liquid Glass

![Стеклянная кнопка и линза преломляют цветные полосы](docs/glass-webgl-fhd.webp)

Стеклянные кнопки, панели и переключатели для **React 18 и 19**. Кромка преломляет фон, блик следует за курсором, а кнопка пружинит при нажатии.

<p align="center">
<a href="https://github.com/sukharevsalespro/ultra-real-liquid-glass/releases/download/v0.0.0-preview.1/ultra-real-liquid-glass-0.0.0.tgz"><img alt="ПАКЕТ · TGZ" width="120" height="26" src="docs/badges/library.svg"></a> <a href="https://github.com/sukharevsalespro/ultra-real-liquid-glass/releases/download/v0.0.0-preview.1/standalone.html"><img alt="ПЕСОЧНИЦА · HTML" width="160" height="26" src="docs/badges/sandbox.svg"></a><br>
<a href="https://github.com/sukharevsalespro/ultra-real-liquid-glass/blob/main/packages/ultra-real-liquid-glass/README.md"><img alt="REACT · 18 · 19" width="137" height="26" src="docs/badges/react.svg"></a> <a href="https://github.com/sukharevsalespro/ultra-real-liquid-glass/blob/main/LICENSE"><img alt="ЛИЦЕНЗИЯ · MIT" width="143" height="26" src="docs/badges/license.svg"></a><br>
<a href="https://github.com/sukharevsalespro/ultra-real-liquid-glass/blob/main/docs/api.md"><img alt="ДОКУМЕНТАЦИЯ · API" width="186" height="26" src="docs/badges/api.svg"></a>
</p>

<p align="center"><a href="#english">English</a></p>

## Попробовать без установки

1. Скачайте `standalone.html` по ссылке выше и откройте его в браузере. Оба фоновых изображения уже внутри. Интернет для запуска не нужен.
2. Выберите фон и подвигайте стекло. В панели «Параметры» измените матовость, толщину и преломление.
3. Выберите JSX или TSX и нажмите «Копировать код». Чтобы передать сцену ИИ-ассистенту вместе с инструкцией, нажмите «Скопировать для ИИ».
4. Если использовали встроенную фотографию, нажмите «Скачать фон» и положите изображение в папку `public/` вашего проекта.

<details>
<summary>Показать интерфейс песочницы</summary>

![Стеклянные кнопки, тумблер и панель настроек на фоне вечерней набережной](docs/playground.jpg)

</details>

## Добавить на свой сайт

Скачайте архив библиотеки в корень React-проекта и выполните команду в этой папке.

```sh
npm install ./ultra-real-liquid-glass-0.0.0.tgz
```

Вставьте сгенерированный компонент или попробуйте пример с настройками прямо на странице.

```tsx
'use client';

import { GlassButton } from 'ultra-real-liquid-glass';
import { GlassTuner } from 'ultra-real-liquid-glass/tuner';

export default function Example() {
  return (
    <main style={{ padding: 48, background: 'repeating-linear-gradient(45deg, #70e7c7 0 12px, #2182b5 12px 24px)' }}>
      <GlassTuner>
        <GlassButton>Продолжить</GlassButton>
      </GlassTuner>
    </main>
  );
}
```

Раскройте «Настроить стекло». Кнопка «Скопировать JSX» в этой панели сохраняет изменённые параметры для `GlassProvider`. Сами компоненты остаются в вашем приложении. [Как применить настройки](packages/ultra-real-liquid-glass/README.md).

В Chromium стекло может преломлять текст и другие элементы страницы. Для преломления в Safari и Firefox передайте картинку, видео или canvas через `source` и используйте браузер с WebGL2. Без подходящего рендерера доступно размытие с бликами.

## Запуск из исходников

Понадобятся Node.js 22.19+, 24.11+ или 26+ и pnpm 12.26.0. Точные диапазоны заданы в [package.json](package.json).

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Откройте адрес из терминала. Песочница работает с исходниками библиотеки, отдельная сборка для разработки не нужна.

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm size
pnpm --filter @urlg/playground run standalone
pnpm --filter ultra-real-liquid-glass pack --pack-destination .
```

Автономная версия появится в `apps/playground/dist/standalone.html`. Команда `pack` выведет путь к архиву для установки. Для браузерных тестов после сборки выполните `pnpm --dir e2e exec playwright install`, затем `pnpm e2e`.

## English

Ultra Real Liquid Glass brings interactive glass buttons, panels and switches to React 18 and 19. Move a lens over your own background, adjust the optics, then export the scene as JSX or TSX.

Download `standalone.html` from the [GitHub release](https://github.com/sukharevsalespro/ultra-real-liquid-glass/releases/tag/v0.0.0-preview.1) and open it locally. The playground interface is in Russian. Select **Параметры** to adjust the glass and **Копировать код** to copy the component. For photo scenes, use **Скачать фон** and put the file in your app’s `public/` folder.

Install the downloaded package with `npm install ./ultra-real-liquid-glass-0.0.0.tgz`. Use `GlassTuner` to adjust the effect directly in your app. Chromium can refract live DOM content. For cross-browser refraction, supply an image, video or canvas as `source` on devices with WebGL2.

[API and examples](docs/api.md) · [Source package](packages/ultra-real-liquid-glass) · [Playground](apps/playground) · [MIT license](LICENSE)
