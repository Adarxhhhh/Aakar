/**
 * The sentence model (section 10.6): `all-MiniLM-L6-v2`, int8, run by transformers.js on WebAssembly with one
 * thread. It reads text and gives numbers, so it cannot write or invent anything. The library is handed in,
 * so that the page's worker and the tests each set it up as they must.
 */
import { BATCH } from './meaning.ts';

/** The parts of transformers.js that this uses. */
export interface Library {
  env: {
    allowRemoteModels: boolean;
    allowLocalModels: boolean;
    useBrowserCache: boolean;
    useWasmCache: boolean;
    localModelPath: string;
    fetch?: (url: string) => Promise<Response>;
    backends: { onnx: { wasm: { numThreads: number; proxy: boolean; wasmPaths: unknown } } };
  };
  AutoTokenizer: {
    from_pretrained(id: string): Promise<(texts: string[], options: object) => Encoded>;
  };
  AutoModel: {
    from_pretrained(
      id: string,
      options: object,
    ): Promise<(inputs: Encoded) => Promise<{ last_hidden_state: Hidden }>>;
  };
}

interface Encoded {
  attention_mask: { data: ArrayLike<bigint> };
}
interface Hidden {
  dims: number[];
  data: ArrayLike<number>;
}

export const MODEL_ID = 'Xenova/all-MiniLM-L6-v2';
/** The tokenizer cuts each piece here. */
const MOST_TOKENS = 128;

export type Embed = (texts: readonly string[]) => Promise<Float32Array[]>;

export interface Setup {
  /** The folder the model is in, as a path on the app's own address. */
  models: string;
  /** Where the runtime's two files are. */
  runtime: { mjs: string; wasm: string };
  /** For where there is no network to ask, as in tests. */
  fetch?: (url: string) => Promise<Response>;
}

/**
 * Tries again where a fetch of a large file fails for a moment, as on a busy or slow connection. It gives up
 * after the last try with the last error.
 */
export async function retrying<T>(attempt: () => Promise<T>, tries = 3, pause = 1000): Promise<T> {
  for (let n = 1; ; n += 1) {
    try {
      return await attempt();
    } catch (error) {
      if (n >= tries) throw error;
      await new Promise((resolve) => setTimeout(resolve, pause * n));
    }
  }
}

/** Loads the model from the app's own files and nothing else. */
export async function loadEmbedder(lib: Library, setup: Setup): Promise<Embed> {
  const { env } = lib;
  // No request may leave the app's own address.
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.useBrowserCache = false;
  // A blob made from the runtime's script would not be allowed by the page's policy.
  env.useWasmCache = false;
  env.localModelPath = setup.models;
  if (setup.fetch) env.fetch = setup.fetch;
  const wasm = env.backends.onnx.wasm;
  // One thread, so that the same text gives the same numbers every time.
  wasm.numThreads = 1;
  wasm.proxy = false;
  wasm.wasmPaths = setup.runtime;
  const tokenizer = await lib.AutoTokenizer.from_pretrained(MODEL_ID);
  const model = await lib.AutoModel.from_pretrained(MODEL_ID, { dtype: 'int8', device: 'wasm' });

  async function batch(texts: readonly string[]): Promise<Float32Array[]> {
    const inputs = tokenizer([...texts], { padding: true, truncation: true, max_length: MOST_TOKENS });
    const { last_hidden_state: hidden } = await model(inputs);
    const [count, length, size] = hidden.dims as [number, number, number];
    return Array.from({ length: count }, (_, i) => {
      // The mean of the tokens that are text, then scaled to length 1.
      const sum = new Float64Array(size);
      let tokens = 0;
      for (let j = 0; j < length; j++) {
        if (inputs.attention_mask.data[i * length + j] === 0n) continue;
        tokens++;
        for (let k = 0; k < size; k++) sum[k]! += hidden.data[(i * length + j) * size + k]!;
      }
      let norm = 0;
      for (let k = 0; k < size; k++) {
        sum[k]! /= tokens || 1;
        norm += sum[k]! * sum[k]!;
      }
      norm = Math.sqrt(norm) || 1;
      return Float32Array.from(sum, (value) => value / norm);
    });
  }

  return async (texts) => {
    const out: Float32Array[] = [];
    for (let i = 0; i < texts.length; i += BATCH) out.push(...(await batch(texts.slice(i, i + BATCH))));
    return out;
  };
}
