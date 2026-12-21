/**
 * The meaning judge in its own thread (section 10.6): the model is loaded once, on the first board, and stays
 * loaded. It is given text and the problem's vectors, and gives back how near each item is to each piece of text.
 */
import * as library from '@huggingface/transformers';
import { loadEmbedder, retrying, type Embed, type Library } from './embed.ts';
import { similarities, type Meaning, type VectorFile } from './meaning.ts';

export interface MeaningRequest {
  texts: string[];
  items: VectorFile['items'];
  /** The page's own address, which the model and runtime are found from. */
  base: string;
}

export type MeaningResponse = { meaning: Meaning } | { error: string };

let loaded: Promise<Embed> | undefined;

function embedder(base: string): Promise<Embed> {
  loaded ??= retrying(() =>
    loadEmbedder(library as unknown as Library, {
      // A path on this address, not a whole address: the library takes a full one for a file to be fetched.
      models: new URL('models/', base).pathname,
      runtime: {
        mjs: new URL('ort/ort-wasm-simd-threaded.mjs', base).href,
        wasm: new URL('ort/ort-wasm-simd-threaded.wasm', base).href,
      },
    }),
  );
  // A failure to load is not kept, so that a later board may try again.
  loaded.catch(() => (loaded = undefined));
  return loaded;
}

self.onmessage = async ({ data }: MessageEvent<MeaningRequest>) => {
  try {
    const embed = await embedder(data.base);
    const vectors = await embed(data.texts);
    self.postMessage({ meaning: similarities(data.items, vectors) } satisfies MeaningResponse);
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : 'meaning failed',
    } satisfies MeaningResponse);
  }
};
