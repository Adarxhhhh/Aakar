/** The built-in problems, gathered at build time. Apart from the rest so that tests need no bundler. */
import { readProblems, type Problem } from './problems.ts';

export const PROBLEMS: readonly Problem[] = readProblems(
  import.meta.glob('../data/problems/*.json', { eager: true, import: 'default' }),
);
