import { defineConfig, devices } from '@playwright/test';
import { PLAYGROUND_URL, SSR_NEXT_DEV_URL, SSR_NEXT_URL } from './targets';

const isCI = Boolean(process.env.CI);
const { hostname: ssrDevHost, port: ssrDevPort } = new URL(SSR_NEXT_DEV_URL);

// The first two servers serve production builds: run `pnpm build` first (`pnpm verify` does).
export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  // Every browser here draws in software (SwiftShader, llvmpipe): six workers starved each other
  // and tests failed on timeouts in a different place every run (review, P0). Fewer workers and
  // more time per wait keep the suite about load, not luck; no threshold of any test changes.
  workers: isCI ? 3 : undefined,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  forbidOnly: isCI,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // Run desktop Chromium on Xvfb with Mesa's software OpenGL driver.
        ...(process.env.URLG_CHROMIUM_MESA === '1' && {
          headless: false,
          launchOptions: { args: ['--use-gl=angle', '--use-angle=gl', '--ignore-gpu-blocklist'] },
        }),
      },
      grepInvert: /@budget/,
    },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] }, grepInvert: /@budget/ },
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, grepInvert: /@budget/ },
    // Frame-cost budgets are CPU time: next to other workers they measure the load, not the
    // library (9.5 ms in a full run against 2 ms alone), so they run after everything else, one by one.
    {
      name: 'budget',
      use: { ...devices['Desktop Chrome'] },
      grep: /@budget/,
      fullyParallel: false,
      dependencies: ['chromium', 'firefox', 'webkit'],
    },
  ],
  webServer: [
    {
      command: 'pnpm --filter @urlg/playground run preview',
      url: PLAYGROUND_URL,
      reuseExistingServer: !isCI,
    },
    {
      command: 'pnpm --filter @urlg/ssr-next run start',
      url: SSR_NEXT_URL,
      reuseExistingServer: !isCI,
    },
    {
      // Production React compares only text during hydration. Attribute and style mismatches are
      // reported by the development build alone, so the hydration check also runs against it.
      command: `pnpm --filter @urlg/ssr-next run dev --hostname ${ssrDevHost} --port ${ssrDevPort}`,
      url: SSR_NEXT_DEV_URL,
      reuseExistingServer: !isCI,
    },
  ],
});
