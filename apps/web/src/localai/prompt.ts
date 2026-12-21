/**
 * What the local model is asked (section 10.11): one step at a time, the built-in check's findings for that step
 * and the words the candidate wrote for it, never pictures and never the whole board. Every finding has a code
 * that the reply names it by, so that nothing the model says can be about something it was not given.
 */
import { fill } from '../check/fill.ts';
import localBrief from '../ai/prompts/local-brief.md?raw';
import localRetry from '../ai/prompts/local-retry.md?raw';
import localSystem from '../ai/prompts/local-system.md?raw';
import type { Level } from '../interview/frameworks.ts';
import type { StepEvent } from '../review/events.ts';
import { tidy } from '../serialize/tidy.ts';
import type { ReviewInput } from '../serialize/types.ts';

/** System message and question together: about 1,500 tokens at four characters to a token, so that a window of 4,096 has room to answer. */
export const MOST_CHARS = 6000;

const text = (file: string) => file.trim();
const shorten = (words: string, most: number) => {
  const clean = words.replace(/\s+/g, ' ').trim();
  return clean.length > most ? `${clean.slice(0, most - 1)}…` : clean;
};

export interface StepAsk {
  system: string;
  user: string;
  /** The codes given to the findings, mapped to what each stands for. */
  met: Map<string, StepEvent['didWell'][number]>;
  suggested: Map<string, StepEvent['suggestions'][number]>;
  /** The ids of the board's elements the reply may name. */
  elements: ReadonlySet<string>;
}

/** What the candidate wrote for a step, as a few lines and no more than `most` characters. */
function notesOf(input: ReviewInput, stepId: string, most: number): string {
  const sections = input.notes as Record<string, unknown>;
  const written = tidy(sections[stepId]) ?? tidy(input.notes.custom?.[stepId]);
  if (written === undefined) return '';
  return shorten(JSON.stringify(written), most);
}

export function stepAsk(input: ReviewInput, step: StepEvent, notesMost = 700): StepAsk {
  const title = input.framework.steps.find((one) => one.id === step.stepId)?.title ?? step.stepId;
  const nodes = new Map(input.graph.nodes.map((node) => [node.id, node]));
  const met = new Map(step.didWell.map((point, i) => [`M${i + 1}`, point] as const));
  const suggested = new Map(step.suggestions.map((one, i) => [`S${i + 1}`, one] as const));

  const named = new Set<string>();
  for (const one of [...met.values(), ...suggested.values()])
    for (const id of one.targets ?? []) named.add(id);
  // Elements drawn for this step can be named too, so that a missing thing can be pinned beside what is there.
  for (const node of input.graph.nodes) {
    if (node.stepId === step.stepId && named.size < 24) named.add(node.id);
  }
  const lints = input.lints.filter((lint) => lint.stepId === step.stepId).slice(0, 4);

  const draft = (notes: number, elementsMost: number) => {
    const elements = [...named]
      .slice(0, elementsMost)
      .map((id) => `${id} "${shorten(nodes.get(id)?.label ?? '', 30)}"`);
    const where = (targets?: string[]) => (targets?.length ? ` [${targets.join(' ')}]` : '');
    const lines = [
      `Problem: ${shorten(input.problem.title, 80)}. ${shorten(input.problem.summary, 160)}`,
      `Level: ${input.level}. Step: ${title}.`,
      notesOf(input, step.stepId, notes) &&
        `What the candidate wrote for this step: ${notesOf(input, step.stepId, notes)}`,
      `The built-in check: ${shorten(step.summary, 200)}`,
      met.size
        ? `Seen:\n${[...met].map(([code, one]) => `${code} ${shorten(one.text, 160)}${where(one.targets)}`).join('\n')}`
        : 'Nothing was seen yet.',
      suggested.size
        ? `Missing or partly seen:\n${[...suggested]
            .map(
              ([code, one]) =>
                `${code} (${one.kind}) ${shorten(one.title, 80)}. Hint: ${shorten(one.how, 200)}${where(one.targets)}`,
            )
            .join('\n')}`
        : 'Nothing is missing.',
      lints.length
        ? `Facts about the drawing:\n${lints.map((lint) => `- ${shorten(lint.message, 140)}`).join('\n')}`
        : '',
      elements.length ? `Elements you may name in "targets": ${elements.join(', ')}` : '',
      'Write the JSON for this step.',
    ];
    return lines.filter(Boolean).join('\n');
  };

  const system = fill(text(localSystem), { level: input.level });
  // Fewer words of notes and fewer elements, until the whole of it fits.
  let user = draft(notesMost, 24);
  for (const [notes, elements] of [
    [400, 16],
    [200, 10],
    [0, 6],
  ] as const) {
    if (system.length + user.length <= MOST_CHARS) break;
    user = draft(notes, elements);
  }
  return { system, user, met, suggested, elements: new Set(named) };
}

/** The line added to the same question when the first reply could not be read. */
export const retryReminder = (): string => text(localRetry);

/** What is sent to draft a Starting point card: the name and the level, and nothing of any board. */
export function briefAsk(name: string, level: Level): { system: string; user: string } {
  return {
    system: fill(text(localBrief), { level }),
    user: `Product: ${JSON.stringify(shorten(name, 200))}`,
  };
}
