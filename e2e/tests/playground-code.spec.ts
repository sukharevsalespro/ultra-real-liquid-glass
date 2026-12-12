import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { open } from './playground-helpers';

// «Копировать код» gives the scene on screen as a component to paste: the import from the
// package, the same components with the same sizes, styles and options, the texture as `source`
// where the glass lies over a photograph or a video, and the drag. «Скопировать для ИИ» gives the
// same code with what an assistant needs to reproduce it. Review 2: the copied JSX was a bare
// <Glass> that rendered as a strip of 120 × 21 in someone else's project.

const PACKAGE = JSON.parse(readFileSync(new URL('../../packages/ultra-real-liquid-glass/package.json', import.meta.url), 'utf8')).name as string;
const PLAYGROUND = new URL('../../apps/playground/', import.meta.url);

const panelOf = (page: Page) => page.getByRole('complementary', { name: 'Параметры стекла' });

/** The attributes of the first `<name …>` of the code, its line breaks and indentation folded into single spaces. */
function attributesOf(code: string, name: string): string {
  return code.replace(/\s*\n\s*/g, ' ').match(new RegExp(`<${name} ([^>]*?) ?>`))?.[1] ?? '';
}

/** The code the panel shows, in the language asked for. */
async function codeOf(page: Page, lang: 'TSX' | 'JSX' = 'TSX'): Promise<string> {
  const panel = panelOf(page);
  await panel.getByRole('radio', { name: lang, exact: true }).check();
  const toggle = panel.getByRole('button', { name: 'Показать код' });
  if (await toggle.isVisible()) await toggle.click();
  return (await page.getByTestId('code').textContent()) ?? '';
}

test('the code of a photo scene is its group of drops: the texture, the sizes and places, the drag', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { scene: 'evening' });
  const code = await codeOf(page);
  expect(code.startsWith("'use client';")).toBe(true);
  // The package name comes from the package itself.
  expect(code).toContain(`import { GlassButton, GlassGroup, GlassPanel } from '${PACKAGE}';`);
  expect(code).toContain("const BACKDROP = '/evening.jpg';");
  expect(code).toContain('const backdrop = useRef<HTMLImageElement>(null);');
  expect(code).toContain('<img ref={backdrop} src={BACKDROP} alt=""');
  expect(attributesOf(code, 'GlassGroup')).toBe(`source={backdrop} smoothness={30} theme="dark" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}`);
  expect(code).toContain('function Draggable(');

  // Every glass of the stage is in the code at its size and place.
  const stage = await page.getByTestId('stage').boundingBox();
  const start = code.match(/useState\(\{ card: \{ x: (-?\d+), y: (-?\d+) \}, pill: \{ x: (-?\d+), y: (-?\d+) \}, round: \{ x: (-?\d+), y: (-?\d+) \} \}\)/);
  if (!start) throw new Error(`no start positions in the code:\n${code}`);
  const places = start.slice(1).map(Number);
  const sizes = [...code.matchAll(/boxSizing: 'border-box', width: (\d+), height: (\d+)/g)].map((match) => [Number(match[1]), Number(match[2])]);
  expect(sizes).toHaveLength(3);
  const real = page.locator('[data-variant="real"]');
  const glasses = [real.getByTestId('card'), real.getByRole('button', { name: 'Продолжить' }), real.getByRole('button', { name: 'Добавить' })];
  for (const [index, glass] of glasses.entries()) {
    const box = await glass.boundingBox();
    if (!box || !stage) throw new Error('no glass');
    expect(Math.round(box.width)).toBe(sizes[index][0]);
    expect(Math.round(box.height)).toBe(sizes[index][1]);
    expect(Math.round(box.x - stage.x)).toBe(places[index * 2]);
    expect(Math.round(box.y - stage.y)).toBe(places[index * 2 + 1]);
  }

  // Moving a glass moves it in the code.
  const card = glasses[0];
  const before = await card.boundingBox();
  if (!before) throw new Error('no card');
  await page.mouse.move(before.x + 30, before.y + 30);
  await page.mouse.down();
  await page.mouse.move(before.x + 90, before.y + 80, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => codeOf(page)).toContain(`card: { x: ${places[0] + 60}, y: ${places[1] + 50} }`);
});

