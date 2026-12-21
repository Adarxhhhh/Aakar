import type { Plugin } from 'vite';
import { ensureModel, ensureRuntime } from '../../../scripts/model.mjs';

/**
 * Makes sure the meaning judge's model and runtime are in `public/` before anything is built or served, and are
 * the files that were pinned. Fetched once; the app then loads them from its own address.
 */
export function meaningAssets(): Plugin {
  return {
    name: 'aakar-meaning-assets',
    async buildStart() {
      await ensureModel((line) => this.info(line));
      ensureRuntime();
    },
  };
}
