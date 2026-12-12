import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import type { Browser, BrowserType, Page } from '@playwright/test';
import {
  RAMP_START,
  boxOf,
  convexDisplacement,
  defaultBezel,
  defaultThickness,
  luminance,
  nearRampDrop,
  rampPosition,
  shoot,
  stand,
} from './core-pixels';
import type { Box, Rgb, Shot } from './core-pixels';
import { expect, test } from './fixtures';

// The WebGL renderer in the three engines of the CI container, where WebGL is software: Chromium
// and WebKit bring their own, and Firefox finds Mesa's llvmpipe only through an X display. Headless
// Firefox there has no GL driver at all ("Exhausted GL driver options"), so for Firefox these
// tests start Xvfb and a headed Firefox on it, with the blocklist of software GL lifted
// (`webgl.force-enabled`). A user's Firefox on a machine with a graphics driver needs neither.

/** Starts Xvfb on a free display; Xvfb writes the number it took to the descriptor given. */
async function startDisplay(): Promise<{ display: string; stop: () => void }> {
  const server = spawn('Xvfb', ['-displayfd', '3', '-screen', '0', '1280x1024x24', '-nolisten', 'tcp'], {
    stdio: ['ignore', 'ignore', 'ignore', 'pipe'],
  });
  const display = await new Promise<string>((resolve, reject) => {
    let text = '';
    (server.stdio[3] as Readable).on('data', (chunk: Buffer) => {
      text += chunk.toString();
      if (text.includes('\n')) resolve(text.trim());
    });
    server.once('error', reject);
    server.once('exit', () => reject(new Error('Xvfb exited')));
  });
  return { display: `:${display}`, stop: () => server.kill() };
}

interface Session {
  page: Page;
  errors: string[];
  close: () => Promise<void>;
}

let headed: Promise<{ browser: Browser; stop: () => void }> | undefined;

/** One headed Firefox per worker: starting a display server and the browser takes 10–30 s here. */
function headedFirefox(firefox: BrowserType) {
  headed ??= startDisplay().then(async ({ display, stop }) => ({
    browser: await firefox.launch({
      headless: false,
      env: { ...process.env, DISPLAY: display },
      firefoxUserPrefs: { 'webgl.force-enabled': true },
    }),
    stop,
  }));
  return headed;
}

test.afterAll(async () => {
  if (!headed) return;
  const { browser, stop } = await headed;
  headed = undefined;
  await browser.close();
  stop();
});

/** A page in a browser that has WebGL2 here, collecting console errors and uncaught exceptions. */
async function webglPage(browserName: string, browser: Browser, firefox: BrowserType): Promise<Session> {
  const page =
    browserName === 'firefox'
      ? await (await headedFirefox(firefox)).browser.newPage({ viewport: { width: 1280, height: 720 } })
      : await browser.newPage();
  const close = () => page.close();
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`uncaught: ${error.message}`));
  return { page, errors, close };
}

const glass = (page: Page) => page.getByTestId('glass');

let recording: Promise<string> | undefined;

/**
 * Two seconds of a dark bar crossing a grid, recorded by Playwright's own video capture (VP8
 * WebM). A video element playing a canvas's capture stream would do in Chromium and Firefox, but
 * WebKit here never gets past HAVE_NOTHING with one.
 */
function recordedVideo(chromium: BrowserType): Promise<string> {
  recording ??= (async () => {
    const browser = await chromium.launch();
    const size = { width: 360, height: 300 };
    const context = await browser.newContext({ viewport: size, recordVideo: { dir: join(tmpdir(), `webgl-video-${process.pid}`), size } });
    const page = await context.newPage();
    await page.setContent(`<body style="margin:0"><canvas id="c" width="360" height="300"></canvas><script>
      const context = document.getElementById('c').getContext('2d');
      const start = performance.now();
      const draw = (time) => {
        context.fillStyle = '#f3efe6';
        context.fillRect(0, 0, 360, 300);
        context.fillStyle = '#1d2433';
        for (let x = 0; x < 360; x += 20) context.fillRect(x, 0, 1, 300);
        for (let y = 0; y < 300; y += 20) context.fillRect(0, y, 360, 1);
        context.fillRect(((time - start) / 1000) * 120 % 360, 0, 8, 300);
        requestAnimationFrame(draw);
      };
      requestAnimationFrame(draw);
    </script></body>`);
    await page.waitForTimeout(2500);
    const video = page.video();
    await context.close();
    await browser.close();
    if (!video) throw new Error('no video recorded');
    return video.path();
  })();
  return recording;
}

