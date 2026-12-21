import { configDefaults, defineConfig } from 'vitest/config';
import { problemParts } from './apps/web/build/problemParts.ts';

export default defineConfig({
  plugins: [problemParts()],
  test: {
    include: [
      'apps/*/src/**/*.test.{ts,tsx}',
      'apps/web/build/**/*.test.ts',
      'scripts/**/*.test.ts',
      'packages/*/lib/**/*.test.ts',
    ],
    // The tests that run the real sentence model take about a minute: `pnpm check:meaning`.
    exclude: [...configDefaults.exclude, '**/*.model.test.ts'],
  },
});
