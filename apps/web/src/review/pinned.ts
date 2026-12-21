/** Which suggestions of a review get a pin, and what number (section 9.5). */
import type { Pin } from '../editor/pins.ts';
import { stepEvents } from './events.ts';
import type { ReviewRecord } from './record.ts';

/**
 * One pin for each suggestion that points at something, numbered in the order the panel lists them. A
 * suggestion with no target has none.
 */
export function pinsOf(record: ReviewRecord): Pin[] {
  const order = record.input.framework.steps.map((step) => step.id);
  const steps = stepEvents(record.events).sort((a, b) => order.indexOf(a.stepId) - order.indexOf(b.stepId));
  const pins: Pin[] = [];
  for (const step of steps) {
    for (const suggestion of step.suggestions) {
      const elements = [...new Set((suggestion.targets ?? []).flatMap((target) => record.ids[target] ?? []))];
      if (elements.length) pins.push({ id: suggestion.id, number: pins.length + 1, elements });
    }
  }
  return pins;
}

/** The words that go on a sticky note: the title, then how to do it. */
export function noteWords({ title, how }: { title: string; how: string }): string {
  const short = how.length > 240 ? `${how.slice(0, 239).trimEnd()}…` : how;
  return short ? `${title}\n\n${short}` : title;
}
