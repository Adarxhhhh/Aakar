/**
 * A review as it is kept (section 12.1) and as it goes into a `.aakar` file. One read from a file is
 * checked like anything else from a stranger, and its scores are worked out again.
 */
import { z } from 'zod';
import { LEVELS } from '../interview/frameworks.ts';
import { without } from '../serialize/tidy.ts';
import type { ReviewInput } from '../serialize/types.ts';
import { cleanEvents, stepEvents, type EventContext, type ReviewEvent } from './events.ts';
import { scoresOf, type ScoredStep, type Scores } from './score.ts';

export const ENGINES = ['builtin', 'local', 'manual', 'self'] as const;
export type ReviewEngine = (typeof ENGINES)[number];

export interface ReviewRecord {
  id: string;
  createdAt: number;
  engine: ReviewEngine;
  /** The local model's name, when one was used. */
  model?: string;
  /** Of the input, to tell whether the board has changed since. */
  inputHash: string;
  /** Which element each id in the input stands for. */
  ids: Record<string, string>;
  input: ReviewInput;
  events: ReviewEvent[];
  scores: Scores;
  /** Suggestions the user has marked as dealt with. */
  addressed: string[];
  /** What was asked for, where a person chose it: tone, depth, and one prompt for each step or one for all. */
  options?: ReviewOptions;
}

export const TONE_NAMES = ['supportive', 'balanced', 'bar-raiser'] as const;
export const DEPTH_NAMES = ['concise', 'detailed'] as const;
export interface ReviewOptions {
  tone: (typeof TONE_NAMES)[number];
  depth: (typeof DEPTH_NAMES)[number];
  /** One prompt for each step (deep) instead of one for the whole board. */
  deep: boolean;
}

/** The newest of a board's reviews that go into its file. */
export const EXPORTED_REVIEWS = 200;

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const name = z.string().max(64);
const text = z.string().max(20_000);
const many = <T extends z.ZodType>(item: T) => z.array(item).max(20_000);

/** The parts of the input that are read again are checked; the rest is carried as it is. */
const inputSchema = z.looseObject({
  schemaVersion: z.literal(1),
  problem: z.looseObject({ title: text, summary: text }),
  level: z.enum(LEVELS),
  framework: z.looseObject({
    id: name,
    steps: z.array(z.looseObject({ id: name, title: text, timeShare: z.number().min(0).max(1) })).max(9),
  }),
  graph: z.looseObject({
    nodes: many(z.looseObject({ id: name, kind: name, label: text })),
    edges: many(z.looseObject({ id: name, from: name, to: name })),
    zones: many(z.looseObject({ id: name, name: text })),
    annotations: many(z.looseObject({ id: name, text })),
  }),
  lints: many(
    z.looseObject({
      id: name,
      severity: z.enum(['error', 'warn', 'info']),
      message: text,
      targets: many(name),
    }),
  ),
  rubric: z.record(
    name,
    z.looseObject({
      title: text,
      criteria: z
        .array(
          z.looseObject({
            id: name,
            label: text,
            weight: z.number().min(0).max(1),
            anchors: z.looseObject({ '0': text, '2': text, '4': text }),
          }),
        )
        .max(20),
    }),
  ),
});

const rowSchema = z.strictObject({
  id,
  createdAt: z.number().int().min(0),
  engine: z.enum(ENGINES),
  model: z.string().max(100).optional(),
  inputHash: z.string().max(128),
  ids: z.record(name, name),
  input: inputSchema,
  events: z.array(z.unknown()).max(50),
  // Kept for whoever reads the file; worked out afresh here.
  scores: z.unknown(),
  addressed: z.array(name).max(1000),
  options: z
    .strictObject({ tone: z.enum(TONE_NAMES), depth: z.enum(DEPTH_NAMES), deep: z.boolean() })
    .optional(),
});

const stepsOf = (input: ReviewInput): ScoredStep[] =>
  input.framework.steps.flatMap(({ id: stepId, timeShare, ...step }) => {
    const rubric = input.rubric[stepId];
    const optional = (step as { optional?: boolean }).optional;
    return rubric ? [{ id: stepId, timeShare, optional, criteria: rubric.criteria }] : [];
  });

export function contextOf(input: ReviewInput, ids: Readonly<Record<string, string>>): EventContext {
  return {
    steps: new Map(stepsOf(input).map((step) => [step.id, step.criteria.map((criterion) => criterion.id)])),
    ids: new Set(Object.keys(ids)),
  };
}

export type NewRecord = Omit<ReviewRecord, 'events' | 'scores' | 'addressed'> & {
  events: readonly unknown[];
  addressed?: string[];
};

/** A record with its events checked and its scores added up. */
export function makeRecord({ events, addressed = [], input, ids, model, ...rest }: NewRecord): ReviewRecord {
  const clean = cleanEvents(events, contextOf(input, ids));
  return {
    ...rest,
    ...(model ? { model } : {}),
    ids,
    input,
    events: clean,
    scores: scoresOf(stepEvents(clean), stepsOf(input)),
    addressed,
  };
}

/** Throws for anything that is not wholly a review. */
export function readRecord(value: unknown): ReviewRecord {
  const { input, ...row } = without(rowSchema.parse(value), 'scores');
  return makeRecord({ ...row, input: input as unknown as ReviewInput });
}

/** Oldest first, the same way whatever order they are read in. */
export const byTime = (a: ReviewRecord, b: ReviewRecord): number =>
  a.createdAt - b.createdAt || Number(a.id > b.id) - Number(a.id < b.id);
