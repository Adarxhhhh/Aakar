/** What each step is judged against (section 11.1), taken from the framework. */
import type { Framework, Level } from '../interview/frameworks.ts';
import type { Rubric } from './types.ts';

export function buildRubric(framework: Framework, level: Level, stepIds: readonly string[]): Rubric {
  return Object.fromEntries(
    framework.steps
      .filter((step) => stepIds.includes(step.id))
      .map((step) => [
        step.id,
        {
          title: step.title,
          goal: step.goal,
          pitfalls: [...step.pitfalls],
          expectation: step.levelExpectations[level],
          criteria: step.criteria.map(({ id, label, weight, anchors }) => ({
            id,
            label,
            weight,
            anchors: { ...anchors },
          })),
        },
      ]),
  );
}
