/**
 * What of a check item is embedded (section 10.6): its label, and the aliases that are phrases. A single word is
 * left to the word match, which finds it whole, and a lone word says too little to compare by meaning.
 * Used by the script that makes the vectors and by what checks that they are not stale.
 */
import { createHash } from 'node:crypto';
import type { ProblemChecks } from './checks.ts';
import { keyOf } from './meaning.ts';

/** The groups whose items are written down in words. Flows are shapes, and estimates are figures. */
export const WORDED = ['requirements', 'entities', 'api', 'components', 'deepDives'] as const;
export type WordedGroup = (typeof WORDED)[number];

const phrasesIn = (names: readonly string[]) => names.filter((name) => /\s/.test(name.trim()));

/** The phrases of each item, by key, in the order their vectors are kept. */
export function phrasesOf(checks: ProblemChecks): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const group of WORDED) {
    for (const item of checks[group]) {
      const names = 'anyOf' in item ? item.anyOf : item.aliases;
      out[keyOf(group, item.id)] = [...new Set([item.label, ...phrasesIn(names)])];
    }
  }
  return out;
}

/** What a vectors file was made from: the model and the phrases. A change in either makes it stale. */
export const sourceOf = (revision: string, phrases: Record<string, string[]>): string =>
  createHash('sha256').update(JSON.stringify({ revision, phrases })).digest('hex');
