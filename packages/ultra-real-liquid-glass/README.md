# Ultra Real Liquid Glass

Стеклянные компоненты для React 18 и 19. Поместите карточку над изображением, текстом или градиентом, чтобы увидеть преломление фона.

## Установка из локальной сборки

В корне исходного репозитория выполните `pnpm install --frozen-lockfile`, затем `pnpm --filter ultra-real-liquid-glass pack --pack-destination /tmp`. Команда собирает JavaScript и типы и выводит имя архива. В своём React-проекте выполните `npm install /путь/к/архиву.tgz`, указав полученный файл. Пакету нужны установленные `react` и `react-dom` версии 18 или 19.

## Панель в своём проекте

Вставьте пример в компонент. Для Next.js App Router сохраните директиву первой строкой.

```tsx
'use client';

import { Glass } from 'ultra-real-liquid-glass';
import { GlassTuner } from 'ultra-real-liquid-glass/tuner';

export default function Example() {
  return (
    <main style={{ padding: 32, background: 'linear-gradient(120deg, #ffaa72, #7468ad, #aaeecf)' }}>
      <GlassTuner>
        <Glass style={{ padding: 24, width: 240 }}>Карточка на вашем фоне</Glass>
      </GlassTuner>
    </main>
  );
}
```

Разверните «Настроить стекло», подвигайте ползунки и нажмите «Скопировать JSX». Замените `GlassTuner` скопированным `GlassProvider`, импортировав его из `ultra-real-liquid-glass`, и оставьте свои дочерние элементы внутри. Код сохраняет параметры, которые вы поменяли. Явные параметры самого `Glass` имеют приоритет. Панель подключается отдельным импортом, её можно убрать из готового сайта.

## Рендеринг

Обычное стекло использует доступные эффекты браузера. Для WebGL передайте `source` — элемент изображения, видео или canvas, соответствующий фону. Для внешнего источника требуется CORS. В `source` нельзя передать произвольное DOM-поддерево.

Лицензия MIT. Not affiliated with Apple.
