import { defineConfig } from 'vitest/config';
import { problemParts } from './apps/web/build/problemParts.ts';

/** The meaning judge with the real model: `pnpm check:meaning`. It is left out of `pnpm test` (see `vitest.config.ts`). */
export default defineConfig({
  plugins: [problemParts()],
  test: { include: ['apps/*/src/**/*.model.test.ts'], testTimeout: 120_000, hookTimeout: 120_000 },
});
