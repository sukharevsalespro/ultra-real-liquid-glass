import { contrastAroundGlyphs } from './core-pixels';
import { expect, seriousAxeViolations, test } from './fixtures';
import { expectedRenderer, open, playground } from './playground-helpers';

// The playground in all three engines: over the page Chromium bends it through the SVG filter and
// Firefox and WebKit show the fallback; over a texture (the two photographs, the video, an own
// photo) the glass is WebGL wherever the engine has WebGL2, and the three glasses of the stage
// merge as drops of one group. The chrome is glass too, outside the stage: the counts below are
// of the stage.

const SCENES = ['photo', 'evening', 'video', 'article', 'interface', 'gradient'];
/** Scenes of text, where the captions lie on frosted plates inside the glass (apps/playground/src/scenes/backdrop.tsx). */
const PLATED = new Set(['video', 'article', 'interface']);

test('every scene and every set renders with no console errors and names its renderer', async ({
  page,
  pageErrors,
  browserName,
}) => {
  test.setTimeout(120_000);
  for (const scene of SCENES) {
    for (const set of ['glasses', 'controls', 'ten']) {
      await open(page, { scene, set });
      const expected = await expectedRenderer(page, browserName, scene);
      // The tabs, the switch and the slider of the controls lie on an opaque sheet, so they take
      // no texture: over a texture the set is part page glass, part WebGL. The plates under the
      // captions over text are page glass too.
      const overPage = browserName === 'chromium' ? 'svg' : 'fallback';
      const count = set === 'ten' ? 10 : 3;
      let shown: string | RegExp = expected;
      if (expected === 'webgl' && set === 'controls') shown = new RegExp(`^${overPage} \\d+ · webgl \\d+$`);
      else if (expected === 'webgl' && PLATED.has(scene)) shown = new RegExp(`^webgl ${count} · ${overPage} ${count}$`);
      await expect(page.getByTestId('renderer'), `${scene} · ${set}`).toHaveText(shown);
      const hosts = page.locator('[data-glass-renderer]');
      expect(await hosts.count()).toBeGreaterThanOrEqual(3);
    }
  }
  await expect(page.getByTestId('status')).toHaveAttribute('data-fps', /^\d+(\.\d)?$/);
  expect(pageErrors).toEqual([]);
});

test('the texture scenes hand their element to the glass and keep it playing', async ({ page, pageErrors }) => {
  await open(page, { scene: 'video' });
  const video = page.getByTestId('backdrop-video');
  // A video element where the engine can capture a canvas, else the canvas itself.
  const advancing = await video.evaluate(async (element) => {
    if (!(element instanceof HTMLVideoElement)) return 'canvas';
    await new Promise((resolve) => setTimeout(resolve, 600));
    return element.readyState >= 2 && !element.paused ? 'playing' : `readyState ${element.readyState}, paused ${element.paused}`;
  });
  expect(['playing', 'canvas']).toContain(advancing);

  // A picture of the page itself as the "own photo": a real PNG made by the browser.
  const photo = await page.screenshot({ clip: { x: 0, y: 0, width: 40, height: 30 }, scale: 'css' });
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('radio', { name: 'Своё фото' }).check();
  await (await chooser).setFiles({ name: 'photo.png', mimeType: 'image/png', buffer: photo });
  await expect(page.getByTestId('backdrop-own')).toBeVisible();
  expect(await page.getByTestId('backdrop-own').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(40);
  await expect(page).toHaveURL(/scene=own/);
  await expect(page.getByTestId('stage').locator('[data-glass-renderer]')).toHaveCount(3);
  expect(pageErrors).toEqual([]);
});

test('over a texture the three glasses of the stage are drops of one group that merge', async ({ page, browserName }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, { scene: 'photo' });
  const webgl = (await expectedRenderer(page, browserName, 'photo')) === 'webgl';
  test.skip(!webgl, 'no WebGL2 in this engine here: the glasses stay separate');
  const group = page.getByTestId('stage').locator('[data-glass-group]');
  await expect(group).toHaveAttribute('data-glass-group', 'webgl', { timeout: 30_000 });
  await expect(page.getByText('капли сольются')).toBeVisible();
  // The drops have no lens of their own: the group's canvas draws them.
  await expect(group.locator('[data-glass-lens]')).toHaveCount(0);
  // Dragging the round drop onto the pill hides the hint.
  const round = page.getByRole('button', { name: 'Добавить' });
  const pill = page.getByRole('button', { name: 'Продолжить' });
  const [from, to] = [await round.boundingBox(), await pill.boundingBox()];
  if (!from || !to) throw new Error('no drops');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  for (let step = 1; step <= 10; step++) {
    await page.mouse.move(from.x + from.width / 2 + ((to.x + to.width - 10 - from.x - from.width / 2) * step) / 10, to.y + to.height / 2);
    await page.evaluate(() => new Promise(requestAnimationFrame));
  }
  await page.mouse.up();
  await expect(page.getByText('капли сольются')).toHaveCount(0);
});

