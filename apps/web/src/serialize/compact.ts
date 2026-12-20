/** Makes a large input small enough to paste (section 8.2, step 8), saying what was left out. */
import { without } from './tidy.ts';
import type { ReviewInput } from './types.ts';

/** The target for a copy-and-paste prompt. */
export const COMPACT_TOKENS = 12_000;
const NOTE = 200;
const ANNOTATION = 100;
const ANNOTATIONS = 20;

/** Roughly four characters to a token. Pictures are counted apart. */
export const estimateTokens = (input: ReviewInput): number =>
  Math.ceil(JSON.stringify({ ...input, images: [] }).length / 4);

const cut = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1)}…` : text);

function shortened<T>(value: T): T {
  if (typeof value === 'string') return cut(value, NOTE) as T;
  if (Array.isArray(value)) return value.map(shortened) as T;
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, shortened(item)])) as T;
}

/** In the order things are given up, each with the name it is recorded under. */
const STEPS: readonly [string, (input: ReviewInput) => ReviewInput][] = [
  [
    'positions',
    (input) => ({
      ...input,
      graph: { ...input.graph, nodes: input.graph.nodes.map((node) => without(node, 'pos')) },
    }),
  ],
  [
    'notes',
    (input) => ({
      ...input,
      notes: shortened(input.notes),
      graph: {
        ...input.graph,
        nodes: input.graph.nodes.map((node) =>
          node.notes ? { ...node, notes: cut(node.notes, NOTE) } : node,
        ),
      },
    }),
  ],
  [
    'annotations',
    (input) => ({
      ...input,
      graph: {
        ...input.graph,
        annotations: input.graph.annotations
          .slice(0, ANNOTATIONS)
          .map((note) => ({ ...note, text: cut(note.text, ANNOTATION) })),
      },
    }),
  ],
];

export function compact(input: ReviewInput, target: number): ReviewInput {
  let result = input;
  const dropped: string[] = [];
  for (const [name, step] of STEPS) {
    if (estimateTokens(result) <= target) break;
    result = step(result);
    dropped.push(name);
    result = { ...result, meta: { ...result.meta, compaction: [...dropped] } };
  }
  return result;
}
