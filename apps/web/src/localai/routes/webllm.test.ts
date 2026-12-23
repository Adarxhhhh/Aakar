/** Loading the in-browser model: what a pause or cancel does when it comes early. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { modelOf } from '../models.ts';

const light = modelOf('light');
const { create } = vi.hoisted(() => ({ create: vi.fn(() => new Promise<never>(() => {})) }));

// The real library is large and wants a GPU; only what the loader reads from it is given.
vi.mock('@mlc-ai/web-llm', async () => ({
  prebuiltAppConfig: { model_list: [{ model_id: (await import('../models.ts')).modelOf('light').id }] },
  CreateWebWorkerMLCEngine: create,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  create.mockClear();
});

/** A worker that only counts how often it is made and stopped. */
function stubWorker() {
  const made: { terminated: boolean }[] = [];
  class StubWorker {
    terminated = false;
    onerror: unknown = null;
    constructor() {
      made.push(this);
    }
    addEventListener() {}
    terminate() {
      this.terminated = true;
    }
  }
  vi.stubGlobal('Worker', StubWorker);
  // No policy for trusted scripts here, so the address is used as it is.
  vi.stubGlobal('window', {});
  return made;
}

describe('loading the model', () => {
  it('stops at once when it was paused before the library had finished loading', async () => {
    const workers = stubWorker();
    const { loadWebllm } = await import('./webllm.ts');
    const run = new AbortController();
    const loading = loadWebllm(light, { onProgress: () => {}, signal: run.signal });
    // The pause lands while the library and its settings are still being read, with nothing listening yet.
    run.abort();
    await expect(loading).rejects.toThrow('cancelled');
    expect(workers).toHaveLength(0);
    expect(create).not.toHaveBeenCalled();
  });

  it('stops at once when it was paused before it began', async () => {
    const workers = stubWorker();
    const { loadWebllm } = await import('./webllm.ts');
    const run = new AbortController();
    run.abort();
    await expect(loadWebllm(light, { onProgress: () => {}, signal: run.signal })).rejects.toThrow(
      'cancelled',
    );
    expect(workers).toHaveLength(0);
  });

  it('stops the worker when it is paused once the download is under way', async () => {
    const workers = stubWorker();
    const { loadWebllm } = await import('./webllm.ts');
    const run = new AbortController();
    const loading = loadWebllm(light, { onProgress: () => {}, signal: run.signal });
    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    run.abort();
    await expect(loading).rejects.toThrow('cancelled');
    expect(workers).toHaveLength(1);
    expect(workers[0]!.terminated).toBe(true);
  });
});
