/** What every route to a local model offers the rest of the app, and why one of them may have failed. */
export const ROUTES = ['chrome', 'webllm', 'server'] as const;
export type RouteId = (typeof ROUTES)[number];

export type JsonSchema = Record<string, unknown>;

export interface Ask {
  system: string;
  user: string;
  /** The shape of the reply, handed to the runtime where it can hold the model to it. */
  schema: JsonSchema;
  maxTokens: number;
  signal: AbortSignal;
}

/** A model that is loaded and can answer. The app never decides anything from what it says (section 10.11). */
export interface Generator {
  /** The model's name for the person, as in "explained by Qwen3.5 2B on this device". */
  readonly label: string;
  generate(ask: Ask): Promise<string>;
  /** Lets go of the model's memory. */
  close(): void;
}

/** Why a model could not be set up, in the terms the person is told it in. */
export const FAILURES = [
  'space',
  'offline',
  'gpu',
  'memory',
  'blocked',
  'integrity',
  'network',
  'unreachable',
  'selftest',
  'other',
] as const;
export type FailureKind = (typeof FAILURES)[number];

export class RouteError extends Error {
  readonly kind: FailureKind;
  constructor(kind: FailureKind, message: string) {
    super(message);
    this.name = 'RouteError';
    this.kind = kind;
  }
}

/** What Chrome's own model is called to the person. */
export const CHROME_LABEL = 'Chrome built-in AI (Gemini Nano)';

export const cancelled = () => new DOMException('cancelled', 'AbortError');
export const isCancel = (error: unknown): boolean =>
  error instanceof DOMException && error.name === 'AbortError';

/** What a runtime threw, as text: a library may throw an `Error`, a string it was sent from its worker, or a plain object. */
export function reasonOf(error: unknown): string {
  let text: string;
  if (error instanceof Error) text = error.message;
  else if (typeof error === 'string') text = error;
  else {
    const message = (error as { message?: unknown } | null)?.message;
    text = typeof message === 'string' ? message : 'The model library reported an error.';
  }
  // A download address can carry a signature after its question mark; only the address is kept.
  return text.replace(/(https?:\/\/[^\s?"']+)\?[^\s"']*/g, '$1');
}

/** Sorts what a runtime threw into something the person can be told, from its name and message alone. */
export function classify(error: unknown): FailureKind {
  if (error instanceof RouteError) return error.kind;
  const name = error instanceof Error ? error.name : '';
  const message = reasonOf(error);
  if (name === 'QuotaExceededError' || /quota|no space|disk full/i.test(message)) return 'space';
  if (name === 'IntegrityError' || /integrity|checksum|sri/i.test(message)) return 'integrity';
  if (name === 'DeviceLostError' || /device.*lost|gpu.*lost|webgpu|adapter/i.test(message)) return 'gpu';
  if (/out of memory|oom|allocation|insufficient memory|maxBufferSize|maxStorageBuffer/i.test(message))
    return 'memory';
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline';
  if (/content security policy|csp/i.test(message)) return 'blocked';
  return /fetch|network|load failed|failed to load|timeout|aborted|status|http|download/i.test(message)
    ? 'network'
    : 'other';
}