/** Serves the recorded video at /webgl-test.webm of the stand's origin and returns the scene's parameters for it. */
async function serveVideo(page: Page, chromium: BrowserType): Promise<Record<string, string>> {
  const path = await recordedVideo(chromium);
  await page.route('**/webgl-test.webm', (route) => route.fulfill({ path, contentType: 'video/webm' }));
  return { source: 'video', file: '/webgl-test.webm' };
}

/** Counts texture uploads and draws of every WebGL2 context of the page. */
async function countCalls(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const calls = { uploads: 0, draws: 0 };
    Object.assign(window, { calls });
    const prototype = WebGL2RenderingContext.prototype;
    const upload = prototype.texSubImage2D;
    const draw = prototype.drawArrays;
    prototype.texSubImage2D = function (this: WebGL2RenderingContext, ...args: unknown[]) {
      calls.uploads++;
      return (upload as (...rest: unknown[]) => void).apply(this, args);
    } as typeof upload;
    prototype.drawArrays = function (this: WebGL2RenderingContext, ...args: Parameters<typeof draw>) {
      calls.draws++;
      return draw.apply(this, args);
    };
  });
}

const calls = (page: Page) => page.evaluate(() => ({ ...(window as unknown as { calls: { uploads: number; draws: number } }).calls }));

/** Options that leave nothing in the glass but the bent backdrop. */
const BARE = { dispersion: 0, saturation: 1, tint: 0, minTint: 0, specular: 0, unshaded: 1, lightFollowsPointer: 0 };

/**
 * Whether a colour of the ramp names a place: away from the drop of its sawtooth, and with red
 * and green agreeing about the period (webgl-refraction.spec.ts reads the ramp the same way).
 */
function readable(colour: Rgb): boolean {
  if (nearRampDrop(colour)) return false;
  const periods = ((colour[0] * 128) / 255 - (colour[1] * 16) / 255) / 16;
  return Math.abs(periods - Math.round(periods)) < 0.15;
}

/**
 * Reads the ramp through the left side of the glass, along its middle row, on device pixel
 * centres from 20 % to 80 % of the bezel, and in the flat middle: how far the rim is off the
 * brief's formula and the middle off the backdrop itself, in CSS px.
 */
function rimAgainstFormula(shot: Shot, glass: Box, bench: Box) {
  const bezel = defaultBezel(glass);
  const thickness = defaultThickness(bezel);
  const y = glass.y + glass.height / 2;
  const centre = (x: number) => (Math.floor(x * shot.dpr) + 0.5) / shot.dpr;
  const seen = (x: number) => {
    const colour = shot.at(x, y);
    return readable(colour) ? bench.x + RAMP_START + rampPosition(colour) : NaN;
  };
  const errors: number[] = [];
  let shift = 0;
  for (let depth = 0.2 * bezel; depth <= 0.8 * bezel; depth += 1 / shot.dpr) {
    const x = centre(glass.x + depth);
    const at = seen(x);
    if (Number.isNaN(at)) continue;
    errors.push(Math.abs(at - (x + convexDisplacement(x - glass.x, bezel, thickness))));
    shift = Math.max(shift, Math.abs(at - x));
  }
  // Just past the bezel: red, which names the period, stops rising 128 px into the ramp.
  const middle: number[] = [];
  for (let x = glass.x + bezel + 2; x < glass.x + bezel + 18; x += 1 / shot.dpr) {
    const at = seen(centre(x));
    if (!Number.isNaN(at)) middle.push(Math.abs(at - centre(x)));
  }
  return { read: errors.length, worst: Math.max(0, ...errors), shift, middle: Math.max(0, ...middle), middleRead: middle.length };
}

