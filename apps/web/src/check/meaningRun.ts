/** Asks the meaning worker how near the board's wording is to what a problem expects (section 10.6). */
import { logError } from '../shared/logger.ts';
import type { Meaning, VectorFile } from './meaning.ts';
import type { MeaningRequest, MeaningResponse } from './meaningWorker.ts';
import { trustedUrl } from './trusted.ts';
import workerUrl from './meaningWorker.ts?worker&url';

/** Loading the model the first time is the slow part; past this it is not coming. */
const PATIENCE = 30_000;
/** The model is let go of when nothing has asked for it for this long. */
const IDLE = 5 * 60_000;

let worker: Worker | undefined;
let idle: ReturnType<typeof setTimeout> | undefined;

function stop(): void {
  clearTimeout(idle);
  worker?.terminate();
  worker = undefined;
}

/**
 * How near each item is to each piece of text, or `null` where the judge could not run: no worker, no model
 * files, or too slow. The check then goes on with the words alone and says so.
 */
export async function judgeMeaning(
  texts: readonly string[],
  items: VectorFile['items'],
  signal: AbortSignal,
): Promise<Meaning | null> {
  if (typeof Worker === 'undefined') return null;
  clearTimeout(idle);
  try {
    return await new Promise<Meaning | null>((resolve, reject) => {
      worker ??= new Worker(trustedUrl('aakar-meaning', workerUrl), { type: 'module' });
      const mine = worker;
      const done = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
        mine.onmessage = null;
        mine.onerror = null;
      };
      const cancel = () => {
        done();
        stop();
        reject(new DOMException('cancelled', 'AbortError'));
      };
      const timer = setTimeout(() => {
        done();
        stop();
        resolve(null);
      }, PATIENCE);
      signal.addEventListener('abort', cancel);
      mine.onmessage = ({ data }: MessageEvent<MeaningResponse>) => {
        done();
        if ('error' in data) {
          logError('meaning not judged', new Error(data.error));
          resolve(null);
        } else resolve(data.meaning);
      };
      mine.onerror = () => {
        done();
        stop();
        logError('meaning worker failed', new Error('worker error'));
        resolve(null);
      };
      mine.postMessage({ texts: [...texts], items, base: document.baseURI } satisfies MeaningRequest);
    });
  } catch (error) {
    if (signal.aborted) throw error;
    logError('meaning not judged', error);
    return null;
  } finally {
    if (worker) idle = setTimeout(stop, IDLE);
  }
}
