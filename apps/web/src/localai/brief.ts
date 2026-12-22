/**
 * Drafting a Starting point card for a problem that is not built in (sections 6.1 and 10.11). Only the typed name
 * and the level are sent, never anything of a board. The reply is read as the card's own schema, cut to 120 words
 * a field, and offered as text to be read and changed.
 */
import { z } from 'zod';
import { BRIEF_WORDS, type ProblemBrief } from '../interview/problems.ts';
import type { Level } from '../interview/frameworks.ts';
import { briefAsk, retryReminder } from './prompt.ts';
import { firstObject, some } from './reply.ts';
import { cancelled, type Generator } from './route.ts';

/** At most this many words of a field are kept: the first, with the rest left out. */
const capWords = (text: string, most = BRIEF_WORDS): string => {
  const parts = text.trim().split(/\s+/);
  return parts.length > most ? `${parts.slice(0, most).join(' ')}…` : parts.join(' ');
};

const field = z
  .string()
  .catch('')
  .transform((text) => capWords(text));
const lines = (most: number) =>
  some(z.string(), most).transform((list) => list.map((line) => capWords(line)).filter(Boolean));

const draft = z.object({
  whatItIs: field,
  keyActions: lines(6),
  scaleNotes: lines(4),
  askTheInterviewer: lines(4),
});

export const BRIEF_SCHEMA = {
  type: 'object',
  properties: {
    whatItIs: { type: 'string' },
    keyActions: { type: 'array', maxItems: 6, items: { type: 'string' } },
    scaleNotes: { type: 'array', maxItems: 4, items: { type: 'string' } },
    askTheInterviewer: { type: 'array', maxItems: 4, items: { type: 'string' } },
  },
  required: ['whatItIs', 'keyActions', 'scaleNotes', 'askTheInterviewer'],
} as const;

/** The card a reply holds, or `null` if it holds nothing a person could start from. */
export function readBrief(text: string, label: string): ProblemBrief | null {
  const object = firstObject(text);
  const read = draft.safeParse(object);
  if (!read.success) return null;
  const card = read.data;
  if (!card.whatItIs && !card.keyActions.length) return null;
  return { ...card, source: 'drafted_by_model', modelLabel: label.slice(0, 100) };
}

/** Asked once, and once more with a reminder. After two replies that cannot be read, `null`: the card stays as it was. */
export async function describeProduct(
  name: string,
  level: Level,
  generator: Generator,
  signal: AbortSignal,
): Promise<ProblemBrief | null> {
  const { system, user } = briefAsk(name, level);
  for (const reminder of [false, true]) {
    if (signal.aborted) throw cancelled();
    try {
      const said = await generator.generate({
        system,
        user: reminder ? `${user}\n\n${retryReminder()}` : user,
        schema: BRIEF_SCHEMA,
        maxTokens: 700,
        signal,
      });
      const card = readBrief(said, generator.label);
      if (card) return card;
    } catch {
      if (signal.aborted) throw cancelled();
    }
  }
  return null;
}
