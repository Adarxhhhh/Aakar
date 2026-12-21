/** What a review leaves for the next one to be told (section 9.6). */
import type { PreviousReview } from '../serialize/digest.ts';
import { stepEvents } from './events.ts';
import type { ReviewRecord } from './record.ts';

export function previousOf(record: ReviewRecord): PreviousReview {
  return {
    graph: record.input.graph,
    stepScores: record.scores.steps,
    suggestions: stepEvents(record.events).flatMap((step) =>
      step.suggestions.map(({ id, title }) => ({ id, title, addressed: record.addressed.includes(id) })),
    ),
  };
}
