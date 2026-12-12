import type { Browser, Page, PlaywrightWorkerArgs } from '@playwright/test';
import { PLAYGROUND_URL } from '../targets';
import { expect } from './fixtures';

/** `?scene=…&set=…&mode=…` of the playground (apps/playground/src/App.tsx). */
export function playground(params: Record<string, string> = {}): string {
  return `${PLAYGROUND_URL}/?${new URLSearchParams(params)}`;
}

/**
 * Opens a state of the playground and waits until its glass is drawn and the frame counter
 * runs: glass of its own shows its highlight once its maps have arrived, a WebGL lens its
 * canvas, and the drops of a live group are drawn by the group's canvas. The first page of a
 * worker can take a while when every browser of the run starts at once on the software
 * renderer, hence the longer wait.
 */
export async function open(page: Page, params: Record<string, string> = {}): Promise<void> {
  await page.goto(playground(params));
  if (params.mode !== 'naive') {
    const drawn = page.getByTestId('stage').locator('[data-glass-light], [data-glass-canvas], [data-glass-group="webgl"]');
    await expect(drawn.first()).toBeAttached({ timeout: 15_000 });
  }
  await expect(page.getByTestId('status')).toHaveAttribute('data-fps', /\d/, { timeout: 15_000 });
}

/** Scenes whose backdrop the glass gets as a texture (`source`): the two photographs and the video. */
const TEXTURE_SCENES = new Set(['photo', 'evening', 'video']);

/**
 * The renderer the status should name: WebGL over a texture where the engine has WebGL2 (Chromium
 * and WebKit in the CI image; headless Firefox finds no GL driver there), else SVG in Chromium and
 * the fallback elsewhere.
 */
export async function expectedRenderer(page: Page, browserName: string, scene: string): Promise<string> {
  if (TEXTURE_SCENES.has(scene)) {
    const webgl2 = await page.evaluate(() => document.createElement('canvas').getContext('webgl2') !== null);
    if (webgl2) return 'webgl';
  }
  return browserName === 'chromium' ? 'svg' : 'fallback';
}

/**
 * Chromium at a real device scale factor. Playwright's emulation of one hands backdrop-filter a
 * wrong backdrop near the edge of the box (DECISIONS.md, core), so shots meant to show the
 * phone are taken in a browser that really runs at that scale, without an emulated viewport.
 */
export async function chromiumAt(
  playwright: PlaywrightWorkerArgs['playwright'],
  width: number,
  height: number,
  dpr: number,
): Promise<{ browser: Browser; page: Page }> {
  const browser = await playwright.chromium.launch({
    args: [`--force-device-scale-factor=${dpr}`, `--window-size=${width},${height}`],
  });
  const page = await browser.newPage({ viewport: null, deviceScaleFactor: undefined, isMobile: undefined, hasTouch: undefined });
  return { browser, page };
}
