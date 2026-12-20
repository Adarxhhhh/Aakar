/**
 * Words brought to one form, so that "caching", "Caches" and "cached" are the same word, and a tool
 * counts as the thing it is (section 10.6). Plain string work: nothing here can be slow on odd input.
 */
import synonyms from '../data/synonyms.json' with { type: 'json' };

/** A light stemmer for English: plurals, -ing, -ed and a final e. */
export function stem(word: string): string {
  if (word.length <= 3 || /\d/.test(word)) return word;
  let out = word;
  if (out.endsWith('ies')) out = `${out.slice(0, -3)}y`;
  else if (out.endsWith('sses')) out = out.slice(0, -2);
  else if (out.endsWith('s') && !/(?:ss|us|is)$/.test(out)) out = out.slice(0, -1);
  const ending = /(?:ing|ed)$/.exec(out)?.[0];
  if (ending && out.length - ending.length >= 3) {
    out = out.slice(0, -ending.length);
    // "logg" is "log", while "call" and "pass" keep their pair.
    if (/([^aeiouslz])\1$/.test(out)) out = out.slice(0, -1);
  }
  return out.length > 3 && out.endsWith('e') ? out.slice(0, -1) : out;
}

export const tokens = (text: string): string[] =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map(stem);

/** Words with a space at each end, so that a phrase can only be found whole. */
export const phrase = (text: string): string => ` ${tokens(text).join(' ')} `;

const SWAPS: readonly (readonly [string, string])[] = Object.entries(synonyms)
  .flatMap(([to, from]) => from.map((one) => [phrase(one), phrase(to)] as const))
  // The longer first, so that "read replica" is not taken apart.
  .sort(([a], [b]) => b.length - a.length);

/** The words, and after a mark the same with each known tool or other name put plainly. */
export function searchable(text: string): string {
  const plain = phrase(text);
  const swapped = SWAPS.reduce((words, [from, to]) => words.replaceAll(from, to), plain);
  return swapped === plain ? plain : `${plain}|${swapped}`;
}

/** Whether any of the phrases is in the searchable words. */
export const says = (words: string, phrases: readonly string[]): boolean =>
  phrases.some((one) => one.trim() !== '' && words.includes(one));
