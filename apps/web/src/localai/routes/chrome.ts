/**
 * Chrome's built-in AI (`LanguageModel`, the Prompt API), section 10.11. Chrome downloads and keeps the model once
 * for every site, so there is nothing here to cache or remove. It is called from the page itself, never a worker, and a
 * session can only be made from a click, so `open` is called from the Use or Download button.
 */
import { CHROME_LABEL, cancelled, classify, RouteError, type Ask, type Generator } from '../route.ts';

type Availability = 'unavailable' | 'downloadable' | 'downloading' | 'available';

interface Session {
  prompt(text: string, options?: { responseConstraint?: object; signal?: AbortSignal }): Promise<string>;
  destroy(): void;
}

interface CreateOptions {
  initialPrompts?: { role: 'system'; content: string }[];
  expectedInputs?: { type: 'text'; languages: string[] }[];
  expectedOutputs?: { type: 'text'; languages: string[] }[];
  temperature?: number;
  topK?: number;
  signal?: AbortSignal;
  monitor?: (monitor: EventTarget) => void;
}

interface LanguageModelApi {
  availability(options?: Pick<CreateOptions, 'expectedInputs' | 'expectedOutputs'>): Promise<Availability>;
  create(options?: CreateOptions): Promise<Session>;
}

const api = (): LanguageModelApi | undefined =>
  (globalThis as { LanguageModel?: LanguageModelApi }).LanguageModel;

/** English in and out: the prompts are English, and Chrome says which languages it can answer in. */
const LANGUAGES = {
  expectedInputs: [{ type: 'text' as const, languages: ['en'] }],
  expectedOutputs: [{ type: 'text' as const, languages: ['en'] }],
};

/** What Chrome says of its own model, or `unavailable` where there is no such thing. */
export async function chromeAvailability(): Promise<Availability> {
  try {
    return (await api()?.availability(LANGUAGES)) ?? 'unavailable';
  } catch {
    return 'unavailable';
  }
}

/** Offered only when Chrome says the model can be used or fetched. */
export const chromeUsable = (found: Availability): boolean => found !== 'unavailable';

/**
 * Makes a session and so, if need be, has Chrome download its model. The progress is a fraction from 0 to 1.
 * Throws if cancelled or if Chrome refuses.
 */
export async function openChrome(
  system: string,
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
): Promise<Session> {
  const model = api();
  if (!model) throw new RouteError('unreachable', 'There is no built-in AI in this browser.');
  const options: CreateOptions = {
    ...LANGUAGES,
    initialPrompts: [{ role: 'system', content: system }],
    signal,
    monitor: (monitor) =>
      monitor.addEventListener('downloadprogress', (event) =>
        onProgress(Number((event as Event & { loaded?: number }).loaded ?? 0)),
      ),
  };
  try {
    // A low temperature keeps the wording steady; the two settings are given together or not at all.
    return await model.create({ ...options, temperature: 0.2, topK: 3 });
  } catch (error) {
    if (signal.aborted) throw cancelled();
    if (error instanceof TypeError || (error instanceof DOMException && error.name === 'NotSupportedError')) {
      try {
        return await model.create(options);
      } catch (again) {
        if (signal.aborted) throw cancelled();
        throw new RouteError(classify(again), again instanceof Error ? again.message : 'built-in AI failed');
      }
    }
    throw new RouteError(classify(error), error instanceof Error ? error.message : 'built-in AI failed');
  }
}

/** A model that makes a fresh session for each question, so that one step never leaks into the next. */
export function chromeGenerator(): Generator {
  let closed = false;
  return {
    label: CHROME_LABEL,
    async generate({ system, user, schema, signal }: Ask) {
      if (closed) throw new RouteError('unreachable', 'The model was closed.');
      const session = await openChrome(system, () => undefined, signal);
      try {
        return await session.prompt(user, { responseConstraint: schema, signal });
      } catch (error) {
        if (signal.aborted) throw cancelled();
        throw new RouteError(classify(error), error instanceof Error ? error.message : 'built-in AI failed');
      } finally {
        session.destroy();
      }
    },
    close() {
      closed = true;
    },
  };
}
