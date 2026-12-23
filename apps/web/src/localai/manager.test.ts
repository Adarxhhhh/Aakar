/** Setting up a local model: the download, its fallbacks, and what is remembered (section 10.11), with no real model. */
import { describe, expect, it, vi } from 'vitest';
import { LocalModelManager, SAVE_KEY, type Capabilities, type Deps } from './manager.ts';
import { modelOf } from './models.ts';
import { cancelled, RouteError, type Generator } from './route.ts';
import { loopbackBase } from './routes/server.ts';

const GOOD_CAPS: Capabilities = { webgpu: true, chrome: 'unavailable', memoryGB: 8 };

function generator(
  say: () => string = () => '{"ok": true, "word": "ready"}',
): Generator & { closed: number } {
  return {
    label: 'Fake model',
    closed: 0,
    generate: () => Promise.resolve(say()),
    close() {
      this.closed++;
    },
  };
}

/** Deps that touch nothing: storage is a map, and the model is whatever the test makes of it. */
function world(over: Partial<Deps> = {}) {
  const store = new Map<string, string>();
  const removed: string[] = [];
  const deps: Deps = {
    memory: { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => void store.set(key, value) },
    capabilities: async () => GOOD_CAPS,
    chromeAvailability: async () => 'unavailable',
    loadWebllm: async () => generator(),
    openChrome: async () => generator(),
    openServer: () => generator(),
    isDownloaded: async () => false,
    removeDownloaded: async (model) => void removed.push(model.id),
    estimate: async () => ({ usage: 0, quota: 100e9 }),
    persist: async () => true,
    online: () => true,
    now: (() => {
      let t = 0;
      return () => (t += 1000);
    })(),
    ...over,
  };
  return { deps, store, removed };
}

const states = (manager: LocalModelManager) => {
  const seen: string[] = [];
  manager.subscribe(() => seen.push(manager.snapshot().phase));
  return seen;
};

