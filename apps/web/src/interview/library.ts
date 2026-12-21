/** The built-in problems, gathered at build time. Apart from the rest so that tests need no bundler. */
import type { ProblemChecks } from '../check/checks.ts';
import type { VectorFile } from '../check/meaning.ts';
import { readChecks, readProblems, type Problem } from './problems.ts';

export const PROBLEMS: readonly Problem[] = readProblems(
  import.meta.glob('../data/problems/*.json', { eager: true, import: 'default', query: '?brief' }),
);

const lists = import.meta.glob('../data/problems/*.json', { import: 'default', query: '?checks' });

/** A problem's expected parts, fetched when a board is checked and not when the app starts. */
export async function loadChecks(id: string | undefined): Promise<ProblemChecks | undefined> {
  const load = lists[`../data/problems/${id}.json`];
  return load ? readChecks(await load()) : undefined;
}

const vectorFiles = import.meta.glob('../data/vectors/*.json', { import: 'default', query: '?url' });

/**
 * A problem's vectors for the meaning judge, fetched when a board is checked. Nothing here when there are none,
 * or they cannot be read: the check then goes by words alone.
 */
export async function loadVectors(id: string | undefined): Promise<VectorFile['items'] | undefined> {
  const find = vectorFiles[`../data/vectors/${id}.json`];
  if (!find) return undefined;
  try {
    const response = await fetch((await find()) as string);
    if (!response.ok) return undefined;
    const file = (await response.json()) as Partial<VectorFile>;
    return file.items && typeof file.items === 'object' ? file.items : undefined;
  } catch {
    return undefined;
  }
}
