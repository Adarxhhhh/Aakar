/** Starts the check's worker, and does without one where there is none to be had. */
import type { ReviewEvent } from '../review/events.ts';
import { logError } from '../shared/logger.ts';
import type { CheckRequest } from './worker.ts';
import workerUrl from './worker.ts?worker&url';

interface TrustedTypesFactory {
  createPolicy(
    name: string,
    rules: { createScriptURL(url: string): string },
  ): { createScriptURL(url: string): string };
}

/** Far longer than any board takes; past it something is wrong. */
const PATIENCE = 30_000;

let address: string | undefined;

/** The CSP requires Trusted Types; this policy allows exactly one script URL, and is made once. */
function trustedUrl(): string {
  if (address !== undefined) return address;
  const factory = (window as Window & { trustedTypes?: TrustedTypesFactory }).trustedTypes;
  const policy = factory?.createPolicy('aakar-check', {
    createScriptURL: (url) => {
      if (url !== workerUrl) throw new TypeError('Unexpected worker URL');
      return url;
    },
  });
  address = policy ? policy.createScriptURL(workerUrl) : workerUrl;
  return address;
}

const here = async ({ input, checks }: CheckRequest) =>
  (await import('./builtin.ts')).runCheck(input, checks);

function inWorker(request: CheckRequest, signal: AbortSignal): Promise<ReviewEvent[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(trustedUrl(), { type: 'module' });
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      worker.terminate();
    };
    const fail = (error: unknown) => {
      done();
      reject(error instanceof Error ? error : new Error('check failed'));
    };
    const cancel = () => fail(new DOMException('cancelled', 'AbortError'));
    const timer = setTimeout(() => fail(new Error('check timed out')), PATIENCE);
    signal.addEventListener('abort', cancel);
    worker.onmessage = ({ data }: MessageEvent<ReviewEvent[]>) => {
      done();
      resolve(data);
    };
    worker.onerror = () => fail(new Error('check failed in its worker'));
    worker.postMessage(request);
  });
}

export async function check(request: CheckRequest, signal: AbortSignal): Promise<ReviewEvent[]> {
  if (typeof Worker === 'undefined') return here(request);
  try {
    return await inWorker(request, signal);
  } catch (error) {
    if (signal.aborted) throw error;
    // Without its worker the check still runs, on this thread.
    logError('check worker unavailable', error);
    return here(request);
  }
}
