import { defineConfig } from 'vitest/config';
import { problemParts } from './apps/web/build/problemParts.ts';

export default defineConfig({
  plugins: [problemParts()],
  test: { include: ['apps/*/src/**/*.test.{ts,tsx}', 'apps/web/build/**/*.test.ts', 'scripts/**/*.test.ts'] },
});
