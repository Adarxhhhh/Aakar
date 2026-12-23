/**
 * The sentence model in Node, for the script that makes the vectors and for the tests. It runs the same
 * library, model files and WebAssembly runtime as the page does, so the numbers are the page's numbers.
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadEmbedder, type Embed, type Library } from './embed.ts';

const PUBLIC = fileURLToPath(new URL('../../public/', import.meta.url));

/** Serves the model's files from disk to the library, which asks for them by address. */
async function fromDisk(url: string): Promise<Response> {
  const file = join(PUBLIC, decodeURIComponent(new URL(url, 'http://local').pathname));
  if (!existsSync(file)) return new Response('not found', { status: 404 });
  return new Response(await readFile(file));
}

let loaded: Promise<Embed> | undefined;

/** Loads the model once. The files must be there already: `pnpm fetch:model`. */
export function nodeEmbedder(): Promise<Embed> {
  loaded ??= (async () => {
    const { name } = process.release;
    // The library takes its Node route, with a native runtime that is not installed here, unless it is told that
    // it is somewhere else. It looks once, as it starts.
    Object.defineProperty(process.release, 'name', { value: 'aakar-embed', configurable: true });
    let library: unknown;
    try {
      const entry = createRequire(import.meta.url).resolve('@huggingface/transformers');
      library = await import(pathToFileURL(join(dirname(entry), 'transformers.web.js')).href);
    } finally {
      Object.defineProperty(process.release, 'name', { value: name, configurable: true });
    }
    const runtime = (file: string) => pathToFileURL(join(PUBLIC, 'ort', file)).href;
    return loadEmbedder(library as Library, {
      models: '/models/',
      runtime: { mjs: runtime('ort-wasm-simd-threaded.mjs'), wasm: runtime('ort-wasm-simd-threaded.wasm') },
      fetch: fromDisk,
    });
  })();
  return loaded;
}
