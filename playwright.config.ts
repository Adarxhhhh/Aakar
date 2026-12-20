import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  forbidOnly: Boolean(process.env.CI),
  // In CI, failures also show up as annotations on the run.
  reporter: process.env.CI ? [['list'], ['github']] : [['list']],
  // Firefox on the Windows runners can take longer than the usual five seconds to show a page.
  expect: { timeout: process.env.CI ? 15_000 : 5_000 },
  // There it can also miss that, or stall on a click, in a different test each time. A test that
  // passes on a later try is reported as flaky, and the trace of the failed one is kept.
  retries: process.env.CI && process.platform === 'win32' ? 2 : 0,
  use: { baseURL: 'http://127.0.0.1:4173', trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    command: 'pnpm build && pnpm preview',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: false,
  },
});