test('glass moves with the pointer, and a press without travel still clicks', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { scene: 'article' });
  const card = page.getByTestId('card');
  const before = await card.boundingBox();
  if (!before) throw new Error('no card');
  await page.mouse.move(before.x + 40, before.y + 40);
  await page.mouse.down();
  await page.mouse.move(before.x + 80, before.y + 70, { steps: 6 });
  await page.mouse.move(before.x + 120, before.y + 100, { steps: 6 });
  await page.mouse.up();
  // The spring of the glass stretches it while it is dragged and rings down after the release.
  await expect.poll(async () => Math.round((await card.boundingBox())?.x ?? 0)).toBe(Math.round(before.x + 80));
  await expect.poll(async () => Math.round((await card.boundingBox())?.y ?? 0)).toBe(Math.round(before.y + 60));

  const pill = page.getByRole('button', { name: 'Продолжить' });
  const clicked = pill.evaluate(
    (element) => new Promise<boolean>((resolve) => element.addEventListener('click', () => resolve(true), { once: true })),
  );
  await pill.click();
  expect(await clicked).toBe(true);
});

test('the comparison shows the naive glass left of the border and the library right of it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { scene: 'photo', mode: 'compare' });
  const naive = page.locator('[data-variant="naive"]');
  await expect(naive).toHaveCSS('clip-path', 'inset(0px 50% 0px 0px)');
  await expect(naive.locator('.pg-naive')).toHaveCount(3);
  await expect(page.locator('[data-variant="real"] [data-glass-renderer]')).toHaveCount(3);
  // The naive copy is only a picture; keyboard and screen readers meet one set of controls.
  expect(await naive.evaluate((element: HTMLElement) => element.inert)).toBe(true);

  const border = page.getByRole('slider', { name: 'Граница сравнения' });
  await border.focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(border).toHaveAttribute('aria-valuenow', '40');
  await expect(naive).toHaveCSS('clip-path', 'inset(0px 60% 0px 0px)');

  await page.getByRole('radio', { name: 'Наивное' }).check();
  await expect(page).toHaveURL(/mode=naive/);
  await expect(page.getByTestId('stage').locator('[data-glass-renderer]')).toHaveCount(0);
  await expect(page.locator('.pg-naive')).toHaveCount(3);
});

test('the fallback never hands url() to backdrop-filter outside Chromium', async ({ page, browserName }) => {
  test.skip(browserName === 'chromium', 'Chromium uses the SVG renderer');
  // A DOM backdrop: over a texture WebKit draws WebGL, which needs no backdrop-filter at all.
  await open(page, { scene: 'article' });
  const filters = await page.getByTestId('stage').locator('[data-glass-lens]').evaluateAll((lenses) =>
    lenses.map((lens) => getComputedStyle(lens).backdropFilter || getComputedStyle(lens).getPropertyValue('-webkit-backdrop-filter')),
  );
  // Three glasses and the frosted plates under their captions.
  expect(filters.length).toBe(6);
  for (const filter of filters) {
    expect(filter).toContain('blur(');
    expect(filter).not.toContain('url(');
  }
  await expect(page.getByText('Этот браузер не даёт SVG-фильтр фону')).toBeVisible();
});

