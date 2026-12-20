/**
 * The arithmetic of a review (sections 7.1 and 11.4). Engines score criteria; everything above that
 * is worked out here, so that every engine adds up the same way.
 */
import type { Coverage, StepEvent } from './events.ts';

export type Readiness = 'below' | 'borderline' | 'meets' | 'strong';
export type Status = 'none' | 'worth' | 'solid' | 'strong';

export interface Scores {
  /** Out of 100. */
  overall: number;
  /** Out of 4, by step id. */
  steps: Record<string, number>;
}

/** Out of 4, to two places: the mean of the criteria by their weights. */
export function stepScore(
  criteria: readonly { id: string; score: number }[],
  weights: readonly { id: string; weight: number }[],
): number {
  const given = new Map(criteria.map((criterion) => [criterion.id, criterion.score]));
  const total = weights.reduce((sum, { weight }) => sum + weight, 0);
  const got = weights.reduce((sum, { id, weight }) => sum + weight * (given.get(id) ?? 0), 0);
  return total ? Math.round((got / total) * 100) / 100 : 0;
}

export interface ScoredStep {
  id: string;
  timeShare: number;
  optional?: boolean;
  criteria: readonly { id: string; weight: number }[];
}

/** Each step counts for its share of the time. An optional step not attempted does not count. */
export function scoresOf(events: readonly StepEvent[], steps: readonly ScoredStep[]): Scores {
  const scores: Record<string, number> = {};
  let total = 0;
  let got = 0;
  for (const step of steps) {
    const event = events.find((one) => one.stepId === step.id);
    if (!event) continue;
    scores[step.id] = stepScore(event.criteria, step.criteria);
    if (step.optional && event.coverage === 'none') continue;
    total += step.timeShare;
    got += step.timeShare * scores[step.id]!;
  }
  return { overall: total ? Math.round((got / total) * 25) : 0, steps: scores };
}

export function readiness(overall: number): Readiness {
  if (overall >= 80) return 'strong';
  if (overall >= 60) return 'meets';
  return overall >= 40 ? 'borderline' : 'below';
}

export function statusOf(coverage: Coverage, score: number): Status {
  if (coverage === 'none') return 'none';
  if (score >= 3) return 'strong';
  return score >= 2 ? 'solid' : 'worth';
}