/**
 * What WebGL drew, not the page seen through an empty canvas: the rim bends the ramp as the
 * brief's formula does, roughly (each engine filters the texture its own way; Chromium is held to
 * 0.15 px in webgl-refraction.spec.ts), and the middle shows it where it is.
 */
async function expectBentByFormula(page: Page): Promise<void> {
  const rim = rimAgainstFormula(await shoot(page), await boxOf(glass(page)), await boxOf(page.getByTestId('bench')));
  test.info().annotations.push({
    type: 'rim against the formula, CSS px',
    description: `worst ${rim.worst.toFixed(2)} over ${rim.read} readable px, largest shift ${rim.shift.toFixed(1)}, middle ${rim.middle.toFixed(2)}`,
  });
  expect(rim.read).toBeGreaterThan(10);
  expect(rim.shift).toBeGreaterThan(4);
  expect(rim.worst).toBeLessThanOrEqual(1);
  expect(rim.middleRead).toBeGreaterThan(4);
  expect(rim.middle).toBeLessThanOrEqual(0.25);
}

/** The core has published the luminance the lens measured under the glass: the lens has drawn. */
const luminancePublished = (page: Page) =>
  expect.poll(() => glass(page).evaluate((element) => element.style.getPropertyValue('--glass-backdrop-luminance'))).not.toBe('');

for (const source of ['canvas', 'img', 'video'] as const) {
  test(`<Glass source={${source}}> renders with WebGL, without errors`, async ({ browserName, browser, playwright }) => {
    // Firefox starts a display server and a headed browser first.
    test.setTimeout(120_000);
    const { page, errors, close } = await webglPage(browserName, browser, playwright.firefox);
    try {
      const params = source === 'video' ? await serveVideo(page, playwright.chromium) : { source, backdrop: 'ramp', ...BARE };
      await page.goto(stand('webgl', { backdrop: 'grid', figure: 'card', lightFollowsPointer: 0, ...params }));
      await expect(page.getByTestId('bench')).toHaveAttribute('data-source', source);
      await expect(glass(page)).toHaveAttribute('data-glass-renderer', 'webgl');
      await luminancePublished(page);
      if (source !== 'video') await expectBentByFormula(page);
      expect(errors).toEqual([]);
    } finally {
      await close();
    }
  });
}

test('a source wider than the largest texture of the GPU is drawn smaller, not dropped', async ({ browserName, browser, playwright }) => {
  test.setTimeout(120_000);
  const { page, errors, close } = await webglPage(browserName, browser, playwright.firefox);
  try {
    await page.goto(stand('webgl', { backdrop: 'ramp', source: 'canvas', texels: 'over', figure: 'card', ...BARE }));
    await expect(page.getByTestId('bench')).toHaveAttribute('data-source', 'canvas');
    const columns = await page.getByTestId('painted').evaluate((canvas: HTMLCanvasElement) => canvas.width);
    test.info().annotations.push({ type: 'columns of the source', description: String(columns) });
    await expect(glass(page)).toHaveAttribute('data-glass-renderer', 'webgl');
    await luminancePublished(page);
    await expectBentByFormula(page);
    expect(errors).toEqual([]);
  } finally {
    await close();
  }
});

test('a glass wider than the GPU draws gets a bitmap the GPU holds, not a smaller drawing buffer', async ({
  browserName,
  browser,
  playwright,
}) => {
  test.setTimeout(120_000);
  const { page, errors, close } = await webglPage(browserName, browser, playwright.firefox);
  try {
    await page.goto(stand('webgl', { backdrop: 'grid', source: 'canvas', figure: 'card', wide: 9000, lightFollowsPointer: 0 }));
    await expect(glass(page)).toHaveAttribute('data-glass-renderer', 'webgl');
    await luminancePublished(page);
    const sizes = await glass(page)
      .locator('canvas')
      .evaluate((canvas: HTMLCanvasElement) => {
        const gl = canvas.getContext('webgl2');
        if (!gl) throw new Error('no WebGL2');
        return {
          canvas: [canvas.width, canvas.height],
          buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
          largest: gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number,
        };
      });
    test.info().annotations.push({ type: 'canvas, drawing buffer, largest renderbuffer', description: JSON.stringify(sizes) });
    expect(sizes.buffer).toEqual(sizes.canvas);
    expect(sizes.canvas[0]).toBeLessThanOrEqual(sizes.largest);
    expect(errors).toEqual([]);
  } finally {
    await close();
  }
});

