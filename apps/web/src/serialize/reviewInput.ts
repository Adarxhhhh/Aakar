/**
 * `buildReviewInput(board, options)` (section 8): everything a check engine is given about a board.
 * Pure and repeatable: the same board and options give the same bytes.
 */
import type { BoardData } from '../files/board.ts';
import { frameworkOf, type Level } from '../interview/frameworks.ts';
import { briefSchema } from '../interview/problems.ts';
import { spent } from '../interview/timer.ts';
import { compact } from './compact.ts';
import { digestOf, type PreviousReview } from './digest.ts';
import { buildSceneGraph, type BuiltGraph } from './graph.ts';
import { lint } from './lints.ts';
import { buildRubric } from './rubric.ts';
import { tidy, tidyNotes } from './tidy.ts';
import type { ReviewImage, ReviewInput } from './types.ts';

export interface ReviewOptions {
  /** The steps to evaluate; all of the framework's if not said. */
  stepIds?: readonly string[];
  /** The board's own if not said. */
  level?: Level;
  /** Pictures of the board, drawn beforehand. None for a text-only check. */
  images?: readonly ReviewImage[];
  /** When the board is submitted, to count a clock still running. */
  now?: number;
  /** Shrink to about this many tokens, for pasting into a chat window. */
  compactTo?: number;
  /** An earlier review of this board, for a digest of what has changed since (section 9.6). */
  previous?: PreviousReview;
}

export interface Review {
  input: ReviewInput;
  /** Which element each id in the input stands for, so that feedback can point back to it. */
  ids: BuiltGraph['ids'];
}

export function buildReview(board: BoardData, options: ReviewOptions = {}): Review {
  const { meta, elements, notes } = board;
  const framework = frameworkOf(meta.frameworkId);
  const level = options.level ?? meta.level;
  const { graph, ids, loose } = buildSceneGraph({ elements, notes, framework });

  const now = options.now ?? meta.timer.startedAt ?? 0;
  const perStepSec = Object.fromEntries(
    framework.steps.flatMap((step) => {
      const seconds = Math.round(spent(meta.timer, step.id, meta.activeStepId, now));
      return seconds ? [[step.id, seconds]] : [];
    }),
  );
  const totalSec = Object.values(perStepSec).reduce((sum, seconds) => sum + seconds, 0);

  // Words put on the board while a step was chosen, which says that the step was worked on.
  const written = new Set(
    elements.flatMap((element) => {
      const words = element.type === 'text' ? element.originalText : element.type === 'frame' && element.name;
      const stepId = element.customData?.stepId;
      return !element.isDeleted && typeof words === 'string' && words.trim() && stepId ? [stepId] : [];
    }),
  );
  const estimated =
    Object.keys((tidy(notes.requirements?.estimates) ?? {}) as object).length > 0 ||
    elements.some((element) => {
      const sd = element.customData?.sd;
      return !element.isDeleted && sd !== undefined && 'kind' in sd && sd.kind === 'capacity_box';
    });

  const frames = new Map(
    Object.entries(ids).flatMap(([id, element]) => (id.startsWith('z') ? [[element, id] as const] : [])),
  );
  const parsed = briefSchema.safeParse(meta.problem.brief);
  // Where it came from says nothing by itself.
  const brief = parsed.success && tidy({ ...parsed.data, source: '' }) ? parsed.data : undefined;

  const input: ReviewInput = {
    schemaVersion: 1,
    problem: {
      title: meta.problem.title || meta.title,
      summary: meta.problem.summary,
      ...(brief ? { brief } : {}),
    },
    level,
    framework: {
      id: framework.id,
      steps: framework.steps.map(({ id, title, timeShare, optional }) => ({
        id,
        title,
        timeShare,
        ...(optional ? { optional } : {}),
      })),
    },
    timing: { totalSec, perStepSec },
    notes: tidyNotes(notes, (frameId) => frames.get(frameId)),
    graph,
    lints: lint({
      graph,
      loose,
      notes,
      framework,
      perStepSec,
      durationMin: meta.timer.durationMin ?? null,
      written,
      estimated,
    }),
    images: [...(options.images ?? [])],
    rubric: buildRubric(framework, level, options.stepIds ?? framework.steps.map((step) => step.id)),
    ...(options.previous ? { previousReview: digestOf(options.previous, graph) } : {}),
  };
  return { input: options.compactTo ? compact(input, options.compactTo) : input, ids };
}

export const buildReviewInput = (board: BoardData, options?: ReviewOptions): ReviewInput =>
  buildReview(board, options).input;
