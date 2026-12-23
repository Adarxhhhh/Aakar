/**
 * The in-browser route (section 10.11): a small open model run by WebLLM on WebGPU inside a worker. The first load
 * downloads it into the browser's own storage, from the hosts in `data/local-models.json` and at the revisions pinned
 * there; later loads read it from storage. Nothing here runs until the person presses Download or asks for feedback.
 */
import type { InitProgressReport, MLCEngineInterface, ModelRecord } from '@mlc-ai/web-llm';
import { trustedUrl } from '../../check/trusted.ts';
import { libraryRecord, type LocalModel } from '../models.ts';
import { cancelled, classify, reasonOf, RouteError, type Ask, type Generator } from '../route.ts';
import workerUrl from './webllmWorker.ts?worker&url';

interface Gpu {
  requestAdapter(): Promise<object | null>;
}

/** Whether this browser has WebGPU and a graphics adapter to use it with. */
export async function webgpuUsable(): Promise<boolean> {
  try {
    const gpu = (navigator as Navigator & { gpu?: Gpu }).gpu;
    return gpu !== undefined && (await gpu.requestAdapter()) !== null;
  } catch {
    return false;
  }
}

/** The library is large, so it is fetched only when a model is about to be loaded or removed. */
const library = () => import('@mlc-ai/web-llm');

async function appConfigOf(model: LocalModel) {
  const { prebuiltAppConfig } = await library();
  const own = prebuiltAppConfig.model_list.find((one) => one.model_id === model.id);
  if (!own) throw new RouteError('other', `The library has no model called ${model.id}.`);
  return { model_list: [libraryRecord(model, own) as ModelRecord], cacheBackend: 'cache' as const };
}

/** Whether the model's files are all in the browser's storage. */
export async function isDownloaded(model: LocalModel): Promise<boolean> {
  try {
    const { hasModelInCache } = await library();
    return await hasModelInCache(model.id, await appConfigOf(model));
  } catch {
    return false;
  }
}

/** Takes the model's files out of the browser's storage, whether or not they were all there. */
export async function removeDownloaded(model: LocalModel): Promise<void> {
  const { deleteModelAllInfoInCache } = await library();
  await deleteModelAllInfoInCache(model.id, await appConfigOf(model));
}

export interface Loading {
  /** From 0 to 1, as far as the library knows. */
  onProgress: (fraction: number) => void;
  /** Called with an address the page's policy refused. */
  onBlocked?: (address: string) => void;
  signal: AbortSignal;
}

/**
 * Loads the model, fetching what is not stored yet. Pausing or cancelling is stopping the worker: what had been
 * stored stays, and the next load carries on from it.
 */
export async function loadWebllm(
  model: LocalModel,
  { onProgress, onBlocked, signal }: Loading,
): Promise<Generator> {
  if (signal.aborted) throw cancelled();
  const { CreateWebWorkerMLCEngine } = await library();
  const appConfig = await appConfigOf(model);
  // A pause or cancel that came while the library and its settings were loading had nothing listening yet, and an
  // abort is not announced twice: without this look the worker would start and the download carry on unstopped.
  if (signal.aborted) throw cancelled();
  const worker = new Worker(trustedUrl('aakar-model', workerUrl), { type: 'module' });
  worker.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
    const blocked = (data as { aakarBlocked?: unknown } | null)?.aakarBlocked;
    if (typeof blocked === 'string') onBlocked?.(blocked);
  });
  const stop = () => worker.terminate();
  let engine: MLCEngineInterface;
  try {
    engine = await new Promise<MLCEngineInterface>((resolve, reject) => {
      const cancel = () => {
        stop();
        reject(cancelled());
      };
      signal.addEventListener('abort', cancel, { once: true });
      worker.onerror = () => {
        stop();
        reject(new RouteError('other', 'The model could not be started.'));
      };
      CreateWebWorkerMLCEngine(worker, model.id, {
        appConfig,
        initProgressCallback: ({ progress }: InitProgressReport) =>
          onProgress(Math.min(1, Math.max(0, progress))),
      }).then(resolve, reject);
    });
  } catch (error) {
    stop();
    if (signal.aborted) throw cancelled();
    throw error instanceof RouteError ? error : new RouteError(classify(error), reasonOf(error));
  }
  return {
    label: model.label,
    async generate({ system, user, schema, maxTokens, signal: asked }: Ask) {
      const stopGenerating = () => void engine.interruptGenerate();
      asked.addEventListener('abort', stopGenerating, { once: true });
      try {
        const ask = (constrained: boolean) =>
          engine.chat.completions.create({
            messages: [
              { role: 'system', content: system },
              { role: 'user', content: user },
            ],
            temperature: 0.2,
            max_tokens: maxTokens,
            stream: false,
            ...(constrained
              ? { response_format: { type: 'json_object', schema: JSON.stringify(schema) } }
              : {}),
            // Qwen3-family models think aloud unless told not to; the others ignore this.
            ...(model.thinking ? { extra_body: { enable_thinking: false } } : {}),
          });
        // The runtime's grammar can fail to start for a schema it dislikes. The question is then asked without it:
        // the prompt gives the shape, and the reply is read and checked as any other is.
        const result = await ask(true).catch((error: unknown) => {
          if (asked.aborted || !/grammar/i.test(String(error))) throw error;
          return ask(false);
        });
        if (asked.aborted) throw cancelled();
        return result.choices[0]?.message.content ?? '';
      } catch (error) {
        if (asked.aborted) throw cancelled();
        throw new RouteError(classify(error), reasonOf(error));
      } finally {
        asked.removeEventListener('abort', stopGenerating);
      }
    },
    close() {
      void engine.unload().catch(() => undefined);
      stop();
    },
  };
}