test('a glass mounted and unmounted beside another, again and again, leaves the other its context', async ({
  browserName,
  browser,
  playwright,
}) => {
  // WebKit counts a context against its 16 until the garbage collector takes it, lost or not
  // (probe in the container: a context made first is lost at the 20th canvas made and removed
  // within a second, whether the others were lost with WEBGL_lose_context, emptied or left
  // alone); only reusing contexts would help there.
  test.skip(browserName === 'webkit', 'WebKit frees a context slot only at garbage collection');
  test.setTimeout(240_000);
  const { page, errors, close } = await webglPage(browserName, browser, playwright.firefox);
  // Chromium: "Too many active WebGL contexts. Oldest context will be lost."; Firefox: "Exceeded
  // 16 live WebGL contexts for this principal, losing the least recently used one."
  const evictions: string[] = [];
  const said: string[] = [];
  page.on('console', (message) => {
    if (/webgl|context/i.test(message.text())) said.push(`${message.type()}: ${message.text()}`);
    if (/too many active|oldest context|exceeded \d+ live/i.test(message.text())) evictions.push(message.text());
  });
  try {
    await page.goto(stand('webgl', { backdrop: 'grid', source: 'canvas', figure: 'card', lightFollowsPointer: 0 }));
    await expect(glass(page)).toHaveAttribute('data-glass-renderer', 'webgl');
    await glass(page)
      .locator('canvas')
      .evaluate((canvas: HTMLCanvasElement) => {
        const counter = { losses: 0 };
        Object.assign(window, { counter });
        canvas.addEventListener('webglcontextlost', () => counter.losses++);
      });
    const twin = page.getByTestId('twin');
    for (let cycle = 0; cycle < 24; cycle++) {
      await page.evaluate(() => (location.hash = 'twin=1'));
      await expect(twin, `cycle ${cycle}: ${said.join(' | ')}`).toHaveAttribute('data-glass-renderer', 'webgl');
      await page.evaluate(() => (location.hash = 'twin=0'));
      await expect(twin).toHaveCount(0);
    }
    await page.waitForTimeout(500);
    await expect(glass(page), said.join(' | ')).toHaveAttribute('data-glass-renderer', 'webgl');
    expect(await page.evaluate(() => (window as unknown as { counter: { losses: number } }).counter.losses)).toBe(0);
    expect(evictions).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await close();
  }
});

/** The group scene: two drops of 72 px, their gap centred 104 px from the left, 110 from the top. */
const NECK = { x: 104, y: 110 };

async function openGroup(page: Page, params: Record<string, string | number>) {
  await page.goto(stand('webgl-group', params));
  // Compiling the group shader on the software renderer next to other workers takes seconds.
  await expect(page.getByTestId('bench')).toHaveAttribute('data-group', 'bare' in params ? 'loading' : 'live', { timeout: 30_000 });
}