describe('downloading a model', () => {
  it('fetches nothing until it is asked to, and then shows progress, tests the model and is ready', async () => {
    const loads = vi.fn();
    const { deps } = world({
      loadWebllm: async (model, { onProgress }) => {
        loads(model.id);
        for (const fraction of [0.1, 0.5, 1]) onProgress(fraction);
        return generator();
      },
    });
    const manager = new LocalModelManager(deps);
    await manager.init();
    await manager.look();
    expect(manager.snapshot().phase).toBe('none');
    expect(loads).not.toHaveBeenCalled();

    const seen = states(manager);
    await manager.downloadWebllm('light');
    expect(loads).toHaveBeenCalledWith('Qwen3.5-2B-q4f16_1-MLC');
    const state = manager.snapshot();
    expect(state).toMatchObject({
      phase: 'ready',
      route: 'webllm',
      size: 'light',
      label: 'Fake model',
      failure: null,
    });
    expect(seen).toContain('downloading');
    expect(seen).toContain('testing');
    expect(await manager.model()).toBeDefined();
  });

  it('reports megabytes and an estimate of the time left as it goes', async () => {
    let report!: (fraction: number) => void;
    let finish!: () => void;
    const { deps } = world({
      loadWebllm: (_, { onProgress }) => {
        report = onProgress;
        return new Promise((resolve) => (finish = () => resolve(generator())));
      },
    });
    const manager = new LocalModelManager(deps);
    const running = manager.downloadWebllm('light');
    await vi.waitFor(() => expect(report).toBeDefined());
    for (const fraction of [0.05, 0.1, 0.2, 0.3]) report(fraction);
    const { doneMB, totalMB, secondsLeft, fraction } = manager.snapshot();
    expect(totalMB).toBe(modelOf('light').downloadMB);
    expect(doneMB).toBe(Math.round(0.3 * totalMB));
    expect(fraction).toBe(0.3);
    expect(secondsLeft).toBeGreaterThan(0);
    finish();
    await running;
  });

  it('pauses by stopping the load, keeps the choice, and carries on when resumed', async () => {
    const loads: AbortSignal[] = [];
    const { deps, store } = world({
      loadWebllm: (_, { signal }) => {
        loads.push(signal);
        if (loads.length > 1) return Promise.resolve(generator());
        return new Promise((_, reject) => signal.addEventListener('abort', () => reject(cancelled())));
      },
    });
    const manager = new LocalModelManager(deps);
    const first = manager.downloadWebllm('tiny');
    await vi.waitFor(() => expect(loads).toHaveLength(1));
    manager.pause();
    await first;
    expect(manager.snapshot()).toMatchObject({ phase: 'paused', size: 'tiny', route: 'webllm' });
    expect(JSON.parse(store.get(SAVE_KEY)!)).toMatchObject({ started: true, ready: false });
    await manager.resume();
    expect(manager.snapshot().phase).toBe('ready');
    expect(loads).toHaveLength(2);
  });

  it('carries on from where it stopped: the bar keeps its place while the stored files are looked over', async () => {
    let report!: (fraction: number) => void;
    let calls = 0;
    const first = world({
      loadWebllm: (_, { signal, onProgress }) => {
        calls++;
        report = onProgress;
        if (calls > 1)
          return new Promise((resolve) => signal.addEventListener('abort', () => resolve(generator())));
        return new Promise((_, reject) => signal.addEventListener('abort', () => reject(cancelled())));
      },
    });
    const manager = new LocalModelManager(first.deps);
    const running = manager.downloadWebllm('light');
    await vi.waitFor(() => expect(report).toBeDefined());
    for (const fraction of [0.1, 0.3, 0.45]) report(fraction);
    manager.pause();
    await running;
    expect(manager.snapshot()).toMatchObject({ phase: 'paused', fraction: 0.45 });

    // The next visit shows it where it stopped, too.
    const later = new LocalModelManager(world({ memory: first.deps.memory }).deps);
    await later.init();
    expect(later.snapshot()).toMatchObject({ phase: 'paused', size: 'light', fraction: 0.45 });

    const resumed = manager.resume();
    await vi.waitFor(() => expect(calls).toBe(2));
    expect(manager.snapshot()).toMatchObject({ phase: 'downloading', fraction: 0.45, checking: true });
    // The library goes through the stored files from nothing; the bar does not go back with it.
    for (const fraction of [0, 0.2, 0.44]) {
      report(fraction);
      expect(manager.snapshot()).toMatchObject({ fraction: 0.45, checking: true });
    }
    report(0.5);
    expect(manager.snapshot()).toMatchObject({ fraction: 0.5, checking: false });
    manager.pause();
    await resumed;
  });

  it('shows the real progress if the stored files turned out to be gone, and forgets how far it got on a cancel', async () => {
    let report!: (fraction: number) => void;
    let time = 0;
    const { deps, store } = world({
      now: () => time,
      loadWebllm: (_, { signal, onProgress }) => {
        report = onProgress;
        return new Promise((_, reject) => signal.addEventListener('abort', () => reject(cancelled())));
      },
    });
    const manager = new LocalModelManager(deps);
    const running = manager.downloadWebllm('light');
    await vi.waitFor(() => expect(report).toBeDefined());
    report(0.6);
    manager.pause();
    await running;
    const resumed = manager.resume();
    await vi.waitFor(() => expect(manager.snapshot().phase).toBe('downloading'));
    // Nothing was kept after all: after a few seconds the bar is the library's own count.
    time += 11_000;
    report(0.02);
    expect(manager.snapshot()).toMatchObject({ fraction: 0.02, checking: false });
    manager.cancel();
    await resumed;
    expect(JSON.parse(store.get(SAVE_KEY)!)).toMatchObject({ started: false, reached: 0 });
  });

  it('cancels by stopping the load, forgetting the choice and giving back what was stored', async () => {
    const { deps, store, removed } = world({
      loadWebllm: (_, { signal }) =>
        new Promise((_, reject) => signal.addEventListener('abort', () => reject(cancelled()))),
    });
    const manager = new LocalModelManager(deps);
    const running = manager.downloadWebllm('light');
    await vi.waitFor(() => expect(manager.snapshot().phase).toBe('downloading'));
    manager.cancel();
    await running;
    expect(manager.snapshot()).toMatchObject({ phase: 'none', route: null, size: null });
    expect(JSON.parse(store.get(SAVE_KEY)!)).toMatchObject({ route: null, started: false });
    expect(removed).toContain('Qwen3.5-2B-q4f16_1-MLC');
  });

  it('is not undone by an earlier run finishing late', async () => {
    const signals: AbortSignal[] = [];
    const { deps } = world({
      loadWebllm: (_, { signal }) => {
        signals.push(signal);
        if (signals.length === 2) return Promise.resolve(generator());
        return new Promise((_, reject) => signal.addEventListener('abort', () => reject(cancelled())));
      },
    });
    const manager = new LocalModelManager(deps);
    const first = manager.downloadWebllm('light');
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    await manager.downloadWebllm('tiny');
    await first;
    expect(manager.snapshot()).toMatchObject({ phase: 'ready', size: 'tiny' });
  });
});

