/** A review from the user's own ratings (section 10.6), added up like any other. */
import { across } from '../check/across.ts';
import { fill } from '../check/fill.ts';
import messages from '../data/check-messages.json' with { type: 'json' };
import { frameworkOf } from '../interview/frameworks.ts';
import type { ReviewInput } from '../serialize/types.ts';
import { LIMITS, type ReviewEvent, type StepEvent } from './events.ts';
import { stepScore } from './score.ts';

/** 0 to 4, by step id and then criterion id. What is not rated is not there. */
export type Ratings = Readonly<Record<string, Readonly<Record<string, number>>>>;

const anchorFor = (rating: number) => {
  if (rating >= 4) return '4';
  return rating >= 2 ? '2' : '0';
};

export function selfEvents(input: ReviewInput, ratings: Ratings): ReviewEvent[] {
  const framework = frameworkOf(input.framework.id);
  const steps = framework.steps.filter((step) => input.rubric[step.id]);
  const judged = steps.map((step) => {
    const { criteria } = input.rubric[step.id]!;
    const given = ratings[step.id] ?? {};
    const scored = criteria.map(({ id, anchors }) => {
      const rating = given[id];
      return rating === undefined
        ? { id, score: 0, evidence: messages.self.notRated }
        : { id, score: rating, evidence: anchors[anchorFor(rating)] };
    });
    const rated = criteria.filter(({ id }) => given[id] !== undefined);
    const score = stepScore(scored, criteria);
    let coverage: StepEvent['coverage'] = 'none';
    if (rated.length) coverage = score >= 3 ? 'full' : 'partial';
    const event: StepEvent = {
      t: 'step',
      stepId: step.id,
      coverage,
      summary: fill(messages.self.summary, { rated: rated.length, total: criteria.length }),
      criteria: scored,
      didWell: rated
        .filter(({ id }) => given[id]! >= 3)
        .slice(0, LIMITS.didWell)
        .map(({ label }) => ({ text: fill(messages.self.point, { label }) })),
      gaps: [],
      suggestions: [],
      followUps: [],
    };
    // The point with the most to gain, among those the user looked at.
    const weakest = [...rated]
      .filter(({ id }) => given[id]! < 4)
      .sort((a, b) => (4 - given[b.id]!) * b.weight - (4 - given[a.id]!) * a.weight)[0];
    return { step, event, score, weakest };
  });

  const priorities = judged
    .filter((one) => one.weakest)
    .sort((a, b) => (4 - b.score) * b.step.timeShare - (4 - a.score) * a.step.timeShare)
    .slice(0, 3)
    .map(({ step, weakest }) => ({
      stepId: step.id,
      title: weakest!.label,
      why: fill(messages.self.toReach, { anchor: weakest!.anchors['4'] }),
    }));
  const strengths = judged
    .filter((one) => one.event.coverage === 'full')
    .slice(0, 3)
    .map((one) => one.step.title);
  return [
    { t: 'meta', schemaVersion: 1, confidence: 'low', assumptions: [messages.self.method] },
    ...judged.map((one) => one.event),
    across(input, steps),
    { t: 'overall', summary: messages.self.overall, strengths, priorities },
    { t: 'end' },
  ];
}
