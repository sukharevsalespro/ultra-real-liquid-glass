import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { expectedRenderer, open } from './playground-helpers';

// The scene "10 стёкол" of the playground, measured the way the page sees itself: intervals
// between animation frames, and CPU time per frame from the DevTools protocol (all scripts of
// the page, style, layout). The CI container renders in software (SwiftShader, no GPU), so the
// frame rate here says nothing about 60 fps on a laptop; it is reported, not held to 60. What is
// held: the counter on screen agrees with an independent measurement, and the glass is real.

test.skip(({ browserName }) => browserName !== 'chromium', 'the DevTools protocol is Chromium only');

interface Recorder {
  times: number[];
  recording: boolean;
}

const recorder = (page: Page) => page.evaluate(() => (window as unknown as { recorder: Recorder }).recorder);

async function measure(page: Page, move: boolean) {
  const devtools = await page.context().newCDPSession(page);
  await devtools.send('Performance.enable');
  const metrics = async () =>
    Object.fromEntries((await devtools.send('Performance.getMetrics')).metrics.map(({ name, value }) => [name, value]));

  await page.evaluate(() => {
    const state: Recorder = { times: [], recording: true };
    (window as unknown as { recorder: Recorder }).recorder = state;
    const record = (time: number) => {
      if (!state.recording) return;
      state.times.push(time);
      requestAnimationFrame(record);
    };
    requestAnimationFrame(record);
  });
  const before = await metrics();
  if (move) {
    // Circles over the stage: the highlight of every glass follows the pointer.
    for (let step = 0; step < 48; step++) {
      const angle = (step / 24) * Math.PI;
      await page.mouse.move(540 + 380 * Math.cos(angle), 450 + 260 * Math.sin(angle));
      await page.waitForTimeout(40);
    }
  } else {
    await page.waitForTimeout(2000);
  }
  const after = await metrics();
  const { times } = await recorder(page);
  await page.evaluate(() => ((window as unknown as { recorder: Recorder }).recorder.recording = false));
  const counter = Number(await page.getByTestId('status').getAttribute('data-fps'));
  await devtools.detach();

  const steps = times.slice(1).map((time, index) => time - times[index]).sort((a, b) => a - b);
  const frames = steps.length;
  const perFrame = (name: string) => ((after[name] - before[name]) * 1000) / frames;
  return {
    frames,
    fps: (frames * 1000) / (times[times.length - 1] - times[0]),
    medianMs: steps[frames >> 1],
    p90Ms: steps[Math.floor(frames * 0.9)],
    scriptMs: perFrame('ScriptDuration'),
    styleMs: perFrame('RecalcStyleDuration'),
    layoutMs: perFrame('LayoutDuration'),
    counter,
  };
}

for (const scene of ['article', 'photo']) {
  test(`ten glasses over the ${scene}: frame rate and frame time, at rest and under a moving light`, { tag: '@budget' }, async ({ page, browserName }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, { scene, set: 'ten' });
    // The article is DOM (SVG renderer); the photo is a texture (WebGL, ten contexts).
    const renderer = await expectedRenderer(page, browserName, scene);
    const stage = page.getByTestId('stage');
    // Over the article the captions lie on frosted plates, which are glass too; the ten are the buttons.
    await expect(stage.locator(`[data-testid=ten] > [data-glass-renderer="${renderer}"]`)).toHaveCount(10);
    if (renderer === 'svg') await expect(stage.locator('[data-glass-lens]').first()).toHaveCSS('backdrop-filter', /url\(/);
    await page.waitForTimeout(500);

    const rest = await measure(page, false);
    const moving = await measure(page, true);
    const round = (value: number) => Math.round(value * 100) / 100;
    const report = Object.fromEntries(
      Object.entries({ rest, moving }).map(([name, values]) => [
        name,
        Object.fromEntries(Object.entries(values).map(([key, value]) => [key, round(value)])),
      ]),
    );
    // Software rendering in the CI container: the numbers are for the report, not a device.
    console.log(`playground fps, ten glasses over the ${scene}, SwiftShader:`, JSON.stringify(report));
    test.info().annotations.push({ type: `fps ${scene} (software rendering)`, description: JSON.stringify(report) });

    expect(rest.frames).toBeGreaterThan(10);
    expect(moving.frames).toBeGreaterThan(10);
    // The counter on screen tells the truth about the page at rest: within a third of the
    // frame rate measured here.
    expect(Math.abs(rest.counter - rest.fps) / rest.fps).toBeLessThan(0.34);
  });
}

test('a frame longer than a second shows as less than one frame a second, not as the last figure', async ({ page }) => {
  // Review 2: dragging a drop at 0.8 fps, the counter kept showing «60 к/с».
  await open(page, { scene: 'gradient' });
  await page.evaluate(() => {
    const stall = () => {
      const until = performance.now() + 1500;
      while (performance.now() < until);
      requestAnimationFrame(stall);
    };
    requestAnimationFrame(stall);
  });
  const status = page.getByTestId('status');
  await expect.poll(async () => Number(await status.getAttribute('data-fps')), { timeout: 20_000 }).toBeLessThan(1);
  await expect(status).toContainText(/0,\d к\/с/);
  expect(Number(await status.getAttribute('data-worst-ms'))).toBeGreaterThanOrEqual(1400);
});
