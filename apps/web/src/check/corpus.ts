/** Every piece of wording on a board and in its notes, and where each came from. */
import type { Framework } from '../interview/frameworks.ts';
import type { ReviewInput } from '../serialize/types.ts';
import { searchable } from './words.ts';

export interface Unit {
  /** Normalised, for matching. */
  words: string;
  /** As written. */
  text: string;
  stepId?: string;
  /** The graph id of the element that says it. */
  ref?: string;
  /** On a component, an arrow or a zone, as against a remark or a note. */
  diagram: boolean;
  /** Names a part of the design or a link between parts, and is not something written about it. */
  part?: boolean;
}

export interface Corpus {
  board: Unit[];
  notes: Unit[];
}

/** Keys that hold no wording of the user's own. */
const SKIPPED = new Set(['frameId', 'estimates', 'method']);

function strings(value: unknown): string[] {
  if (typeof value === 'string') return value.trim() ? [value] : [];
  if (value === null || typeof value !== 'object') return [];
  const row = value as Record<string, unknown>;
  // An endpoint reads as one line, "GET /links".
  if (typeof row.method === 'string' && typeof row.path === 'string') {
    const rest = Object.entries(row).filter(([key]) => key !== 'method' && key !== 'path');
    return [`${row.method} ${row.path}`, ...rest.flatMap(([, item]) => strings(item))];
  }
  return Object.entries(row).flatMap(([key, item]) => (SKIPPED.has(key) ? [] : strings(item)));
}

const unit = (text: string, extra: Partial<Unit>): Unit => ({
  diagram: false,
  ...extra,
  text,
  words: searchable(text),
});

export function corpusOf({ graph, notes }: ReviewInput, framework: Framework): Corpus {
  const said = (parts: readonly (string | undefined)[], extra: Partial<Unit>): Unit[] => {
    const text = parts.filter(Boolean).join(' ');
    return text ? [unit(text, extra)] : [];
  };
  const board = [
    ...graph.nodes.flatMap((node) =>
      said([node.label, node.tech, node.role, node.consistency, node.ttl, node.partitionKey, node.notes], {
        ref: node.id,
        stepId: node.stepId,
        diagram: true,
        // A plain box may hold anything, an entity or a list; a component is a part of the design.
        part: node.kind !== 'generic_box',
      }),
    ),
    ...graph.edges.flatMap((edge) =>
      said([edge.label, edge.protocol, edge.payload], {
        ref: edge.id,
        stepId: edge.stepId,
        diagram: true,
        part: true,
      }),
    ),
    ...graph.zones.flatMap((zone) => said([zone.name], { ref: zone.id, diagram: true })),
    ...graph.annotations.flatMap((note) => said([note.text], { ref: note.id, stepId: note.stepId })),
  ];
  const sections = notes as Record<string, unknown>;
  const written = framework.steps.flatMap(({ id }) =>
    [...strings(sections[id]), ...strings(notes.custom?.[id])].map((text) => unit(text, { stepId: id })),
  );
  return { board, notes: written };
}
