/** The built-in problems, gathered at build time. Apart from the rest so that tests need no bundler. */
import type { ProblemChecks } from '../check/checks.ts';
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
