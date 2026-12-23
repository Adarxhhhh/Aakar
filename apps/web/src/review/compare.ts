/**
 * Two reviews of one board side by side (section 9.6): how each step's score moved, which suggestions
 * have been dealt with, which still stand and which are new, and a line of overall scores over time.
 */
import { stepEvents, type Suggestion } from './events.ts';
import type { ReviewRecord } from './record.ts';

/** A suggestion with the step it was made under. */
export interface Raised {
  stepId: string;
  suggestion: Suggestion;
}

export interface StepChange {
  stepId: string;
  /** Out of 4. `null` where that review did not look at the step. */
  before: number | null;
  after: number | null;
  delta: number | null;
}

export interface Comparison {
  overall: { before: number; after: number; delta: number };
  steps: StepChange[];
  /** Raised before, and not raised again. */
  resolved: Raised[];
  /** Raised before, and raised again. */
  stillOpen: Raised[];
  /** Raised now, and not before. */
  added: Raised[];
}

export interface TrendPoint {
  id: string;
  createdAt: number;
  overall: number;
}

const WORDS = /[\p{L}\p{N}]+/gu;

/** Words of three letters or more, lower case: what two titles are compared by. */
const wordsOf = (title: string): Set<string> =>
  new Set((title.toLowerCase().match(WORDS) ?? []).filter((word) => word.length > 2));

/** How much of two titles is the same, from 0 to 1. */
export function likeness(a: string, b: string): number {
  const [left, right] = [wordsOf(a), wordsOf(b)];
  if (!left.size || !right.size) return a.trim().toLowerCase() === b.trim().toLowerCase() ? 1 : 0;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared++;
  return shared / (left.size + right.size - shared);
}

/** Below this, two titles are taken to be about different things. */
export const SAME_POINT = 0.5;

const raised = (record: ReviewRecord): Raised[] =>
  stepEvents(record.events).flatMap((step) =>
    step.suggestions.map((suggestion) => ({ stepId: step.stepId, suggestion })),
  );

const round = (value: number) => Math.round(value * 100) / 100;

/** The likeliest of those in the same step that no earlier suggestion has been matched to. */
function likeliest(one: Raised, left: ReadonlySet<Raised>): Raised | undefined {
  let best: Raised | undefined;
  let most = SAME_POINT;
  for (const other of left) {
    if (other.stepId !== one.stepId) continue;
    const like = likeness(one.suggestion.title, other.suggestion.title);
    if (like >= most) [best, most] = [other, like];
  }
  return best;
}

/**
 * `then` is the earlier review and `now` the later. A later suggestion that names an earlier one in
 * `resolves` replaces it; otherwise the same title in the same step is the same point, and one that has
 * gone from a step that was looked at again has been dealt with.
 */
export function compare(then: ReviewRecord, now: ReviewRecord): Comparison {
  const [before, after] = [raised(then), raised(now)];
  const replaced = new Set(after.flatMap(({ suggestion }) => suggestion.resolves ?? []));
  const left = new Set(after);
  const looked = new Set(stepEvents(now.events).map((step) => step.stepId));

  const resolved: Raised[] = [];
  const stillOpen: Raised[] = [];
  for (const one of before) {
    if (!looked.has(one.stepId)) continue;
    if (replaced.has(one.suggestion.id)) {
      resolved.push(one);
      continue;
    }
    const best = likeliest(one, left);
    if (best) {
      left.delete(best);
      stillOpen.push(best);
    } else resolved.push(one);
  }
  // Those that were named as replacing something are new points, whatever they were matched to.
  const added = after.filter((one) => left.has(one));

  const ids = [...new Set([...Object.keys(then.scores.steps), ...Object.keys(now.scores.steps)])];
  const steps = ids.map((stepId): StepChange => {
    const [a, b] = [then.scores.steps[stepId] ?? null, now.scores.steps[stepId] ?? null];
    return { stepId, before: a, after: b, delta: a === null || b === null ? null : round(b - a) };
  });
  return {
    overall: {
      before: then.scores.overall,
      after: now.scores.overall,
      delta: now.scores.overall - then.scores.overall,
    },
    steps,
    resolved,
    stillOpen,
    added,
  };
}

/** The overall scores of a board's reviews, oldest first. */
export const trendOf = (records: readonly ReviewRecord[]): TrendPoint[] =>
  records.map(({ id, createdAt, scores }) => ({ id, createdAt, overall: scores.overall }));
