/**
 * Setting up and keeping a local model (section 10.11): what can run here, the download with its progress, pausing
 * and cancelling it, the self-test, waking the model on later visits, and removing it. One model at a time, shared by
 * every screen through a small store. Nothing is fetched until `start` is called from a button.
 */
import { z } from 'zod';
import { firstObject } from './reply.ts';
import {
  CHROME_LABEL,
  cancelled,
  classify,
  reasonOf,
  RouteError,
  isCancel,
  ROUTES,
  type FailureKind,
  type Generator,
  type RouteId,
} from './route.ts';
import {
  LOCAL_MODELS,
  modelOf,
  nextSmaller,
  SIZES,
  suggestSize,
  type LocalModel,
  type Size,
} from './models.ts';

export const PHASES = ['none', 'downloading', 'paused', 'testing', 'ready', 'waking', 'failed'] as const;
export type Phase = (typeof PHASES)[number];

export type ChromeAvailability = 'unavailable' | 'downloadable' | 'downloading' | 'available';

/** What this device can run, found out when a person first looks at the choices. */
export interface Capabilities {
  webgpu: boolean;
  chrome: ChromeAvailability;
  /** From `navigator.deviceMemory`, where the browser says. */
  memoryGB?: number;
}

export interface Failure {
  kind: FailureKind;
  /** The size that failed, where one did. */
  size?: Size;
  /** The next smaller size to offer after a failed self-test or a lack of memory. */
  next?: Size | null;
  /** A short technical reason, for a person to read if they want to. Never any board content. */
  detail?: string;
  /** The room left was worked out from what the browser says, which may be too careful: the person may try anyway. */
  estimated?: boolean;
}

export interface LocalState {
  phase: Phase;
  route: RouteId | null;
  size: Size | null;
  fraction: number;
  doneMB: number;
  totalMB: number;
  secondsLeft: number | null;
  /**
   * A download carried on from what is stored is looking over those files first, which goes by quickly. The bar
   * stays where it stopped, and says so, rather than starting again from nothing.
   */
  checking: boolean;
  failure: Failure | null;
  /** The model's name for the person, once it is set up. */
  label: string | null;
  /** Whether the browser has agreed to keep the download. `null` until asked. */
  kept: boolean | null;
  /** The outcome of the last test the person asked for. */
  tested: 'ok' | 'bad' | null;
  capabilities: Capabilities | null;
}

const NONE: LocalState = {
  phase: 'none',
  route: null,
  size: null,
  fraction: 0,
  doneMB: 0,
  totalMB: 0,
  secondsLeft: null,
  checking: false,
  failure: null,
  label: null,
  kept: null,
  tested: null,
  capabilities: null,
};

/** What is remembered between visits. Nothing of it is a secret, and none of it is board content. */
const savedSchema = z.object({
  route: z.enum(ROUTES).nullable().catch(null),
  size: z.enum(SIZES).nullable().catch(null),
  server: z
    .object({ base: z.string().max(200), model: z.string().max(200) })
    .nullable()
    .catch(null),
  /** The model finished loading and passed its self-test. */
  ready: z.boolean().catch(false),
  /** A download was begun and not finished. */
  started: z.boolean().catch(false),
  /** How far that download had got, from 0 to 1, so that carrying on does not look like starting again. */
  reached: z.number().min(0).max(1).catch(0),
  failed: z.array(z.enum(SIZES)).catch([]),
});
type Saved = z.infer<typeof savedSchema>;
export const SAVE_KEY = 'aakar.localModel';

interface Memory {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface Deps {
  memory: Memory;
  capabilities(): Promise<Capabilities>;
  loadWebllm(
    model: LocalModel,
    loading: {
      onProgress(fraction: number): void;
      onBlocked?(address: string): void;
      signal: AbortSignal;
    },
  ): Promise<Generator>;
  /** Makes Chrome's model ready (it downloads it if need be) and gives a generator over it. */
  openChrome(onProgress: (fraction: number) => void, signal: AbortSignal): Promise<Generator>;
  openServer(base: string, model: string): Generator;
  isDownloaded(model: LocalModel): Promise<boolean>;
  removeDownloaded(model: LocalModel): Promise<void>;
  estimate(): Promise<{ usage?: number; quota?: number }>;
  persist(): Promise<boolean>;
  chromeAvailability(): Promise<ChromeAvailability>;
  online(): boolean;
  now(): number;
}

/** The model is let go of when nothing has asked for it for this long, and woken from storage when it is next wanted. */
export const IDLE_MS = 10 * 60_000;
/** The longest a resumed download is shown as looking over what it has, when the library has not caught up. */
export const CHECKING_SECONDS = 10;

const SELF_SCHEMA = {
  type: 'object',
  properties: { ok: { type: 'boolean' }, word: { type: 'string' } },
  required: ['ok', 'word'],
};

export class LocalModelManager {
  private state: LocalState = NONE;
  private readonly listeners = new Set<() => void>();
  private saved: Saved;
  private generator: Generator | null = null;
  private waking: Promise<Generator> | null = null;
  private run: AbortController | null = null;
  private why: 'pause' | 'cancel' | null = null;
  private idle: ReturnType<typeof setTimeout> | undefined;
  private started = false;
  /** The last route and size set up, kept in memory so that a cancelled setup starts again from the same choice. */
  private last: { route: RouteId | null; size: Size | null } = { route: null, size: null };