test('two drops of a group join into one bent bridge in every engine', async ({ browserName, browser, playwright }) => {
  test.setTimeout(180_000);
  const { page, errors, close } = await webglPage(browserName, browser, playwright.firefox);
  try {
    // In the neck the bridge bends the backdrop up and down, towards its middle line: the ramp
    // that changes along y shows it.
    const look = async (gap: number, bare = false) => {
      await openGroup(page, {
        backdrop: 'ramp-y',
        gap,
        smoothness: 24,
        specular: 0,
        dispersion: 0,
        saturation: 1,
        ...(bare ? { bare: 1 } : {}),
      });
      return { shot: await shoot(page), bench: await boxOf(page.getByTestId('bench')) };
    };
    const plain = await look(48, true);
    // The share of device pixels around the neck that differ from the backdrop by more than 8 levels.
    const bent = ({ shot, bench }: { shot: Shot; bench: Box }) => {
      let count = 0;
      let total = 0;
      for (let y = NECK.y - 20; y <= NECK.y + 20; y += 1 / shot.dpr) {
        for (let x = NECK.x - 3; x <= NECK.x + 3; x += 1 / shot.dpr) {
          const a = shot.at(bench.x + x, bench.y + y);
          const b = plain.shot.at(plain.bench.x + x, plain.bench.y + y);
          total++;
          if (Math.max(...a.map((value, channel) => Math.abs(value - b[channel]))) > 8) count++;
        }
      }
      return count / total;
    };
    const apart = bent(await look(48));
    const joined = bent(await look(4));
    test.info().annotations.push({ type: 'share of the neck bent', description: `gap 48: ${apart.toFixed(3)}, gap 4: ${joined.toFixed(3)}` });
    // Apart, nothing between the drops; joined, the bridge bends the neck but for its middle line,
    // where the shift turns over.
    expect(apart).toBe(0);
    expect(joined).toBeGreaterThan(0.5);
    expect(errors).toEqual([]);
  } finally {
    await close();
  }
});

test('the light of a mounted group turns without a new context or a new upload of the backdrop', async ({
  browserName,
  browser,
  playwright,
}) => {
  test.setTimeout(120_000);
  const { page, errors, close } = await webglPage(browserName, browser, playwright.firefox);
  try {
    await countCalls(page);
    await page.addInitScript(() => {
      const contexts = { made: 0 };
      Object.assign(window, { contexts });
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: Parameters<typeof getContext>) {
        if (args[0] === 'webgl2') contexts.made++;
        return getContext.apply(this, args);
      } as typeof getContext;
    });
    await openGroup(page, { backdrop: 'plain', gap: 4, smoothness: 24, lightAngle: 0, specular: 0.9, dispersion: 0 });
    // The brightest lift above the backdrop in the upper and the lower half of the left drop's middle column.
    const halves = async () => {
      const shot = await shoot(page);
      const bench = await boxOf(page.getByTestId('bench'));
      const backdrop = luminance(shot.at(bench.x + 4, bench.y + 4));
      const x = bench.x + NECK.x - 2 - 36;
      let upper = 0;
      let lower = 0;
      for (let y = NECK.y - 40; y <= NECK.y + 40; y += 1 / shot.dpr) {
        const lift = luminance(shot.at(x, bench.y + y)) - backdrop;
        if (y < NECK.y) upper = Math.max(upper, lift);
        else lower = Math.max(lower, lift);
      }
      return { upper, lower };
    };
    const counted = async () => ({
      ...(await calls(page)),
      contexts: await page.evaluate(() => (window as unknown as { contexts: { made: number } }).contexts.made),
    });
    const above = await halves();
    const before = await counted();
    await page.evaluate(() => (location.hash = 'lightAngle=180'));
    await expect.poll(async () => (await halves()).lower).toBeGreaterThan(above.lower + 10);
    const below = await halves();
    const after = await counted();
    test.info().annotations.push({
      type: 'highlight above the backdrop, upper and lower half',
      description: `light from above ${above.upper.toFixed(0)} / ${above.lower.toFixed(0)}, from below ${below.upper.toFixed(0)} / ${below.lower.toFixed(0)}`,
    });
    expect(above.upper).toBeGreaterThan(above.lower);
    expect(below.lower).toBeGreaterThan(below.upper);
    expect(after.contexts).toBe(before.contexts);
    expect(after.uploads).toBe(before.uploads);
    expect(after.draws).toBeGreaterThan(before.draws);
    expect(errors).toEqual([]);
  } finally {
    await close();
  }
});

