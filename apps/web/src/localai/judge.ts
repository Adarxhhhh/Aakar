/**
 * The local model's own judgement of a design (section 10.11). The built-in check is not run for it: the model is given
 * each step with its criteria, what the candidate wrote and the whole board, and says how well the design meets the
 * problem for the level, what is wrong with it and what to do. Each step is asked for separately, and once more if the
 * reply could not be read; a step that takes too long is given up on. The app adds up the scores from the criteria, as
 * it does for a reply pasted from a chat, and drops any id the model was not given. A step it cannot judge is left out
 * of the total, and the review says so.
 */
import { fill } from '../check/fill.ts';
import messages from '../data/check-messages.json' with { type: 'json' };
import { cleanEvents, type ReviewEvent, type StepEvent } from '../review/events.ts';
import { manualEvents } from '../review/manual.ts';
import { contextOf } from '../review/record.ts';
import type { ReviewInput } from '../serialize/types.ts';
import { logError } from '../shared/logger.ts';
import { hasContent, judgeAsk, retryReminder } from './prompt.ts';
import { readJudgement, type Judgement } from './reply.ts';
import { cancelled, classify, type Ask, type Generator } from './route.ts';

/**
 * How long one step may take before it is given up on. A step takes a minute or two on a small model that fits the
 * device, and a model that is short of memory can go on for ever, so a step is not waited for past this.
 */
export const STEP_SECONDS = 180;

export interface Judged {
  /** The step events the model wrote, and the ones made for steps with nothing on them. */
  steps: StepEvent[];
  /** Steps the model judged. */
  written: string[];
  /** Steps with nothing written or drawn: scored nought without asking. */
  empty: string[];
  /** Steps the model could not judge: left out of the total. */
  kept: string[];
}

export interface Hooks {
  signal: AbortSignal;
  /** Called once a step is judged, or given up on, with everything so far. */
  onStep?: (now: Judged, stepId: string) => void;
  /** Resolves when the tab is in view; generation does not go on while it is hidden. */
  visible?: () => Promise<void>;
  /** Called as each step begins. */
  onStart?: (stepId: string, index: number, total: number) => void;
  /** How long a step may take, in seconds. Defaults to `STEP_SECONDS`. */
  stepSeconds?: number;
}

/** A step with nothing on it: nought for each criterion, said in the app's words, with no model's opinion in it. */
function nothingFor(input: ReviewInput, stepId: string): StepEvent {
  return {
    t: 'step',
    stepId,
    coverage: 'none',
    summary: messages.local.empty,
    criteria: (input.rubric[stepId]?.criteria ?? []).map(({ id }) => ({
      id,
      score: 0,
      evidence: messages.local.emptyEvidence,
    })),
    didWell: [],
    gaps: [],
    suggestions: [],
    followUps: [],
  };
}

/** What the model said, in the shape of a step event for `cleanEvents` to read. */
const rawStep = (stepId: string, one: Judgement) => ({
  t: 'step',
  stepId,
  coverage: one.coverage,
  summary: one.summary,
  criteria: one.criteria.map((criterion) => ({ ...criterion, score: Math.round(criterion.score) })),
  didWell: one.didWell,
  gaps: one.gaps.map((gap, i) => ({ ...gap, id: `g${i + 1}` })),
  suggestions: one.suggestions.map((suggestion, i) => ({ ...suggestion, id: `s${i + 1}` })),
  followUps: one.followUp ? [one.followUp] : [],
});

const LATE = Symbol('late');

/**
 * The model's reply, or `LATE` if it has not come in `seconds`. The question is told to stop then, but the answer is
 * not waited for: a model that is stuck may never settle, and the steps after it should still get their turn. The
 * same goes for a cancel, which is not held up by a model that does not answer it.
 */
async function answerWithin(
  generator: Generator,
  ask: Ask,
  parent: AbortSignal,
  seconds: number,
): Promise<string | typeof LATE> {
  const own = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let follow = () => {};
  const interrupted = new Promise<never>((_, reject) => {
    follow = () => {
      own.abort();
      reject(cancelled());
    };
  });
  const late = new Promise<typeof LATE>((resolve) => {
    timer = setTimeout(() => {
      resolve(LATE);
      own.abort();
    }, seconds * 1000);
  });
  // Neither of these is awaited if the other wins, and a rejection nobody waits for is not an error.
  interrupted.catch(() => undefined);
  parent.addEventListener('abort', follow, { once: true });
  try {
    const said = generator.generate({ ...ask, signal: own.signal });
    // If the time ran out first, what the model says later, or fails with, is of no interest.
    said.catch(() => undefined);
    return await Promise.race([said, late, interrupted]);
  } finally {
    clearTimeout(timer);
    parent.removeEventListener('abort', follow);
  }
}

type Asked = ReturnType<typeof judgeAsk>;

