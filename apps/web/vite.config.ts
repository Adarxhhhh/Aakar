import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { problemParts } from './build/problemParts.ts';
import { aakarShell } from './build/shellPlugin.ts';

export default defineConfig({
  // Relative base, so one build works on GitHub Pages sub-paths and at a domain root.
  base: './',
  plugins: [react(), problemParts(), aakarShell()],
  build: { sourcemap: false, assetsInlineLimit: 0 },
});