describe('when the model cannot be had', () => {
  it('says there is no room, without starting, when the space left is less than the download', async () => {
    const load = vi.fn();
    const { deps } = world({ estimate: async () => ({ usage: 99e9, quota: 100e9 }), loadWebllm: load });
    const manager = new LocalModelManager(deps);
    await manager.downloadWebllm('standard');
    expect(manager.snapshot()).toMatchObject({
      phase: 'failed',
      failure: { kind: 'space', size: 'standard', estimated: true },
    });
    expect(load).not.toHaveBeenCalled();
  });

  it('lets the person try anyway when the browser only estimates that there is no room', async () => {
    const { deps } = world({ estimate: async () => ({ usage: 99e9, quota: 100e9 }) });
    const manager = new LocalModelManager(deps);
    await manager.downloadWebllm('light');
    expect(manager.snapshot().phase).toBe('failed');
    await manager.downloadWebllm('light', { anyway: true });
    expect(manager.snapshot().phase).toBe('ready');
  });

  it('says there is no room when the browser runs out of it partway', async () => {
    const full = Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError' });
    const { deps } = world({ loadWebllm: async () => Promise.reject(full) });
    const manager = new LocalModelManager(deps);
    await manager.downloadWebllm('light');
    expect(manager.snapshot().failure?.kind).toBe('space');
  });

  it('says it is offline, without starting, when nothing is stored yet', async () => {
    const load = vi.fn();
    const { deps } = world({ online: () => false, loadWebllm: load });
    const manager = new LocalModelManager(deps);
    await manager.downloadWebllm('light');
    expect(manager.snapshot().failure?.kind).toBe('offline');
    expect(load).not.toHaveBeenCalled();
  });

  it('goes on offline when everything is already stored', async () => {
    const { deps } = world({ online: () => false, isDownloaded: async () => true });
    const manager = new LocalModelManager(deps);
    await manager.downloadWebllm('light');
    expect(manager.snapshot().phase).toBe('ready');
  });

  it('names a failed download, and carries on when tried again', async () => {
    let calls = 0;
    const { deps } = world({
      loadWebllm: async () => {
        if (++calls === 1) throw new TypeError('Failed to fetch');
        return generator();
      },
    });
    const manager = new LocalModelManager(deps);
    await manager.downloadWebllm('light');
    expect(manager.snapshot()).toMatchObject({
      phase: 'failed',
      failure: { kind: 'network', size: 'light' },
    });
    await manager.resume();
    expect(manager.snapshot().phase).toBe('ready');
  });

  it('names an address the page refused, so that a person can see what to add', async () => {
    const { deps } = world({
      loadWebllm: async (_, { onBlocked }) => {
        onBlocked?.('https://eu.aws.cdn.hf.co/x');
        throw new TypeError('Failed to fetch');
      },
    });
    const manager = new LocalModelManager(deps);
    await manager.downloadWebllm('light');
    expect(manager.snapshot().failure).toMatchObject({ kind: 'blocked' });
    expect(manager.snapshot().failure?.detail).toContain('eu.aws.cdn.hf.co');
  });

  it('after a failed self-test, offers the next smaller size and remembers the failure', async () => {
    const { deps, store } = world({ loadWebllm: async () => generator(() => 'gibberish') });
    const manager = new LocalModelManager(deps);
    await manager.downloadWebllm('standard');
    expect(manager.snapshot().failure).toMatchObject({ kind: 'selftest', size: 'standard', next: 'light' });
    expect(JSON.parse(store.get(SAVE_KEY)!).failed).toEqual(['standard']);
    await manager.downloadWebllm('light');
    expect(manager.snapshot().failure).toMatchObject({ size: 'light', next: 'tiny' });
    // A later visit does not suggest a size that failed.
    expect(new LocalModelManager(world({ memory: deps.memory }).deps).suggested()).toBe('tiny');
  });

  it('after running out of graphics memory, offers the next smaller size', async () => {
    const { deps } = world({
      loadWebllm: async () => Promise.reject(new RouteError('memory', 'out of memory')),
    });
    const manager = new LocalModelManager(deps);
    await manager.downloadWebllm('light');
    expect(manager.snapshot().failure).toMatchObject({ kind: 'memory', next: 'tiny' });
  });

  it('closes a model that failed its test, and keeps nothing of it', async () => {
    const bad = generator(() => 'gibberish');
    const { deps } = world({ loadWebllm: async () => bad });
    const manager = new LocalModelManager(deps);
    await manager.downloadWebllm('tiny');
    expect(bad.closed).toBe(1);
    expect(manager.ready).toBe(false);
    await expect(manager.model()).rejects.toThrow();
  });

  it('can be dismissed, and the choices are shown again', async () => {
    const { deps } = world({ loadWebllm: async () => Promise.reject(new TypeError('Failed to fetch')) });
    const manager = new LocalModelManager(deps);
    await manager.downloadWebllm('light');
    manager.dismiss();
    expect(manager.snapshot()).toMatchObject({ phase: 'none', failure: null });
  });
});