test('the exported backgrounds use the original photos and the same portable board', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'downloads are checked in Chromium');
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const [scene, file] of [['evening', 'evening.jpg'], ['photo', 'beach.jpg']]) {
    await open(page, { scene });
    const link = panelOf(page).getByRole('link', { name: /Скачать фон/ });
    await expect(link).toHaveAttribute('download', file);
    const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
    expect(download.suggestedFilename()).toBe(file);
    const path = await download.path();
    if (!path) throw new Error('the JPEG was not downloaded');
    expect(readFileSync(path).equals(readFileSync(new URL(`src/scenes/photos/${file}`, PLAYGROUND)))).toBe(true);
    expect(await codeOf(page)).toContain(`public/${file}`);
  }
  await open(page, { scene: 'video' });
  await expect(panelOf(page).getByRole('link', { name: /Скачать фон/ })).toHaveCount(0);
  const code = await codeOf(page);
  expect(code).toContain(`import { DepartureBoard } from '${PACKAGE}/demo-board';`);
  expect(code).toContain('<DepartureBoard onSource={setBackdrop}');
  expect(code).toContain('source={backdrop ?? undefined}');
  expect(code).not.toContain('.mp4');
});

test('over text the captions lie on frosted plates, the code carries them, and a DOM scene has no texture', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, { scene: 'article', panel: '' });
  const stage = page.getByTestId('stage');
  // A plate in each of the three glasses, and each plate is glass of the library.
  await expect(stage.locator('[data-plate]')).toHaveCount(3);
  for (const plate of await stage.locator('[data-plate]').all()) await expect(plate).toHaveAttribute('data-glass-renderer', /^(svg|fallback)$/);
  const code = await codeOf(page);
  expect(code).not.toContain('source=');
  expect(code).not.toContain('BACKDROP');
  await expect(panelOf(page).getByText(/Текстовый фон в коде — сокращённый образец/)).toBeVisible();
  expect(code).toContain('const PLATE = { frost: 10, tint: 0.62, tintColor: \'#ffffff\', minTint: 0, thickness: 0, specular: 0, elevation: 0, elasticity: 0, lightFollowsPointer: false };');
  expect(code.match(/\{\.\.\.PLATE\}/g)).toHaveLength(3);
  expect(code).toContain(`import { Glass, GlassButton, GlassGroup, GlassPanel } from '${PACKAGE}';`);

  // «на стекле» takes the plates away, on screen and in the code.
  await panelOf(page).getByRole('radio', { name: 'на стекле' }).check();
  await expect(stage.locator('[data-plate]')).toHaveCount(0);
  expect(await codeOf(page)).not.toContain('PLATE');
});

test('the options of the panel go into the code, a preset is imported, and the button copies exactly that', async ({ page, context, browserName }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { scene: 'evening' });
  const panel = panelOf(page);
  await panel.getByRole('radio', { name: 'frosted' }).check();
  await panel.getByRole('radio', { name: 'губа' }).check();
  await panel.getByLabel('Дисперсия').fill('0.2');
  await panel.getByRole('checkbox', { name: /Свет за указателем/ }).uncheck();
  // Moved away and back: equal to the preset again, so not written.
  await panel.getByLabel('Матовость').fill('6');
  await panel.getByLabel('Матовость').fill('14');
  await expect
    .poll(async () => attributesOf(await codeOf(page), 'GlassGroup'))
    .toMatch(/^source=\{backdrop\} smoothness=\{30\} preset=\{frosted\} profile="lip" dispersion=\{0\.2\} lightFollowsPointer=\{false\} theme="dark" style=/);
  expect(await codeOf(page)).toContain(`import { GlassButton, GlassGroup, GlassPanel, frosted } from '${PACKAGE}';`);

  if (browserName === 'chromium') {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await panel.getByRole('button', { name: 'Копировать код' }).click();
    await expect(panel.getByRole('status')).toHaveText('Код скопирован');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await codeOf(page));
  }

  await panel.getByRole('button', { name: 'Сбросить' }).click();
  await expect.poll(async () => attributesOf(await codeOf(page), 'GlassGroup')).toMatch(/^source=\{backdrop\} smoothness=\{30\} theme="dark" style=/);
});