  constructor(private readonly deps: Deps) {
    this.saved = this.read();
  }

  // The store, for `useSyncExternalStore`.
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  readonly snapshot = (): LocalState => this.state;

  private set(patch: Partial<LocalState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  private read(): Saved {
    try {
      return savedSchema.parse(JSON.parse(this.deps.memory.getItem(SAVE_KEY) ?? '{}'));
    } catch {
      return savedSchema.parse({});
    }
  }

  private save(patch: Partial<Saved>): void {
    this.saved = { ...this.saved, ...patch };
    try {
      this.deps.memory.setItem(SAVE_KEY, JSON.stringify(this.saved));
    } catch {
      // Not remembered: the model is then set up again next time, and nothing else depends on it.
    }
  }

  /** Sizes that failed their self-test on this device. */
  get failedSizes(): readonly Size[] {
    return this.saved.failed;
  }

  /** What was last chosen in this visit, if anything. */
  get lastChoice(): { route: RouteId | null; size: Size | null } {
    return this.last;
  }

  /** The server address and model last used. */
  get server(): Saved['server'] {
    return this.saved.server;
  }

  /**
   * What is remembered. The stored files are not looked at here, as that would load the library for a model that may
   * not be wanted this visit; they are looked at when the model is woken, and nothing is fetched then without a click.
   */
  async init(): Promise<void> {
    if (this.started) return;
    this.started = true;
    const { route, size, server, ready, started } = this.saved;
    if (route === 'webllm' && size) {
      const model = modelOf(size);
      if (ready)
        return this.set({ phase: 'ready', route, size, label: model.label, totalMB: model.downloadMB });
      // A download stopped midway: what is stored is carried on from when the person presses Resume.
      if (started) {
        const { reached } = this.saved;
        return this.set({
          phase: 'paused',
          route,
          size,
          totalMB: model.downloadMB,
          fraction: reached,
          doneMB: Math.round(reached * model.downloadMB),
        });
      }
    } else if (route === 'chrome' && ready) {
      if ((await this.deps.chromeAvailability()) === 'available') {
        return this.set({ phase: 'ready', route, label: CHROME_LABEL });
      }
      this.save({ ready: false });
    } else if (route === 'server' && ready && server) {
      return this.set({ phase: 'ready', route, label: server.model });
    }
  }

  /** Looks at what this device can run. Called when the choices are first shown. */
  async look(): Promise<Capabilities> {
    const found = await this.deps.capabilities();
    this.set({ capabilities: found });
    return found;
  }

  /** The size suggested for this device, never one that already failed on it. */
  suggested(): Size {
    return suggestSize(this.state.capabilities?.memoryGB, this.saved.failed);
  }

  // ---- Starting ----

  private begin(route: RouteId, size: Size | null, total: number, floor = 0): AbortController {
    this.run?.abort();
    const run = new AbortController();
    this.run = run;
    this.why = null;
    this.last = { route, size };
    this.set({
      phase: 'downloading',
      route,
      size,
      fraction: floor,
      doneMB: Math.round(floor * total),
      totalMB: total,
      secondsLeft: null,
      checking: floor > 0,
      failure: null,
      label: null,
    });
    return run;
  }

  /** The in-browser route: downloads the size chosen, or carries on from what is stored. From the Download button. */
  async downloadWebllm(size: Size, { anyway = false } = {}): Promise<void> {
    const model = modelOf(size);
    if (!this.deps.online() && !(await this.deps.isDownloaded(model))) {
      return this.fail({ kind: 'offline', size });
    }
    const { usage, quota } = await this.deps.estimate();
    if (!anyway && quota !== undefined && usage !== undefined && quota - usage < model.downloadMB * 1.1e6) {
      // Browsers report what they will allow with care, so this is told with a way to try anyway.
      return this.fail({ kind: 'space', size, estimated: true });
    }
    // Carrying on from the same size: the bar starts where it stopped, not at nothing.
    const floor = this.saved.started && this.saved.size === size ? this.saved.reached : 0;
    const run = this.begin('webllm', size, model.downloadMB, floor);
    this.save({ route: 'webllm', size, started: true, ready: false, reached: floor });
    await this.load(model, run, floor);
  }

  private async load(model: LocalModel, run: AbortController, floor = 0): Promise<void> {
    const began = this.deps.now();
    let from: number | undefined;
    let blocked: string | undefined;
    try {
      const generator = await this.deps.loadWebllm(model, {
        signal: run.signal,
        onBlocked: (address) => (blocked = address),
        onProgress: (reported) => {
          if (run.signal.aborted) return;
          const seconds = (this.deps.now() - began) / 1000;
          // The library counts the files already stored as it goes through them, from nothing. Until it has caught
          // up with where the download had got (or for a few seconds, if the files turn out to be gone), the bar
          // stays there.
          const checking = reported < floor && seconds < CHECKING_SECONDS;
          const fraction = checking ? floor : reported;
          from ??= checking ? undefined : fraction;
          const gained = from === undefined ? 0 : fraction - from;
          if (Math.abs(fraction - this.saved.reached) >= 0.02 || fraction === 1)
            this.save({ reached: fraction });
          this.set({
            fraction,
            checking,
            doneMB: Math.round(fraction * model.downloadMB),
            secondsLeft:
              gained > 0.01 && seconds > 3 ? Math.round((seconds * (1 - fraction)) / gained) : null,
          });
        },
      });
      if (run.signal.aborted) {
        generator.close();
        throw cancelled();
      }
      await this.selfTest(generator, run, model.size);
    } catch (error) {
      this.stopped(error, run, model.size, blocked);
    }
  }

  /** Chrome's own model: Chrome fetches and keeps it, and its progress is passed on. From the Download or Use button. */
  async useChrome(): Promise<void> {
    const run = this.begin('chrome', null, 0);
    this.save({ route: 'chrome', size: null, ready: false, started: false });
    try {
      const generator = await this.deps.openChrome((fraction) => {
        if (!run.signal.aborted) this.set({ fraction });
      }, run.signal);
      await this.selfTest(generator, run, undefined);
    } catch (error) {
      this.stopped(error, run, undefined);
    }
  }

  /** The person's own server: nothing is downloaded, so it is set up as soon as it answers. */
  async useServer(base: string, model: string): Promise<void> {
    const run = this.begin('server', null, 0);
    this.save({ route: 'server', size: null, server: { base, model }, ready: false, started: false });
    try {
      await this.selfTest(this.deps.openServer(base, model), run, undefined);
    } catch (error) {
      this.stopped(error, run, undefined);
    }
  }

  /** A short prompt and a tiny JSON task. Throws if the model does not do them. */
  private async ask(generator: Generator, signal: AbortSignal): Promise<void> {
    const said = await generator.generate({
      system: 'You answer with one JSON object and nothing else.',
      user: 'Return {"ok": true, "word": "ready"}.',
      schema: SELF_SCHEMA,
      maxTokens: 40,
      signal,
    });
    const object = firstObject(said) as { ok?: unknown } | undefined;
    if (object?.ok !== true) throw new Error('The model did not answer the small test.');
  }

  /** Runs the small test again, for the Test button. */
  async test(): Promise<boolean> {
    this.set({ tested: null });
    try {
      await this.ask(await this.model(), new AbortController().signal);
      this.set({ tested: 'ok' });
    } catch {
      this.set({ tested: 'bad' });
    }
    return this.state.tested === 'ok';
  }

  private async selfTest(generator: Generator, run: AbortController, size: Size | undefined): Promise<void> {
    this.set({ phase: 'testing', fraction: 1, checking: false });
    try {
      await this.ask(generator, run.signal);
    } catch (error) {
      generator.close();
      if (isCancel(error) || run.signal.aborted) throw error;
      throw Object.assign(new Error(reasonOf(error)), {
        selfTest: true,
        kind: classify(error),
        size,
      });
    }
    if (run.signal.aborted) {
      generator.close();
      throw cancelled();
    }
    this.generator = generator;
    this.touch();
    this.save({ ready: true, started: false, reached: 0 });
    this.set({ phase: 'ready', label: generator.label, failure: null, secondsLeft: null });
  }

  /** What follows a run that did not end in a model: a pause, a cancel, or a failure the person is told of. */
  private stopped(error: unknown, run: AbortController, size: Size | undefined, blocked?: string): void {
    // A run that was put aside by a newer one says nothing more.
    if (run !== this.run) return;
    if (isCancel(error)) {
      if (this.why === 'pause') return this.set({ phase: 'paused', secondsLeft: null, checking: false });
      return this.set({ ...NONE, capabilities: this.state.capabilities, kept: this.state.kept });
    }
    const flagged = error as { selfTest?: boolean; kind?: FailureKind };
    const kind = ((): FailureKind => {
      if (blocked) return 'blocked';
      if (flagged.kind && flagged.selfTest) return 'selftest';
      return classify(error);
    })();
    // A model that would not start, or ran out of memory, is not offered again on this device.
    const sizeFailed = size && (flagged.selfTest || kind === 'memory' || kind === 'gpu');
    if (sizeFailed) this.save({ failed: [...new Set([...this.saved.failed, size])] });
    this.fail({
      kind,
      ...(size ? { size, next: sizeFailed ? nextSmaller(size, this.saved.failed) : null } : {}),
      detail: blocked ? `The page's policy refused ${blocked}.` : reasonOf(error).slice(0, 200),
    });
  }

  private fail(failure: Failure): void {
    this.set({ phase: 'failed', failure, secondsLeft: null, checking: false });
  }

  // ---- Controls ----

  /** Stops the download and keeps what was stored, so that Resume carries on. Only the in-browser route can. */
  pause(): void {
    if (this.state.phase !== 'downloading' || this.state.route !== 'webllm') return;
    this.why = 'pause';
    this.run?.abort();
  }

  /** Carries on from what is stored. */
  resume(): Promise<void> {
    const { route, size } = this.state;
    if (route === 'webllm' && size) return this.downloadWebllm(size);
    const { server } = this.saved;
    if (route === 'server' && server) return this.useServer(server.base, server.model);
    return route === 'chrome' ? this.useChrome() : Promise.resolve();
  }

  /** Stops and forgets this setup, and gives back what was stored for it. */
  cancel(): void {
    const { phase, size } = this.state;
    if (phase === 'downloading' || phase === 'testing') {
      this.why = 'cancel';
      this.run?.abort();
    } else {
      this.set({ ...NONE, capabilities: this.state.capabilities, kept: this.state.kept });
    }
    this.save({ route: null, size: null, ready: false, started: false, reached: 0 });
    if (size) void this.deps.removeDownloaded(modelOf(size)).catch(() => undefined);
  }

  /** Takes the downloaded model out of storage, and lets go of it. */
  async remove(): Promise<void> {
    this.run?.abort();
    this.release();
    // Every size, so that none is left behind by an earlier choice.
    await Promise.all(LOCAL_MODELS.map((model) => this.deps.removeDownloaded(model).catch(() => undefined)));
    this.save({ route: null, size: null, ready: false, started: false, reached: 0 });
    this.set({ ...NONE, capabilities: this.state.capabilities });
  }

  /** Asks the browser to keep the download, so that it is not cleared when space runs low. From a button. */
  async keep(): Promise<void> {
    this.set({ kept: await this.deps.persist().catch(() => false) });
  }

  /** Forgets a failure and goes back to the choices. */
  dismiss(): void {
    if (this.state.phase === 'failed') this.set({ phase: 'none', failure: null });
  }

  // ---- Use ----

  get ready(): boolean {
    return this.state.phase === 'ready' || this.state.phase === 'waking';
  }

  private touch(): void {
    clearTimeout(this.idle);
    this.idle = setTimeout(() => this.release(), IDLE_MS);
  }

  /** Lets go of the model's memory; it is woken from storage the next time it is wanted. */
  private release(): void {
    clearTimeout(this.idle);
    this.generator?.close();
    this.generator = null;
  }

  /** The loaded model, waking it from storage if it was let go of. Throws if there is none or it cannot start. */
  async model(): Promise<Generator> {
    if (this.generator) {
      this.touch();
      return this.generator;
    }
    if (this.waking) return this.waking;
    const { route, size } = this.state;
    if (this.state.phase !== 'ready' || !route) throw new Error('No local model is set up.');
    this.set({ phase: 'waking' });
    const run = new AbortController();
    this.waking = (async () => {
      try {
        let made: Generator;
        if (route === 'webllm' && size) {
          // Waking is reading from storage. If the files are not all there, nothing is fetched until Resume is pressed.
          if (!(await this.deps.isDownloaded(modelOf(size)))) {
            this.save({ ready: false, started: true });
            this.set({ phase: 'paused', totalMB: modelOf(size).downloadMB });
            throw new RouteError('network', 'The downloaded model is no longer in storage.');
          }
          made = await this.deps.loadWebllm(modelOf(size), {
            onProgress: () => undefined,
            signal: run.signal,
          });
        } else if (route === 'chrome') made = await this.deps.openChrome(() => undefined, run.signal);
        else made = this.deps.openServer(this.saved.server?.base ?? '', this.saved.server?.model ?? '');
        this.generator = made;
        this.touch();
        this.set({ phase: 'ready' });
        return made;
      } catch (error) {
        if (this.state.phase === 'waking') this.set({ phase: 'ready' });
        throw error;
      } finally {
        this.waking = null;
      }
    })();
    return this.waking;
  }

  /** After the device was lost: lets go and loads again, once. */
  async reload(): Promise<Generator> {
    this.release();
    return this.model();
  }
}