describe("Chrome and a server of the person's own", () => {
  it("uses Chrome's model, with its progress, and needs nothing stored here", async () => {
    const { deps } = world({
      openChrome: async (onProgress) => {
        onProgress(0.4);
        return generator();
      },
    });
    const manager = new LocalModelManager(deps);
    await manager.useChrome();
    expect(manager.snapshot()).toMatchObject({ phase: 'ready', route: 'chrome', size: null });
    manager.pause();
    expect(manager.snapshot().phase).toBe('ready');
  });

  it('is told kindly when a server cannot be reached', async () => {
    const down = generator(() => {
      throw new RouteError('unreachable', 'nothing there');
    });
    const { deps } = world({ openServer: () => down });
    const manager = new LocalModelManager(deps);
    await manager.useServer('http://127.0.0.1:11434/v1', 'qwen3:4b');
    expect(manager.snapshot()).toMatchObject({ phase: 'failed', failure: { kind: 'selftest' } });
  });

  it('uses a server once it answers, and remembers it', async () => {
    const { deps, store } = world();
    const manager = new LocalModelManager(deps);
    await manager.useServer('http://127.0.0.1:11434/v1', 'qwen3:4b');
    expect(manager.snapshot()).toMatchObject({ phase: 'ready', route: 'server' });
    expect(JSON.parse(store.get(SAVE_KEY)!).server).toEqual({
      base: 'http://127.0.0.1:11434/v1',
      model: 'qwen3:4b',
    });
  });

  it('accepts only loopback addresses, and reads localhost as 127.0.0.1', () => {
    expect(loopbackBase('http://127.0.0.1:11434/v1/')).toBe('http://127.0.0.1:11434/v1');
    expect(loopbackBase('http://localhost:1234/v1')).toBe('http://127.0.0.1:1234/v1');
    for (const bad of [
      'https://example.com/v1',
      'http://192.168.1.5:11434/v1',
      'http://127.0.0.1.evil.com/v1',
      'http://user:pw@127.0.0.1/v1',
      'ftp://127.0.0.1/',
      'http://127.0.0.1:11434/v1?key=x',
      'not an address',
    ]) {
      expect(loopbackBase(bad), bad).toBeNull();
    }
  });
});