test.describe('axe', () => {
  for (const [name, params, width] of [
    ['photo, glasses, wide', { scene: 'photo' }, 1440],
    ['article, controls, compare', { scene: 'article', set: 'controls', mode: 'compare' }, 1440],
    ['interface, ten, naive', { scene: 'interface', set: 'ten', mode: 'naive' }, 1440],
    ['phone, panel open', { scene: 'gradient', panel: '' }, 390],
  ] as const) {
    test(`no serious or critical violations: ${name}`, async ({ page }) => {
      await page.setViewportSize({ width, height: width > 900 ? 900 : 844 });
      await open(page, params);
      expect(await seriousAxeViolations(page)).toEqual([]);
    });
  }
});

test('the address keeps the scene, the set and the mode', async ({ page }) => {
  await page.goto(playground({ scene: 'interface', set: 'controls', mode: 'compare' }));
  await expect(page.getByRole('radio', { name: 'Интерфейс' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Контролы' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Рядом' })).toBeChecked();
  await page.getByRole('radio', { name: 'Градиент' }).check();
  await expect(page).toHaveURL(/scene=gradient&set=controls&mode=compare/);
});

test('the chrome stays inside a narrow phone, the panel button included', async ({ page }) => {
  for (const [width, height] of [
    [360, 780],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await open(page, { scene: 'evening' });
    const boxes = await page.evaluate(() =>
      [...document.querySelectorAll('.pg-top > *, .pg-bottom .pg-chrome, .pg-bottom button')].map((element) => {
        const box = element.getBoundingClientRect();
        return { what: element.textContent?.trim().slice(0, 24), left: box.left, right: box.right, width: box.width };
      }),
    );
    expect(boxes.length).toBeGreaterThanOrEqual(4);
    for (const box of boxes.filter(({ width: size }) => size > 0)) {
      expect(box.left, `${width}: ${box.what}`).toBeGreaterThanOrEqual(0);
      expect(box.right, `${width}: ${box.what}`).toBeLessThanOrEqual(width);
    }
    await expect(page.getByRole('button', { name: 'Параметры' })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

test('the playground leaves the two-tone focus ring of the library alone', async ({ page }) => {
  // A light scene: the playground's own ring used to paint the library's white ring dark there (review 2).
  await open(page, { scene: 'photo' });
  const pill = page.getByRole('button', { name: 'Продолжить' });
  for (let step = 0; step < 6 && !(await pill.evaluate((element) => element === document.activeElement)); step++) {
    await page.keyboard.press('Tab');
  }
  await expect(pill).toBeFocused();
  const ring = await pill.evaluate((element) => {
    const style = getComputedStyle(element);
    return { outline: `${style.outlineStyle} ${style.outlineColor}`, shadow: style.boxShadow };
  });
  expect(ring.outline).toBe('solid rgb(255, 255, 255)');
  expect(ring.shadow).toContain('rgb(16, 19, 26)');
});

test.describe('captions over text', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'the frosted plates are drawn by the SVG filter, which Chromium alone applies to the page');
  for (const [scene, set] of [
    ['article', 'glasses'],
    ['interface', 'glasses'],
    ['video', 'glasses'],
    ['article', 'ten'],
  ] as const) {
    test(`every caption of the glass keeps AA over the ${scene}, set ${set}`, async ({ page }) => {
      test.setTimeout(90_000);
      // Still: the board of the video stops, the light and the springs rest.
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize({ width: 390, height: 844 });
      await open(page, { scene, set });
      await expect(page.getByTestId('stage').locator('[data-plate]')).toHaveCount(set === 'ten' ? 10 : 3);
      const boxes = await contrastAroundGlyphs(page, '[data-testid=stage]');
      const results = boxes.map((box) => `${box.large ? 'large' : 'body'} ${box.lowest.toFixed(2)}`);
      test.info().annotations.push({ type: `lowest contrast around the glyphs, ${scene} · ${set}`, description: results.join('; ') });
      expect(boxes.length).toBeGreaterThanOrEqual(set === 'ten' ? 10 : 3);
      for (const box of boxes) {
        expect(box.glyphs).toBeGreaterThan(20);
        expect(box.lowest).toBeGreaterThanOrEqual(box.large ? 3 : 4.5);
      }
    });
  }
});
