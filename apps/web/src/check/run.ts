/** Starts the check's worker, and does without one where there is none to be had. */
import type { ReviewEvent } from '../review/events.ts';
import { logError } from '../shared/logger.ts';
import { corpusOf } from './corpus.ts';
import { frameworkOf } from '../interview/frameworks.ts';
import { judgeMeaning } from './meaningRun.ts';
import { meaningUnits, type Meaning, type VectorFile } from './meaning.ts';
import { trustedUrl } from './trusted.ts';
import type { CheckRequest } from './worker.ts';
import workerUrl from './worker.ts?worker&url';

/** Far longer than any board takes; past it something is wrong. */
const PATIENCE = 30_000;

const here = async ({ input, checks, meaning }: CheckRequest) =>
  (await import('./builtin.ts')).runCheck(input, checks, meaning);

function inWorker(request: CheckRequest, signal: AbortSignal): Promise<ReviewEvent[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(trustedUrl('aakar-check', workerUrl), { type: 'module' });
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

/** What is asked of the check: the board, the problem's list, and where there is one, its vectors. */
export interface CheckInput extends Omit<CheckRequest, 'meaning'> {
  vectors?: VectorFile['items'];
}

/**
 * The words are matched in one thread and the meaning in another. The meaning is only asked for where the
 * problem has a list and vectors; if it cannot be had, the check goes on with the words and says so.
 */
export async function check(
  { vectors, ...request }: CheckInput,
  signal: AbortSignal,
): Promise<ReviewEvent[]> {
  let meaning: Meaning | null | undefined;
  if (request.checks && vectors) {
    const units = meaningUnits(corpusOf(request.input, frameworkOf(request.input.framework.id)));
    meaning = await judgeMeaning(
      units.map((unit) => unit.text),
      vectors,
      signal,
    );
  }
  return run({ ...request, meaning }, signal);
}

async function run(request: CheckRequest, signal: AbortSignal): Promise<ReviewEvent[]> {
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
