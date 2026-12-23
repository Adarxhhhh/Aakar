import { defineConfig, devices } from '@playwright/test';

const BASE = 'http://127.0.0.1:4173';

export default defineConfig({
  testDir: './e2e',
  // Pictures of the board, one set for each system and engine, since each smooths an edge its own way. Kept outside
  // `e2e/` so that they are found wherever the tests are copied to.
  snapshotPathTemplate: 'e2e-snapshots/{platform}/{testFileName}/{arg}-{projectName}{ext}',
  forbidOnly: Boolean(process.env.CI),
  // In CI, failures also show up as annotations on the run.
  reporter: process.env.CI ? [['list'], ['github']] : [['list']],
  // Firefox on the Windows runners can take longer than the usual five seconds to show a page.
  expect: { timeout: process.env.CI ? 15_000 : 5_000 },
  // There it can also miss that, or stall on a click, in a different test each time. WebKit on the Linux runner
  // has once lost a save that a page started as it reloaded (`storage.spec.ts`, "saves what was drawn just before
  // the page was reloaded"): the browser does not promise to finish a write begun while a page closes, and the
  // test passed again with no change to the code. A test that passes on a later try is reported as flaky, and the
  // trace of the failed one is kept; a test that fails every try still fails the run.
  retries: process.env.CI ? 2 : 0,
  use: {
    baseURL: BASE,
    trace: 'retain-on-failure',
    // The first-run tour is offered once; the tests of everything else start as someone who has seen it.
    // `e2e/tour.spec.ts` starts from nothing instead.
    storageState: {
      cookies: [],
      origins: [{ origin: BASE, localStorage: [{ name: 'aakar.tour', value: 'skipped' }] }],
    },
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    command: 'pnpm build && pnpm preview',
    url: BASE,
    reuseExistingServer: false,
  },
});
