/**
 * The meaning judge's arithmetic (section 10.6): what text is compared, and how near it is to what a problem
 * expects. Nothing here loads a model. The vectors come from the problem's file and the text's from the
 * embedder, so this is the same on any machine and easy to test.
 */
import tuning from '../data/check-tuning.json' with { type: 'json' };
import type { Corpus, Unit } from './corpus.ts';

/** A key for an item, as the vectors and the check name it. */
export const keyOf = (group: string, id: string): string => `${group}.${id}`;

/** What is read for meaning, at most. Each piece is cut at 128 tokens by the tokenizer. */
export const MOST_UNITS = 200;
/** How many are embedded at once. */
export const BATCH = 16;

export const MET = tuning.met;
export const PARTIAL = tuning.partial;

/** A problem's vectors, by item key: one for each phrase of the item, rounded to four places. */
export interface VectorFile {
  /** The model's revision. */
  model: string;
  /** What it was made from; see `sourceOf`. */
  source: string;
  items: Record<string, number[][]>;
}

/** For each item key, how near the item is to each unit of text, to three places. */
export type Meaning = Record<string, number[]>;

export interface MeaningUnit {
  text: string;
  /** The piece of the board or the notes it was taken from. */
  owner: Unit;
}

/** A sentence of a longer piece of writing, and short remarks whole. */
const sentences = (text: string): string[] =>
  text
    .split(/(?<=[.!?;])\s+|\n+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 1);

/**
 * The text that is compared: each label and annotation of the board as it is, then each sentence of the notes.
 * The same input always gives the same list, because the table of similarities is read back by place.
 */
export function meaningUnits(corpus: Corpus): MeaningUnit[] {
  const seen = new Set<string>();
  const units: MeaningUnit[] = [];
  const add = (text: string, owner: Unit) => {
    // The same words from the same place are only read once.
    const key = `${owner.stepId ?? ''}|${owner.diagram ? 1 : 0}|${text}`;
    if (seen.has(key)) return;
    seen.add(key);
    units.push({ text, owner });
  };
  for (const unit of corpus.board) add(unit.text, unit);
  for (const unit of corpus.notes) for (const part of sentences(unit.text)) add(part, unit);
  // A remark again, sentence by sentence, with what it is about named first, since it may not say so itself.
  // Last, so that a very full board gives these up before anything as written.
  for (const unit of corpus.board) {
    if (unit.diagram) continue;
    for (const part of sentences(unit.text)) add(unit.about ? `${unit.about}: ${part}` : part, unit);
  }
  return units.slice(0, MOST_UNITS);
}

const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i]! * b[i]!;
  return sum;
};

const round3 = (value: number): number => Math.round(value * 1000) / 1000;

/** How near each item is to each unit: the best of the item's phrases. Both sides are normalised. */
export function similarities(vectors: VectorFile['items'], units: readonly ArrayLike<number>[]): Meaning {
  return Object.fromEntries(
    Object.entries(vectors).map(([key, phrases]) => [
      key,
      units.map((unit) => round3(Math.max(-1, ...phrases.map((phrase) => dot(phrase, unit))))),
    ]),
  );
}

/** What a similarity amounts to: met, partly met, or nothing. */
export function levelOf(similarity: number): 0 | 0.5 | 1 {
  if (similarity >= MET) return 1;
  return similarity >= PARTIAL ? 0.5 : 0;
}

export interface Nearest {
  similarity: number;
  unit: MeaningUnit;
}

/** The unit that is nearest to an item, among those of the places that count. */
export function nearest(
  row: readonly number[] | undefined,
  units: readonly MeaningUnit[],
  counts: ReadonlySet<Unit>,
): Nearest | undefined {
  let best: Nearest | undefined;
  row?.forEach((similarity, i) => {
    const unit = units[i];
    // Strictly greater, so that the first of equals wins: the same board gives the same answer.
    if (unit && counts.has(unit.owner) && (!best || similarity > best.similarity))
      best = { similarity, unit };
  });
  return best;
}
