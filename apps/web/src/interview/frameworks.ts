/**
 * The interview framework as data (section 7). Step names and budgets come from these files and are
 * not written anywhere else.
 */
import { z } from 'zod';
import classic from '../data/frameworks/classic-4.json' with { type: 'json' };
import radio from '../data/frameworks/radio.json' with { type: 'json' };
import standard from '../data/frameworks/standard-v1.json' with { type: 'json' };
import { logError } from '../shared/logger.ts';

export const LEVELS = ['junior', 'mid', 'senior', 'staff'] as const;
export type Level = (typeof LEVELS)[number];

export const DEFAULT_FRAMEWORK = 'standard-v1';

const id = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);
const words = z.string().min(1).max(500);
/** Sums of decimals are never quite exact. */
const sumsToOne = (values: number[]) => Math.abs(values.reduce((sum, value) => sum + value, 0) - 1) < 1e-6;

/** The groups of a problem's expected parts, and the general checks, that the built-in check knows. */
export const CHECK_GROUPS = [
  'requirements',
  'entities',
  'api',
  'components',
  'flows',
  'deepDives',
  'estimates',
] as const;
export const SIGNALS = [
  'points',
  'numbers',
  'estimates',
  'scope',
  'relations',
  'identifiers',
  'endpoints',
  'clean_paths',
  'contracts',
  'safety',
  'flow_written',
  'async_or_failure',
  'drawn',
  'path',
  'labelled_edges',
  'connected',
  'reasons',
  'redundancy',
  'topics',
  'failures',
] as const;
export type CheckGroup = (typeof CHECK_GROUPS)[number];
export type Signal = (typeof SIGNALS)[number];

const criterionSchema = z.strictObject({
  id,
  /** The general checks that stand for this criterion, whatever the problem. */
  signals: z.array(z.enum(SIGNALS)).min(1).max(6),
  label: words,
  weight: z.number().positive().max(1),
  anchors: z.strictObject({ '0': words, '2': words, '4': words }),
});

const stepSchema = z
  .strictObject({
    id,
    title: words,
    short: z.string().min(1).max(12),
    /** Which of a problem's expected parts this step is judged on. */
    checks: z.array(z.enum(CHECK_GROUPS)).max(7),
    goal: words,
    optional: z.boolean().optional(),
    timeShare: z.number().positive().max(1),
    inputs: z.array(z.enum(['notes', 'board'])).min(1),
    goodLooksLike: z.array(words).min(1).max(20),
    pitfalls: z.array(words).min(1).max(20),
    criteria: z.array(criterionSchema).min(1).max(10),
    levelExpectations: z.strictObject({ junior: words, mid: words, senior: words, staff: words }),
    followUps: z.array(words).max(20),
  })
  .refine((step) => sumsToOne(step.criteria.map((criterion) => criterion.weight)), {
    message: 'criterion weights must sum to 1',
  });

export const frameworkSchema = z
  .strictObject({
    id: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/),
    name: words,
    version: z.number().int().min(1),
    description: words,
    /** The step that an element with no step of its own counts towards. */
    untaggedStepId: id,
    /** The step that whatever is inside a deep-dive frame counts towards. */
    deepDiveStepId: id,
    /** The steps expected to have notes, or words on the board. */
    notedSteps: z.array(id).max(9),
    steps: z.array(stepSchema).min(1).max(9),
  })
  .refine((framework) => sumsToOne(framework.steps.map((step) => step.timeShare)), {
    message: 'time shares must sum to 1',
  })
  .refine((framework) => new Set(framework.steps.map((step) => step.id)).size === framework.steps.length, {
    message: 'step ids must differ',
  })
  .refine(
    ({ steps, untaggedStepId, deepDiveStepId, notedSteps }) =>
      [untaggedStepId, deepDiveStepId, ...notedSteps].every((id) => steps.some((step) => step.id === id)),
    { message: 'the steps named must be among the steps' },
  );

export type Framework = z.infer<typeof frameworkSchema>;
export type Step = Framework['steps'][number];

/** One broken file is left out; the others still work. */
function read(data: unknown): Framework[] {
  const result = frameworkSchema.safeParse(data);
  if (result.success) return [result.data];
  logError('framework file is broken', result.error);
  return [];
}

export const FRAMEWORKS: readonly Framework[] = [standard, classic, radio].flatMap(read);

/** The framework a board names, or the usual one if it names one there is not. */
export function frameworkOf(wanted: string): Framework {
  const found = FRAMEWORKS.find((framework) => framework.id === wanted);
  // The usual one is bundled and tested, so there is always a first.
  return found ?? FRAMEWORKS[0]!;
}

/** The step a board is on, or the first if it names one its framework does not have. */
export function stepOf(framework: Framework, wanted: string): Step {
  return framework.steps.find((step) => step.id === wanted) ?? framework.steps[0]!;
}
