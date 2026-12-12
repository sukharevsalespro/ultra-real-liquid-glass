import { asked, stand } from './core-pixels';
import { expect, test } from './fixtures';

// The cost of a moving light on the ten-glass scene, in the CI container. Rendering there is
// software (SwiftShader), so the frame interval says nothing about a device with a graphics
// card: it is compared with the same page at rest, as a guard against a filter that costs more
// per frame. Script time and style recalculation are CPU work a device does too, and are held
// to the budget of the brief, 4 ms a frame: on average and in 95 % of frames. The worst frame
// is reported; alone it took 2.6–3.2 ms, and up to 9.6 ms while the other e2e workers ran.

test.skip(({ browserName }) => browserName !== 'chromium', 'the DevTools protocol is Chromium only');

interface Timing {
  frames: number;
  script: number;
  spent: number[];
  times: number[];
  recording: boolean;
}

// `auto` is the light filter every page gets by default, `high` the full one the guard at the end
// was written for.
for (const quality of ['auto', 'high'] as const) {
  test(`a moving light over ten glasses, quality ${quality}: under 4 ms of script a frame, frames at most 8 times the rest`, { tag: '@budget' }, async ({
    page,
  }) => {
    // Every frame of the moving light runs ten backdrop filters in software in the CI container.
    test.setTimeout(120_000);
    await page.addInitScript(() => {
      const timing = { frames: 0, script: 0, spent: [] as number[], times: [] as number[], recording: false };
      const request = window.requestAnimationFrame.bind(window);
      // The page's own frames are counted with the unwrapped function, so only the library is timed.
      const record = (time: number) => {
        if (!timing.recording) return;
        timing.times.push(time);
        request(record);
      };
      Object.assign(window, {
        timing,
        startRecording: () => {
          timing.times = [];
          timing.recording = true;
          request(record);
        },
      });
      window.requestAnimationFrame = (callback) =>
        request((time) => {
          const started = performance.now();
          callback(time);
          const spent = performance.now() - started;
          timing.frames++;
          timing.script += spent;
          timing.spent.push(spent);
        });
    });
    await page.goto(stand('ten', asked(quality)));
    await expect(page.locator('[data-glass-light]')).toHaveCount(10);
    await expect(page.locator('[data-glass-lens]').first()).toHaveCSS('backdrop-filter', /url\(/);
    await page.waitForTimeout(500);

    const timing = () => page.evaluate(() => (window as unknown as { timing: Timing }).timing);
    const record = () => page.evaluate(() => (window as unknown as { startRecording: () => void }).startRecording());
    const stop = () =>
      page.evaluate(() => {
        const state = (window as unknown as { timing: Timing }).timing;
        state.recording = false;
        return state.times;
      });
    const intervals = (times: number[]) => {
      const steps = times.slice(1).map((time, index) => time - times[index]);
      steps.sort((a, b) => a - b);
      return { median: steps[steps.length >> 1], p90: steps[Math.floor(steps.length * 0.9)], count: steps.length };
    };

    await record();
    await page.waitForTimeout(1000);
    const rest = intervals(await stop());

    const devtools = await page.context().newCDPSession(page);
    await devtools.send('Performance.enable');
    const metric = async (name: string) =>
      (await devtools.send('Performance.getMetrics')).metrics.find((entry) => entry.name === name)?.value ?? 0;
    await page.evaluate(() => Object.assign((window as unknown as { timing: Timing }).timing, { frames: 0, script: 0, spent: [] }));
    const recalcBefore = await metric('RecalcStyleDuration');

    await record();
    // Round the ten glasses, 260 px from the middle of the scene, a turn in about three seconds.
    for (let step = 0; step <= 48; step++) {
      const angle = (step / 48) * 2 * Math.PI;
      await page.mouse.move(195 + 260 * Math.cos(angle), 210 + 260 * Math.sin(angle), { steps: 4 });
    }
    const moving = intervals(await stop());
    const library = await timing();
    const style = ((await metric('RecalcStyleDuration')) - recalcBefore) * 1000;

    const perFrame = (library.script + style) / library.frames;
    const spent = [...library.spent].sort((a, b) => a - b);
    const p95 = spent[Math.floor(spent.length * 0.95)];
    const worst = spent[spent.length - 1];
    test.info().annotations.push({
      type: `ten glasses following the pointer, quality ${quality}, software rendering`,
      description:
        `frame interval at rest ${rest.median.toFixed(1)} ms, with the light moving ${moving.median.toFixed(1)} ms ` +
        `(90 % ${moving.p90.toFixed(1)} ms, ${moving.count} frames); library script ${(library.script / library.frames).toFixed(2)} ms ` +
        `a frame, 95 % ${p95.toFixed(2)} ms, worst ${worst.toFixed(2)} ms, style ${(style / library.frames).toFixed(2)} ms, ` +
        `${library.frames} frames`,
    });
    expect(library.frames).toBeGreaterThan(20);
    expect(p95).toBeLessThan(4);
    expect(perFrame).toBeLessThan(4);
    // The filter with seven arithmetic composites: 183 ms a frame against 16.7 ms at rest; the
    // full one of `high` 83–100 ms. A guard against a dearer filter, not the frame budget of a device.
    expect(moving.median).toBeLessThanOrEqual(8 * rest.median);
  });
}
