/**
 * Written feedback from a local model (section 10.11). The built-in check has already decided every score and
 * finding; the model only says them in warmer words. Each step is asked for separately, and a step whose reply cannot
 * be read twice keeps the built-in wording, so a failed model never takes anything away.
 */
import { fill } from '../check/fill.ts';
import fallback from '../data/check-messages.json' with { type: 'json' };
import {
  cleanEvents,
  stepEvents,
  type ReviewEvent,
  type StepEvent,
  type Suggestion,
} from '../review/events.ts';
import { contextOf, type ReviewRecord } from '../review/record.ts';
import { retryReminder, stepAsk, type StepAsk } from './prompt.ts';
import { readStepReply, STEP_SCHEMA, type StepReply } from './reply.ts';
import { cancelled, classify, type Generator } from './route.ts';

/** Room for a reply of about 500 tokens inside a window of 4,096. */
export const MOST_TOKENS = 700;

export interface Explaining {
  /** The events as they stand: written steps replaced, the rest as the built-in check had them. */
  events: ReviewEvent[];
  /** Steps whose wording came from the model. */
  written: string[];
  /** Steps that keep the built-in wording because the model could not be read. */
  kept: string[];
}

export interface Hooks {
  signal: AbortSignal;
  /** Called once a step is written, or kept, with everything so far. */
  onStep?: (now: Explaining, stepId: string) => void;
  /** Resolves when the tab is in view; generation does not go on while it is hidden. */
  visible?: () => Promise<void>;
  /** Called as each step begins. */
  onStart?: (stepId: string, index: number, total: number) => void;
}

/** What a step reads like with the model's words in it. Scores, ids and every finding stay the check's. */
export function applyReply(step: StepEvent, ask: StepAsk, reply: StepReply): StepEvent {
  const wellByCode = new Map(reply.didWell.map((one) => [one.about, one.text]));
  const didWell = step.didWell.map((point, i) => {
    const said = wellByCode.get(`M${i + 1}`);
    return said ? { ...point, text: said } : point;
  });
  const bySuggestion = new Map(reply.suggestions.map((one) => [one.about, one]));
  const suggestions = step.suggestions.map((one, i): Suggestion => {
    const said = bySuggestion.get(`S${i + 1}`);
    if (!said) return one;
    // The model's elements count only if the check named them or they were drawn for this step.
    const named = said.targets.filter((id) => ask.elements.has(id));
    const targets = [...new Set([...(one.targets ?? []), ...named])];
    return {
      ...one,
      why: said.why || one.why,
      how: said.how || one.how,
      ...(targets.length ? { targets } : {}),
    };
  });
  return {
    ...step,
    summary: reply.summary || step.summary,
    didWell,
    suggestions,
    followUps: reply.followUp ? [reply.followUp] : step.followUps.slice(0, 1),
  };
}

/** One step, asked once and then once more with a reminder; `null` after two replies that cannot be read. */
async function writeStep(
  record: ReviewRecord,
  step: StepEvent,
  generator: Generator,
  { signal, visible }: Hooks,
): Promise<StepEvent | null> {
  const ask = stepAsk(record.input, step);
  for (const reminder of [false, true]) {
    await visible?.();
    if (signal.aborted) throw cancelled();
    try {
      const said = await generator.generate({
        system: ask.system,
        user: reminder ? `${ask.user}\n\n${retryReminder()}` : ask.user,
        schema: STEP_SCHEMA,
        maxTokens: MOST_TOKENS,
        signal,
      });
      const reply = readStepReply(said);
      if (reply) return applyReply(step, ask, reply);
    } catch (error) {
      // A model that fails is not asked again about a device that is gone; the reason is for the caller.
      if (signal.aborted) throw cancelled();
      if (classify(error) === 'gpu') throw error;
    }
  }
  return null;
}

/** The meta event says whose words these are, so that the result is never taken for the check's alone. */
export function labelled(events: readonly ReviewEvent[], label: string): ReviewEvent[] {
  return events.map((event) =>
    event.t === 'meta'
      ? { ...event, assumptions: [fill(fallback.local.assumption, { model: label }), ...event.assumptions] }
      : event,
  );
}

/**
 * The record's events with the model's words in each step it could write. The steps with nothing on the board are left
 * alone, as there is nothing to explain. Throws only if the run is cancelled or the device is lost.
 */
export async function explain(
  record: ReviewRecord,
  generator: Generator,
  hooks: Hooks,
  /** What an earlier run got through, when the model had to be loaded again partway. */
  from?: Explaining,
): Promise<Explaining> {
  const context = contextOf(record.input, record.ids);
  const events = [...(from?.events ?? record.events)];
  const done = new Set([...(from?.written ?? []), ...(from?.kept ?? [])]);
  const asked = stepEvents(record.events).filter(
    (step) => step.coverage !== 'none' && !done.has(step.stepId),
  );
  const written: string[] = [...(from?.written ?? [])];
  const kept: string[] = [...(from?.kept ?? [])];
  const now = (): Explaining => ({ events: [...events], written: [...written], kept: [...kept] });

  for (const [index, step] of asked.entries()) {
    hooks.onStart?.(step.stepId, index, asked.length);
    const made = await writeStep(record, step, generator, hooks);
    const at = events.findIndex((one) => one.t === 'step' && one.stepId === step.stepId);
    if (made) {
      // Read again like any reply: unknown names are dropped, and the text is cut to size.
      const clean = cleanEvents([made], context)[0];
      if (clean?.t === 'step') events[at] = { ...clean, gaps: step.gaps };
      written.push(step.stepId);
    } else {
      events[at] = { ...step, summary: `${step.summary} ${fallback.local.unavailable}` };
      kept.push(step.stepId);
    }
    hooks.onStep?.(now(), step.stepId);
  }
  return now();
}
