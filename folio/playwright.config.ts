// End-to-end tests (PLAN 16.3). There is no webServer: the worker fixture in e2e/helpers/server.ts starts one
// e2e/e2e-server.mjs per worker on its own port, and install specs start their own fresh server with startServer().
// Every run needs a build first (npm run build).
//
// - FOLIO_E2E_FIREFOX=0 leaves the firefox project out, for a machine without Firefox (or use --project=chromium).
// - The screenshots project (17) runs only under `npm run screenshots`, or with FOLIO_SCREENSHOTS=1.
// - Traces are off; turn them on for a run with --trace on or --trace retain-on-failure.
import { availableParallelism } from 'node:os';
import { defineConfig, devices, type PlaywrightTestProject } from '@playwright/test';
import { FIXED_TIME } from './e2e/helpers/clock.js';
import type { ServerWorkerOptions } from './e2e/helpers/server.js';

const ci = process.env['CI'] !== undefined && process.env['CI'] !== '' && process.env['CI'] !== 'false';
const firefox = process.env['FOLIO_E2E_FIREFOX'] !== '0';
const screenshots = process.env['FOLIO_SCREENSHOTS'] === '1' || process.env['npm_lifecycle_event'] === 'screenshots';

const projects: PlaywrightTestProject<object, ServerWorkerOptions>[] = [
  {
    name: 'chromium',
    testIgnore: ['screenshots/**'],
    use: { ...devices['Desktop Chrome'] },
  },
];
if (firefox) {
  // Firefox runs the editor specs only (16.1): drag and drop and rich text differ the most between engines.
  projects.push({ name: 'firefox', testMatch: ['editor/**/*.spec.ts'], use: { ...devices['Desktop Firefox'] } });
}
if (screenshots) {
  // 17.1: 1280 x 800 at scale 1, reduced motion, and the worker's demo server on a clock that starts at FIXED_TIME, so
  // saved times and post dates come out the same on every run. Each spec fixes the browser clock and sets its phone
  // viewports itself.
  projects.push({
    name: 'screenshots',
    testMatch: ['screenshots/**/*.spec.ts'],
    use: {
      ...devices['Desktop Chrome'],
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
      contextOptions: { reducedMotion: 'reduce' },
      // Without it, the corners of a rounded box came out one shade apart in about a third of the runs.
      launchOptions: { args: ['--disable-partial-raster'] },
      serverClock: FIXED_TIME,
    },
  });
}

export default defineConfig<object, ServerWorkerOptions>({
  testDir: './e2e',
  outputDir: './e2e/test-results',
  // A flaky test is fixed or quarantined, never retried until it passes (16.5).
  retries: 0,
  forbidOnly: ci,
  workers: Math.min(4, availableParallelism()),
  timeout: 30_000,
  expect: { timeout: 5_000 },
  reporter: ci
    ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }], ['json', { outputFile: 'e2e/test-results/results.json' }]]
    : [['list']],
  use: {
    trace: 'off',
    screenshot: 'only-on-failure',
    locale: 'en-US',
    timezoneId: 'UTC',
  },
  projects,
});
