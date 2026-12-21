import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defaultClientConditions, defineConfig } from 'vite';
import { meaningAssets } from './build/meaningAssets.ts';
import { problemParts } from './build/problemParts.ts';
import { aakarShell } from './build/shellPlugin.ts';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

export default defineConfig({
  // The release's number, for Settings, About (`shared/version.ts`).
  define: { 'import.meta.env.VITE_APP_VERSION': JSON.stringify(version) },
  // Relative base, so one build works on GitHub Pages sub-paths and at a domain root.
  base: './',
  // The sentence model's runtime is given as separate files beside it (see `public/ort/`), so the copy that its
  // library would otherwise bundle with itself, 27 MB of WebAssembly, is not built in as well.
  resolve: { conditions: ['onnxruntime-web-use-extern-wasm', ...defaultClientConditions] },
  plugins: [react(), problemParts(), meaningAssets(), aakarShell()],
  build: {
    sourcemap: false,
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        // The in-browser model's library is named for what it is, so that the bundle check knows the chunk that may
        // hold the addresses it lists (`scripts/bundle-rules.mjs`). Its worker is already named after its file.
        chunkFileNames: (chunk) =>
          chunk.moduleIds.some((id) => id.includes('@mlc-ai')) && !chunk.name.startsWith('webllm')
            ? 'assets/webllm-[hash].js'
            : 'assets/[name]-[hash].js',
        // The meaning judge's vectors are kept apart, so that the service worker can keep them with the model
        // and not fetch them again for every release of the app.
        assetFileNames: (asset) =>
          asset.originalFileNames.some((name) => name.includes('data/vectors/'))
            ? 'meaning/vectors/[name]-[hash][extname]'
            : 'assets/[name]-[hash][extname]',
      },
    },
  },
});
