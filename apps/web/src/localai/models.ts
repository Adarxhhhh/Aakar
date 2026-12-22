/**
 * The local models the app offers (PROMPT.md section 10.11), read from `data/local-models.json` and checked
 * when the app starts. A test compares the ids, memory figures and library files with the installed library, so a
 * change of library that moves any of them fails the build. The weights are never bundled: they are fetched from
 * the hosts listed here, after the person presses Download, at the revision pinned here.
 */
import { z } from 'zod';
import raw from '../data/local-models.json' with { type: 'json' };

export const SIZES = ['tiny', 'light', 'standard'] as const;
export type Size = (typeof SIZES)[number];

const sri = z.string().regex(/^sha256-[A-Za-z0-9+/]{43}=$/);
const origin = z.string().regex(/^https:\/\/[a-z0-9.-]+$/);

const modelSchema = z.strictObject({
  size: z.enum(SIZES),
  id: z.string().min(1),
  label: z.string().min(1),
  repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
  revision: z.string().regex(/^[0-9a-f]{40}$/),
  /** The compiled library, as a path inside the library repository. */
  lib: z.string().regex(/\.wasm$/),
  downloadMB: z.number().positive(),
  /** What the library says the model needs of the graphics card. */
  memoryMB: z.number().positive(),
  /** A model that thinks aloud unless told not to. */
  thinking: z.boolean().optional(),
  licence: z.strictObject({ name: z.string().min(1), url: z.url() }),
  integrity: z.strictObject({
    config: sri,
    model_lib: sri,
    tokenizer: z.record(z.string(), sri),
  }),
});

const fileSchema = z.strictObject({
  library: z.strictObject({ name: z.literal('@mlc-ai/web-llm'), version: z.string() }),
  allowedHosts: z.array(origin).min(1),
  libraryRepo: z.string(),
  libraryRevision: z.string().regex(/^[0-9a-f]{40}$/),
  models: z.array(modelSchema).length(SIZES.length),
});

export type LocalModel = z.infer<typeof modelSchema>;

const file = fileSchema.parse(raw);

export const LOCAL_MODELS: readonly LocalModel[] = SIZES.map((size) => {
  const found = file.models.find((model) => model.size === size);
  if (!found) throw new Error(`No local model for the size ${size}`);
  return found;
});

/** The hosts a model may be fetched from, and nothing else: the Content Security Policy is built from this. */
export const ALLOWED_HOSTS: readonly string[] = file.allowedHosts;
export const LIBRARY_VERSION = file.library.version;

export const modelOf = (size: Size): LocalModel => LOCAL_MODELS.find((model) => model.size === size)!;

/**
 * What the library is told about a model: its own record (which carries the context size and stop tokens it needs),
 * with the model and its compiled library fetched at the pinned revisions and checked against their hashes.
 */
export function libraryRecord<T extends object>(model: LocalModel, own: T) {
  return {
    ...own,
    model: `https://huggingface.co/${model.repo}/resolve/${model.revision}`,
    model_id: model.id,
    model_lib: `https://raw.githubusercontent.com/${file.libraryRepo}/${file.libraryRevision}/${model.lib}`,
    integrity: { ...model.integrity, onFailure: 'error' as const },
  };
}

/** Tiny when the device says it has 4 GB of memory or less, Light otherwise. Standard is never suggested. */
export function suggestSize(deviceMemoryGB: number | undefined, failed: readonly Size[] = []): Size {
  const wanted: Size = deviceMemoryGB !== undefined && deviceMemoryGB <= 4 ? 'tiny' : 'light';
  return smallerThan(wanted, failed);
}

/** The size itself, or the next smaller one that has not failed on this device. */
function smallerThan(size: Size, failed: readonly Size[]): Size {
  for (let i = SIZES.indexOf(size); i >= 0; i--) if (!failed.includes(SIZES[i]!)) return SIZES[i]!;
  return 'tiny';
}

/** After a size failed its self-test: the next smaller, or nothing if this was the smallest. */
export function nextSmaller(size: Size, failed: readonly Size[]): Size | null {
  const index = SIZES.indexOf(size);
  for (let i = index - 1; i >= 0; i--) if (!failed.includes(SIZES[i]!)) return SIZES[i]!;
  return null;
}