test('a playing video is uploaded and drawn frame by frame, a paused one is not', async ({ browserName, browser, playwright }) => {
  test.setTimeout(120_000);
  const { page, errors, close } = await webglPage(browserName, browser, playwright.firefox);
  try {
    await countCalls(page);
    const params = await serveVideo(page, playwright.chromium);
    await page.goto(stand('webgl', { backdrop: 'grid', figure: 'card', lightFollowsPointer: 0, ...params }));
    await expect(glass(page)).toHaveAttribute('data-glass-renderer', 'webgl');
    await page.waitForTimeout(500);
    // Nothing moves on the page but the video: every upload and draw is for a new frame of it.
    const before = await calls(page);
    await page.waitForTimeout(1000);
    const playing = await calls(page);
    test.info().annotations.push({
      type: 'in one second of playback',
      description: `${playing.uploads - before.uploads} uploads, ${playing.draws - before.draws} draws`,
    });
    expect(playing.uploads - before.uploads).toBeGreaterThanOrEqual(5);
    expect(playing.draws - before.draws).toBeGreaterThanOrEqual(5);

    await page.getByTestId('source').evaluate((video: HTMLVideoElement) => video.pause());
    await page.waitForTimeout(500);
    const paused = await calls(page);
    await page.waitForTimeout(1000);
    expect(await calls(page)).toEqual(paused);
    expect(errors).toEqual([]);
  } finally {
    await close();
  }
});

test('when the browser has no WebGL2, the glass keeps its renderer without errors', async ({ page, pageErrors, browserName }) => {
  test.skip(browserName !== 'firefox', 'only headless Firefox in the container lacks WebGL2');
  await page.goto(stand('webgl', { backdrop: 'grid', source: 'canvas', figure: 'card' }));
  await expect(page.getByTestId('bench')).toHaveAttribute('data-source', 'canvas');
  // Long enough for the module to load and refuse.
  await page.waitForTimeout(1000);
  await expect(glass(page)).toHaveAttribute('data-glass-renderer', 'fallback');
  expect(pageErrors).toEqual([]);
});

test('an image from another origin without CORS is not read: the glass stays on its renderer', async ({
  page,
  pageErrors,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'the renderer it stays on is svg in Chromium');
  // The stand is served from 127.0.0.1; the same server under the name localhost is another origin.
  await page.goto(stand('webgl', { backdrop: 'grid', source: 'img', file: 'http://localhost:4173/favicon.svg', figure: 'card' }));
  await expect(page.getByTestId('bench')).toHaveAttribute('data-source', 'img');
  await page.waitForTimeout(1000);
  await expect(glass(page)).toHaveAttribute('data-glass-renderer', 'svg');
  expect(pageErrors).toEqual([]);
});

test('a lost context releases the lens quietly and says so', async ({ browserName, browser, playwright }) => {
  test.setTimeout(120_000);
  const { page, errors, close } = await webglPage(browserName, browser, playwright.firefox);
  try {
    await page.goto(stand('webgl', { backdrop: 'grid', source: 'canvas', figure: 'card', direct: 1 }));
    await expect(glass(page)).toHaveAttribute('data-lens', 'live');
    await page.waitForTimeout(300);
    await glass(page)
      .locator('canvas')
      .evaluate((canvas: HTMLCanvasElement) => canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext());
    await expect(glass(page)).toHaveAttribute('data-lens', 'lost');
    // Nothing keeps asking for frames or drawing after the loss.
    await page.evaluate(() => window.scrollBy(0, 1));
    await page.waitForTimeout(300);
    expect(errors).toEqual([]);
  } finally {
    await close();
  }
});

