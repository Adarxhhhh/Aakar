/** `pnpm bench`: frame rates on a large board (section 14.2), in a build that exposes the editor. */
import { defineConfig, devices } from '@playwright/test';

const PORT = 4174;
const web = 'pnpm --filter @aakar/web exec vite';

export default defineConfig({
  testDir: '.',
  testMatch: '*.bench.ts',
  reporter: [['list']],
  workers: 1,
  timeout: 120_000,
  use: {
    ...devices['Desktop Chrome'],
    // The full browser rather than the headless shell, so the canvas is drawn by the GPU.
    channel: 'chromium',
    viewport: { width: 1440, height: 900 },
    baseURL: `http://127.0.0.1:${PORT}`,
  },
  webServer: {
    command:
      `${web} build --mode bench --outDir dist-bench && ` +
      // `--bypass-lock`: Vite refuses a second preview of the project while the one on 4173 runs. This one serves its
      // own build on its own port, so the two do not meet.
      `${web} preview --outDir dist-bench --host 127.0.0.1 --port ${PORT} --strictPort --bypass-lock`,
    cwd: '..',
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
  },
});
