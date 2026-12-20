/**
 * The problem library and the Starting point card (sections 6.1 and 6.2). One file for each problem
 * in `data/problems/`.
 */
import { z } from 'zod';
import { problemChecksSchema, type ProblemChecks } from '../check/checks.ts';
import { logError } from '../shared/logger.ts';

export const DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

/** Section 6.2: no field of a built-in brief is longer than this. */
export const BRIEF_WORDS = 120;
const text = z.string().max(2000);
const list = z.array(text).max(12);

/** The card as a board holds it: any of it may be empty while it is being written. */
export const briefSchema = z.strictObject({
  whatItIs: text,
  keyActions: list,
  scaleNotes: list,
  askTheInterviewer: list,
  source: z.enum(['built_in', 'drafted_by_model', 'written_by_user']),
  modelLabel: z.string().max(100).optional(),
});

export type ProblemBrief = z.infer<typeof briefSchema>;

export const emptyBrief = (): ProblemBrief => ({
  whatItIs: '',
  keyActions: [],
  scaleNotes: [],
  askTheInterviewer: [],
  source: 'written_by_user',
});

const line = z.string().min(1).max(500);
const some = (least: number, most: number) => z.array(line).min(least).max(most);

export const problemSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/),
  title: z.string().min(1).max(80),
  /** Other names people type for it, in lower case. */
  aliases: z.array(z.string().min(1).max(80)).max(20),
  summary: line,
  difficulty: z.enum(DIFFICULTIES),
  tags: z.array(z.string().min(1).max(30)).min(1).max(8),
  brief: z.strictObject({
    whatItIs: line,
    keyActions: some(4, 6),
    scaleNotes: some(2, 4),
    askTheInterviewer: some(2, 4),
    source: z.literal('built_in'),
  }),
  clarifyingHints: some(1, 10).optional(),
  referenceNotes: z
    .strictObject({ scaleHints: some(1, 10), keyChallenges: some(1, 10), commonDeepDives: some(1, 10) })
    .optional(),
  author: z.string().max(80).optional(),
  license: z.enum(['CC0-1.0', 'MIT']),
});

export type Problem = z.infer<typeof problemSchema>;

/** A file as it is on disk. The app holds the expected parts apart, and loads them when it needs them. */
export const problemFileSchema = problemSchema.extend({
  /** Not every problem has its list yet; the built-in check then runs its general checks alone. */
  checks: problemChecksSchema.optional(),
});

export function readChecks(data: unknown): ProblemChecks | undefined {
  if (data === null) return undefined;
  const result = problemChecksSchema.safeParse(data);
  if (result.success) return result.data;
  logError('problem list is broken', result.error);
  return undefined;
}

export function readProblems(files: Readonly<Record<string, unknown>>): Problem[] {
  return Object.values(files)
    .flatMap((data) => {
      const result = problemSchema.safeParse(data);
      if (result.success) return [result.data];
      logError('problem file is broken', result.error);
      return [];
    })
    .sort((a, b) => a.title.localeCompare(b.title));
}

/** Lower case, without accents or punctuation, one space between words. */
export const normalise = (title: string): string =>
  title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** How many single letters must change to turn one word into the other. */
export function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      const swap = row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1);
      next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, swap));
    }
    row = next;
  }
  return row[b.length]!;
}

const namesOf = (problem: Problem) => [problem.title, ...problem.aliases].map(normalise);

export type Match = { kind: 'exact' | 'close'; problem: Problem } | { kind: 'none'; suggestions: Problem[] };

/** Short names are too easily within two letters of each other, so they are held closer. */
const allowed = (name: string) => Math.min(2, Math.floor(name.length / 4));

/** What a typed name stands for (section 6.1): a problem, one it may mean, or the nearest three. */
export function matchProblem(typed: string, problems: readonly Problem[]): Match {
  const wanted = normalise(typed);
  const scored = problems.map((problem) => {
    const names = namesOf(problem);
    const best = Math.min(...names.map((name) => distance(wanted, name)));
    const close = names.some((name) => distance(wanted, name) <= allowed(name));
    // Shared words count for something where the letters are far apart.
    const shared = wanted.split(' ').filter((word) => names.some((name) => name.split(' ').includes(word)));
    return { problem, best, close, score: best - shared.length * 4 };
  });
  const exact = scored.find(({ best }) => best === 0);
  if (exact && wanted) return { kind: 'exact', problem: exact.problem };
  const near = scored.filter((one) => one.close && wanted).sort((a, b) => a.best - b.best)[0];
  if (near) return { kind: 'close', problem: near.problem };
  const suggestions = [...scored].sort((a, b) => a.score - b.score).slice(0, 3);
  return { kind: 'none', suggestions: suggestions.map(({ problem }) => problem) };
}

export interface Filter {
  query?: string;
  difficulty?: Difficulty | '';
  tag?: string;
}

/** The list as searched and filtered, in its own order. */
export function filterProblems(problems: readonly Problem[], { query, difficulty, tag }: Filter): Problem[] {
  const wanted = normalise(query ?? '');
  return problems.filter(
    (problem) =>
      (!difficulty || problem.difficulty === difficulty) &&
      (!tag || problem.tags.includes(tag)) &&
      (!wanted ||
        [...namesOf(problem), ...problem.tags.map(normalise)].some((name) => name.includes(wanted))),
  );
}

export const firstSentence = (words: string): string => /^.*?[.!?](?=\s|$)/.exec(words)?.[0] ?? words;