test('a lost context takes <Glass> back to its other renderer', async ({ page, pageErrors, browserName }) => {
  test.skip(browserName !== 'chromium', 'one engine is enough for the seam');
  await page.goto(stand('webgl', { backdrop: 'grid', source: 'canvas', figure: 'card' }));
  await expect(glass(page)).toHaveAttribute('data-glass-renderer', 'webgl');
  await glass(page)
    .locator('canvas')
    .evaluate((canvas: HTMLCanvasElement) => canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext());
  await expect(glass(page)).toHaveAttribute('data-glass-renderer', 'svg');
  // The core does not try the lost canvas again: it is gone from the glass.
  await expect(glass(page).locator('canvas')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('a lost context takes <GlassGroup> back to drops of their own', async ({ page, pageErrors, browserName }) => {
  test.skip(browserName !== 'chromium', 'one engine is enough for the seam');
  await page.goto(stand('group', { lightFollowsPointer: 0 }));
  const group = page.getByTestId('group');
  await expect(group).toHaveAttribute('data-glass-group', 'webgl', { timeout: 30_000 });
  await group
    .locator(':scope > canvas')
    .evaluate((canvas: HTMLCanvasElement) => canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext());
  await expect(group).toHaveAttribute('data-glass-group', '');
  // Every drop is glass of its own again, bending the page: a texture for each drop would ask
  // for a WebGL context per drop, and past 16 Chromium takes the oldest away (components, [29]).
  const drops = group.locator('[data-glass-ui]');
  await expect(drops).toHaveCount(4);
  for (const drop of await drops.all()) await expect(drop).toHaveAttribute('data-glass-renderer', 'svg');
  await expect(group.locator(':scope > canvas')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('a source found unreadable as the lens starts gives up its canvas and its context', async ({ page, pageErrors, browserName }) => {
  test.skip(browserName !== 'chromium', 'the renderer it falls back to is svg in Chromium');
  // A canvas with a picture of another origin drawn into it: nothing tells before the upload.
  await page.route('http://localhost:4173/elsewhere.svg', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#3a6"/></svg>',
    }),
  );
  await page.addInitScript(() => {
    const contexts = { made: 0 };
    Object.assign(window, { contexts });
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: Parameters<typeof getContext>) {
      const context = getContext.apply(this, args);
      if (args[0] === 'webgl2' && context) contexts.made++;
      return context;
    } as typeof getContext;
  });
  await page.goto(stand('webgl', { backdrop: 'grid', source: 'canvas', taint: 'http://localhost:4173/elsewhere.svg', figure: 'card' }));
  await expect(page.getByTestId('bench')).toHaveAttribute('data-source', 'canvas');
  await expect(glass(page)).toHaveAttribute('data-glass-renderer', 'svg');
  // The lens was tried, and the core took its canvas away; it is not tried again.
  await expect.poll(() => page.evaluate(() => (window as unknown as { contexts: { made: number } }).contexts.made)).toBeGreaterThan(0);
  await expect(glass(page).locator('canvas')).toHaveCount(0);
  await page.waitForTimeout(1000);
  await expect(glass(page)).toHaveAttribute('data-glass-renderer', 'svg');
  expect(pageErrors).toEqual([]);
});

test('at rest the lens asks for no frames', async ({ page, pageErrors, browserName }) => {
  test.skip(browserName !== 'chromium', 'counted once');
  await page.addInitScript(() => {
    const request = window.requestAnimationFrame.bind(window);
    const counter = { frames: 0 };
    Object.assign(window, { counter });
    window.requestAnimationFrame = (callback) => {
      counter.frames++;
      return request(callback);
    };
  });
  await page.goto(stand('webgl', { backdrop: 'grid', source: 'canvas', figure: 'card', lightFollowsPointer: 0 }));
  await expect(glass(page)).toHaveAttribute('data-glass-renderer', 'webgl');
  await page.waitForTimeout(1000);
  const count = () => page.evaluate(() => (window as unknown as { counter: { frames: number } }).counter.frames);
  const before = await count();
  await page.waitForTimeout(1500);
  expect((await count()) - before).toBe(0);
  // A scroll wakes it, it looks for a few frames, and it stops again.
  await page.evaluate(() => document.dispatchEvent(new Event('scroll')));
  await page.waitForTimeout(1500);
  const after = await count();
  await page.waitForTimeout(1000);
  expect((await count()) - after).toBe(0);
  expect(pageErrors).toEqual([]);
});
