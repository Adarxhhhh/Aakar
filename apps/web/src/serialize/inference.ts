/**
 * Guesses what a plain shape stands for from its words (section 8.2). The words are in
 * `data/inference.json`, so more can be added without code. Plain words, never patterns, so that a
 * label cannot make matching slow.
 */
import { z } from 'zod';
import data from '../data/inference.json' with { type: 'json' };
import { logError } from '../shared/logger.ts';

export const inferenceSchema = z.array(
  z.strictObject({
    kind: z.string().max(40),
    words: z.array(z.string().regex(/^[a-z0-9]+( [a-z0-9]+)*$/)).min(1),
  }),
);

/** A label longer than this is a sentence about the design, not the name of a part. */
const MOST_WORDS = 8;

interface Phrase {
  kind: string;
  words: readonly string[];
}

function read(): Phrase[] {
  const result = inferenceSchema.safeParse(data);
  if (!result.success) {
    logError('inference list is broken', result.error);
    return [];
  }
  return result.data.flatMap(({ kind, words }) =>
    words.map((phrase) => ({ kind, words: phrase.split(' ') })),
  );
}

const PHRASES = read();

const same = (said: string, word: string) => said === word || said === `${word}s` || said === `${word}es`;

const wordsOf = (label: string) =>
  label
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/**
 * English puts the thing itself last ("user database", "cache service"), so the match that ends
 * latest wins, and of those the longest.
 */
function match(said: readonly string[]): string | undefined {
  let best: { kind: string; end: number; length: number } | undefined;
  for (const { kind, words } of PHRASES) {
    for (let start = 0; start + words.length <= said.length; start++) {
      if (!words.every((word, i) => same(said[start + i]!, word))) continue;
      const end = start + words.length;
      if (!best || end > best.end || (end === best.end && words.length > best.length)) {
        best = { kind, end, length: words.length };
      }
    }
  }
  return best?.kind;
}

/** The kind a label names, if any. What is in brackets only says more, so is read last. */
export function inferKind(label: string): string | undefined {
  const all = wordsOf(label);
  if (all.length > MOST_WORDS) return undefined;
  return match(wordsOf(label.replace(/\([^()]*\)/g, ' '))) ?? match(all);
}