test('«Скопировать для ИИ» gives the install, the whole code, every option, the mechanics and the limits', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'the clipboard is read in Chromium');
  await page.setViewportSize({ width: 1440, height: 900 });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, { scene: 'evening' });
  const panel = panelOf(page);
  await panel.getByRole('button', { name: 'Скопировать для ИИ' }).click();
  await expect(panel.getByRole('status')).toHaveText('Задание для ИИ скопировано');
  const prompt = await page.evaluate(() => navigator.clipboard.readText());
  const code = await codeOf(page);
  expect(prompt).toContain(`pnpm --filter ${PACKAGE} pack --pack-destination /tmp`);
  expect(prompt).toContain('npm install /путь/к/архиву.tgz');
  expect(prompt).toContain('https://github.com/sukharevsalespro/ultra-real-liquid-glass/releases/tag/v0.0.0-preview.1');
  expect(prompt).toContain('/blob/v0.0.0-preview.1/llms-full.txt');
  expect(prompt).not.toContain(`npm install ${PACKAGE}`);
  expect(prompt).toContain('«Скачать фон»');
  expect(prompt).toContain('public/evening.jpg');
  expect(prompt).toContain(`\`\`\`tsx\n${code.trimEnd()}\n\`\`\``);
  for (const option of ['radius', 'bezel', 'thickness', 'ior', 'dispersion', 'frost', 'tint', 'minTint', 'specular', 'lightFollowsPointer', 'elasticity', 'quality', 'smoothness']) {
    expect(prompt, option).toContain(`- \`${option}\``);
  }
  for (const words of ['Пружина нажатия', 'Растяжение', 'Свет за указателем', 'Слияние капель', 'Draggable', 'WebGL2', 'data-glass-renderer', 'llms-full.txt']) {
    expect(prompt, words).toContain(words);
  }
});

test('the copied code compiles: TSX against the types of the library, JSX as JavaScript', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'the code is the same in every engine');
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  // The check lives next to the playground, whose node_modules hold React's types; test-results is ignored by git and lint.
  const folder = new URL('test-results/copied-code/', PLAYGROUND);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  const files: string[] = [];
  for (const [scene, set] of [
    ['evening', 'glasses'],
    ['video', 'glasses'],
    ['article', 'glasses'],
    ['gradient', 'ten'],
    ['interface', 'controls'],
    ['photo', 'controls'],
  ]) {
    await open(page, { scene, set, panel: '' });
    for (const lang of ['TSX', 'JSX'] as const) {
      const name = `${scene}-${set}.${lang.toLowerCase()}`;
      writeFileSync(new URL(name, folder), await codeOf(page, lang));
      files.push(name);
    }
  }
  writeFileSync(
    new URL('tsconfig.json', folder),
    JSON.stringify({ extends: '../../tsconfig.json', compilerOptions: { allowJs: true, checkJs: false }, include: files }),
  );
  const tsc = new URL('node_modules/.bin/tsc', PLAYGROUND);
  try {
    execFileSync(tsc.pathname, ['-p', new URL('tsconfig.json', folder).pathname, '--noEmit'], { encoding: 'utf8', stdio: 'pipe' });
  } catch (error) {
    const { stdout, stderr } = error as { stdout?: string; stderr?: string };
    throw new Error(`the copied code does not compile:\n${stdout ?? ''}${stderr ?? ''}`, { cause: error });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
