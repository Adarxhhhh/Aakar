/** A review from a reply that was pasted in (section 10.5), made whole and added up like any other. */
import { fill } from '../check/fill.ts';
import messages from '../data/check-messages.json' with { type: 'json' };
import { APP_NAME } from '../shared/appName.ts';
import { frameworkOf } from '../interview/frameworks.ts';
import type { ReviewInput } from '../serialize/types.ts';
import { eventOf, stepEvents, type ReviewEvent } from './events.ts';
import { scoresOf } from './score.ts';

/**
 * The events in their proper order, with what the reply left out put in. The reply never sets a score: the
 * app adds those up from the criteria, and a step it did not answer stays out of the total.
 */
export function manualEvents(
  read: readonly ReviewEvent[],
  input: ReviewInput,
  /** What the review says of where it came from; by default, that a chat of the person's own wrote it. */
  assumption: string = fill(messages.manual.assumption, { appName: APP_NAME }),
  /** What the summary says when the reply gave none; by default, that it is put together from the steps answered. */
  summary: (answered: number, total: number) => string = (answered, total) =>
    fill(messages.manual.overall, { answered, total }),
): ReviewEvent[] {
  const framework = frameworkOf(input.framework.id);
  const steps = framework.steps.filter((step) => input.rubric[step.id]);
  const given = stepEvents(read);
  const answered = steps.flatMap((step) => given.filter((event) => event.stepId === step.id));
  const { steps: byStep } = scoresOf(
    answered,
    steps.map((step) => ({ ...step, criteria: input.rubric[step.id]!.criteria })),
  );
  const said = eventOf(read, 'meta');
  const meta: ReviewEvent = {
    t: 'meta',
    schemaVersion: 1,
    confidence: said?.confidence ?? 'medium',
    assumptions: [assumption, ...(said?.assumptions ?? [])].slice(0, 10),
  };
  const weakest = [...answered]
    .filter((event) => event.suggestions.length)
    .sort((a, b) => {
      const share = (id: string) => steps.find((step) => step.id === id)!.timeShare;
      return (4 - byStep[b.stepId]!) * share(b.stepId) - (4 - byStep[a.stepId]!) * share(a.stepId);
    })
    .slice(0, 3);
  const best = [...answered]
    .filter((event) => event.didWell.length)
    .sort((a, b) => byStep[b.stepId]! - byStep[a.stepId]!)
    .slice(0, 3);
  const titleOf = (id: string) => steps.find((step) => step.id === id)!.title;
  const overall: ReviewEvent = eventOf(read, 'overall') ?? {
    t: 'overall',
    summary: summary(answered.length, steps.length),
    strengths: best.map((event) => `${titleOf(event.stepId)}: ${event.didWell[0]!.text}`),
    priorities: weakest.map((event) => {
      const { title, why, how } = event.suggestions[0]!;
      return { stepId: event.stepId, title, why: why || how };
    }),
  };
  return [
    meta,
    ...answered,
    eventOf(read, 'cross') ?? { t: 'cross', inconsistencies: [], risks: [], unclear: [] },
    overall,
    { t: 'end' },
  ];
}
