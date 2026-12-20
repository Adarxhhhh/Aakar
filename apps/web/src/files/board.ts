/** What a board is, apart from its elements: the parts stored in the database and written to a file. */
import { z } from 'zod';
import { colourSchema, type Element, type FileData } from '../engine/index.ts';
import type { ReviewRecord } from '../review/record.ts';
import type { Notes } from './notes.ts';

const short = z.string().max(200);
const time = z.number().int().min(0);

export const metaSchema = z.strictObject({
  title: short,
  problem: z.strictObject({
    id: z.string().max(64).optional(),
    title: short,
    summary: z.string().max(10_000),
    brief: z.record(z.string().max(64), z.json()).optional(),
  }),
  level: z.enum(['junior', 'mid', 'senior', 'staff']),
  frameworkId: z.string().max(64),
  mode: z.enum(['practice', 'mock']),
  activeStepId: z.string().max(64),
  timer: z.strictObject({
    elapsedByStepSec: z.record(z.string().max(64), z.number().min(0)),
    startedAt: time.nullable(),
    pausedAt: time.nullable(),
    durationMin: z.number().min(0).max(1440).nullable().optional(),
  }),
  // The three below are written only once there is something to say, so that a board without them
  // still opens in an earlier version.
  /** Steps marked done by hand. */
  doneSteps: z.array(z.string().max(64)).max(20).optional(),
  /** Ticks on each step's self-check, by criterion id. */
  selfCheck: z.record(z.string().max(64), z.array(z.string().max(64)).max(20)).optional(),
  hintsShown: z.number().int().min(0).max(20).optional(),
});

export const appStateSchema = z.strictObject({
  viewBackgroundColor: colourSchema,
  gridSize: z.number().min(1).max(1000).nullable(),
});

export type BoardMeta = z.infer<typeof metaSchema>;
export type AppState = z.infer<typeof appStateSchema>;

/** A picture, and when it joined the board. */
export type Picture = FileData & { readonly created: number };

export interface BoardData {
  meta: BoardMeta;
  createdAt: number;
  updatedAt: number;
  /** Bottom first. */
  elements: readonly Element[];
  appState: AppState;
  files: readonly Picture[];
  notes: Notes;
  /** Oldest first. Left out where there are none, and by whatever does not need them. */
  reviews?: readonly ReviewRecord[];
}

export const newMeta = (title: string): BoardMeta => ({
  title,
  problem: { title: '', summary: '' },
  level: 'senior',
  frameworkId: 'standard-v1',
  mode: 'practice',
  activeStepId: 'requirements',
  timer: { elapsedByStepSec: {}, startedAt: null, pausedAt: null },
});

export const DEFAULT_APP_STATE: AppState = { viewBackgroundColor: '#ffffff', gridSize: null };

export const emptyBoard = (title: string, now: number): BoardData => ({
  meta: newMeta(title),
  createdAt: now,
  updatedAt: now,
  elements: [],
  appState: DEFAULT_APP_STATE,
  files: [],
  notes: {},
});

/** Elements worth keeping: what was deleted, and text with no words in it, is left behind. */
export const worthKeeping = (element: unknown): boolean => {
  const { isDeleted, type, originalText } = (element ?? {}) as Record<string, unknown>;
  if (isDeleted === true) return false;
  return !(type === 'text' && typeof originalText === 'string' && !originalText.trim());
};