describe('later visits', () => {
  it('shows a model that is stored as ready, without loading it, and wakes it when it is wanted', async () => {
    const first = world();
    await new LocalModelManager(first.deps).downloadWebllm('light');
    const load = vi.fn(async () => generator());
    const { deps } = world({ memory: first.deps.memory, isDownloaded: async () => true, loadWebllm: load });
    const manager = new LocalModelManager(deps);
    await manager.init();
    expect(manager.snapshot()).toMatchObject({ phase: 'ready', route: 'webllm', size: 'light' });
    expect(load).not.toHaveBeenCalled();
    const seen = states(manager);
    await manager.model();
    expect(seen).toContain('waking');
    expect(manager.snapshot().phase).toBe('ready');
    expect(load).toHaveBeenCalledTimes(1);
    await manager.model();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('offers to resume, and fetches nothing, when the stored files are gone by the time it is woken', async () => {
    const first = world();
    await new LocalModelManager(first.deps).downloadWebllm('light');
    const load = vi.fn(async () => generator());
    const gone = world({ memory: first.deps.memory, isDownloaded: async () => false, loadWebllm: load });
    const manager = new LocalModelManager(gone.deps);
    await manager.init();
    await expect(manager.model()).rejects.toThrow();
    expect(manager.snapshot()).toMatchObject({ phase: 'paused', size: 'light' });
    expect(load).not.toHaveBeenCalled();
  });

  it('offers to resume a download that stopped midway, from the start of the next visit', async () => {
    const first = world({
      loadWebllm: (_, { signal }) =>
        new Promise((_, reject) => signal.addEventListener('abort', () => reject(cancelled()))),
    });
    const before = new LocalModelManager(first.deps);
    const running = before.downloadWebllm('light');
    await vi.waitFor(() => expect(before.snapshot().phase).toBe('downloading'));
    const next = new LocalModelManager(world({ memory: first.deps.memory }).deps);
    await next.init();
    expect(next.snapshot()).toMatchObject({ phase: 'paused', size: 'light' });
    before.pause();
    await running;
  });

  it('runs the small test again when asked, and says how it went', async () => {
    let answer = '{"ok": true, "word": "ready"}';
    const { deps } = world({ loadWebllm: async () => generator(() => answer) });
    const manager = new LocalModelManager(deps);
    await manager.downloadWebllm('light');
    expect(await manager.test()).toBe(true);
    answer = 'broken';
    expect(await manager.test()).toBe(false);
    expect(manager.snapshot().tested).toBe('bad');
  });

  it('reads a damaged memory as nothing set up', async () => {
    const { deps, store } = world();
    store.set(SAVE_KEY, '{"route": 5, "size": "huge", "failed": "x"');
    const manager = new LocalModelManager(deps);
    await manager.init();
    expect(manager.snapshot().phase).toBe('none');
  });

  it('removes every size from storage, lets go of the model and forgets it', async () => {
    const live = generator();
    const { deps, removed, store } = world({ loadWebllm: async () => live });
    const manager = new LocalModelManager(deps);
    await manager.downloadWebllm('light');
    await manager.remove();
    expect(live.closed).toBe(1);
    expect(removed.sort()).toEqual(
      ['Qwen3.5-2B-q4f16_1-MLC', 'Qwen3.5-4B-q4f16_1-MLC', 'gemma3-1b-it-q4f16_1-MLC'].sort(),
    );
    expect(manager.snapshot().phase).toBe('none');
    expect(JSON.parse(store.get(SAVE_KEY)!)).toMatchObject({ route: null, ready: false });
  });

  it('asks the browser to keep the download only when told to, and says what it answered', async () => {
    const persist = vi.fn(async () => true);
    const { deps } = world({ persist });
    const manager = new LocalModelManager(deps);
    await manager.downloadWebllm('light');
    expect(persist).not.toHaveBeenCalled();
    await manager.keep();
    expect(manager.snapshot().kept).toBe(true);
  });

  it('loads the model again once after the device was lost', async () => {
    let loads = 0;
    const { deps } = world({
      isDownloaded: async () => true,
      loadWebllm: async () => (loads++, generator()),
    });
    const manager = new LocalModelManager(deps);
    await manager.downloadWebllm('light');
    await manager.reload();
    expect(loads).toBe(2);
  });
});
