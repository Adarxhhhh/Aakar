/**
 * Reading what a local model wrote (sections 10.11 and 11.5). The reply may come with thinking, a fence or words
 * around it, so the first whole JSON object in it is taken, and each part is cut to size or dropped. A model may
 * not add scores, and cannot name an id it was not given: such ids are dropped, as for any other engine.
 */
import { z } from 'zod';
import { scanObjects } from '../ai/parse.ts';

/** Thinking is switched off where the runtime allows, and whatever still comes is taken out. */
export function stripThinking(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^[\s\S]*?<\/think>/i, '')
    .replace(/<think>[\s\S]*$/i, '')
    .trim();
}

/** The first object in a reply that reads as JSON, or `undefined`. */
export function firstObject(text: string): unknown {
  return scanObjects(stripThinking(text)).objects.find(
    (one) => one !== null && typeof one === 'object' && !Array.isArray(one),
  );
}

/** Long text is cut, not refused. */
export const words = (most: number) =>
  z
    .string()
    .catch('')
    .transform((text) => {
      const clean = text.replace(/\s+/g, ' ').trim();
      return clean.length > most ? `${clean.slice(0, most - 1)}…` : clean;
    });

/** A list that keeps what can be read of it, up to a number. */
export const some = <T extends z.ZodType>(item: T, most: number) =>
  z
    .array(z.unknown())
    .catch([])
    .transform((list) =>
      list
        .slice(0, most * 3)
        .flatMap((one) => {
          const read = item.safeParse(one);
          return read.success ? [read.data as z.output<T>] : [];
        })
        .slice(0, most),
    );

/** What one step's reply holds. Everything about a finding is said by its code, which the app handed out. */
export const stepReply = z.object({
  summary: words(700),
  didWell: some(z.object({ about: z.string().max(8), text: words(300) }), 3),
  suggestions: some(
    z.object({
      about: z.string().max(8),
      why: words(400),
      how: words(500),
      targets: some(z.string().max(16), 6),
    }),
    5,
  ),
  followUp: words(300),
});

export type StepReply = z.output<typeof stepReply>;

/** The JSON schema given to a runtime that can hold a model to one. It matches `stepReply`. */
export const STEP_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    didWell: {
      type: 'array',
      maxItems: 3,
      items: {
        type: 'object',
        properties: { about: { type: 'string' }, text: { type: 'string' } },
        required: ['about', 'text'],
      },
    },
    suggestions: {
      type: 'array',
      maxItems: 5,
      items: {
        type: 'object',
        properties: {
          about: { type: 'string' },
          why: { type: 'string' },
          how: { type: 'string' },
          targets: { type: 'array', maxItems: 6, items: { type: 'string' } },
        },
        required: ['about', 'why', 'how'],
      },
    },
    followUp: { type: 'string' },
  },
  required: ['summary', 'didWell', 'suggestions', 'followUp'],
} as const;

/** Null when the reply is not an object that says anything. */
export function readStepReply(text: string): StepReply | null {
  const object = firstObject(text);
  if (object === undefined) return null;
  const read = stepReply.safeParse(object);
  if (!read.success) return null;
  const { summary, didWell, suggestions } = read.data;
  // A question on its own is not feedback on a step.
  return summary || didWell.length || suggestions.length ? read.data : null;
}