/** One try at a step: what was read from the reply, `null` if it cannot be read, or `LATE` if it did not come in time. */
async function tryStep(
  input: ReviewInput,
  ids: Readonly<Record<string, string>>,
  stepId: string,
  generator: Generator,
  ask: Asked,
  reminder: boolean,
  { signal, stepSeconds = STEP_SECONDS }: Pick<Hooks, 'signal' | 'stepSeconds'>,
): Promise<StepEvent | null | typeof LATE> {
  const said = await answerWithin(
    generator,
    {
      system: ask.system,
      user: reminder ? `${ask.user}\n\n${retryReminder()}` : ask.user,
      schema: ask.schema,
      maxTokens: ask.maxTokens,
      signal,
    },
    signal,
    stepSeconds,
  );
  if (said === LATE) {
    logError('a step took too long', new Error(`No reply within ${stepSeconds} seconds.`));
    return LATE;
  }
  const reply = readJudgement(said, ask.criteria);
  if (!reply) return null;
  // Read again like any reply: unknown names are dropped, and the text is cut to size.
  const clean = cleanEvents([rawStep(stepId, reply)], contextOf(input, ids))[0];
  return clean?.t === 'step' ? clean : null;
}

/**
 * One step, asked once and then once more with a reminder; `null` after two replies that cannot be read. A step that
 * runs out of time is not asked again: a model that has stalled would only be waited for twice.
 */
async function judgeStep(
  input: ReviewInput,
  ids: Readonly<Record<string, string>>,
  stepId: string,
  generator: Generator,
  hooks: Hooks,
): Promise<StepEvent | null> {
  const ask = judgeAsk(input, stepId);
  for (const reminder of [false, true]) {
    await hooks.visible?.();
    if (hooks.signal.aborted) throw cancelled();
    try {
      const got = await tryStep(input, ids, stepId, generator, ask, reminder, hooks);
      if (got === LATE) return null;
      if (got) return got;
    } catch (error) {
      logError('a step could not be judged', error);
      // A model that fails is not asked again about a device that is gone; the reason is for the caller.
      if (hooks.signal.aborted) throw cancelled();
      if (classify(error) === 'gpu') throw error;
    }
  }
  return null;
}

/**
 * The model's judgement of each step that has anything on it. Throws only if the run is cancelled or the device is
 * lost. `from` is what an earlier run got through, when the model had to be loaded again partway.
 */
export async function judge(
  input: ReviewInput,
  ids: Readonly<Record<string, string>>,
  generator: Generator,
  hooks: Hooks,
  from?: Judged,
): Promise<Judged> {
  const steps = [...(from?.steps ?? [])];
  const written = [...(from?.written ?? [])];
  const empty = [...(from?.empty ?? [])];
  const kept = [...(from?.kept ?? [])];
  const done = new Set([...written, ...empty, ...kept]);
  const now = (): Judged => ({
    steps: [...steps],
    written: [...written],
    empty: [...empty],
    kept: [...kept],
  });
  const wanted = input.framework.steps.filter((step) => input.rubric[step.id] && !done.has(step.id));
  // Steps with nothing on them cost no time; an optional one is simply left out.
  const asked = wanted.filter((step) => hasContent(input, step.id));
  for (const step of wanted.filter((one) => !hasContent(input, one.id) && !one.optional)) {
    steps.push(nothingFor(input, step.id));
    empty.push(step.id);
  }

  for (const [index, step] of asked.entries()) {
    hooks.onStart?.(step.id, index, asked.length);
    const made = await judgeStep(input, ids, step.id, generator, hooks);
    if (made) {
      steps.push(made);
      written.push(step.id);
    } else kept.push(step.id);
    hooks.onStep?.(now(), step.id);
  }
  return now();
}

/**
 * The events of a review from what was judged: the steps in order, an overall summary put together from them, and a
 * note, first among the assumptions, that says whose judgement this is and what it is worth.
 */
export function judgedEvents(judged: Judged, input: ReviewInput, model: string): ReviewEvent[] {
  const read: ReviewEvent[] = [
    { t: 'meta', schemaVersion: 1, confidence: 'low', assumptions: [] },
    ...judged.steps,
  ];
  const total = input.framework.steps.filter((step) => input.rubric[step.id]).length;
  const events = manualEvents(read, input, fill(messages.local.assumption, { model }), () =>
    fill(messages.local.overall, { model, judged: judged.written.length, total }),
  );
  if (!judged.kept.length) return events;
  const titles = judged.kept.map((id) => input.framework.steps.find((step) => step.id === id)?.title ?? id);
  return events.map((event) =>
    event.t === 'meta'
      ? {
          ...event,
          assumptions: [...event.assumptions, fill(messages.local.unjudged, { steps: titles.join(', ') })],
        }
      : event,
  );
}
