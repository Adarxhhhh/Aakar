/** Every piece of wording on a board and in its notes, and where each came from. */
import type { Framework } from '../interview/frameworks.ts';
import type { ReviewInput, SceneGraph } from '../serialize/types.ts';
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
  /** For a remark: the words of the part, arrow or frame it is about, which it need not repeat. */
  about?: string;
  /** The whole of what it belongs to: a row of the notes, a part with its remarks, or a deep-dive frame. */
  passage?: { words: string; text: string };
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

/** A section's wording, each piece with the row it came from, such as a topic and its trade-offs. */
function passages(value: unknown): { text: string; passage: string }[] {
  if (value === null || typeof value !== 'object') {
    return strings(value).map((text) => ({ text, passage: text }));
  }
  if (Array.isArray(value)) {
    return value.flatMap((row) => {
      const said = strings(row);
      return said.map((text) => ({ text, passage: said.join('. ') }));
    });
  }
  return Object.entries(value).flatMap(([key, item]) => (SKIPPED.has(key) ? [] : passages(item)));
}

const unit = (text: string, extra: Partial<Unit>): Unit => ({
  diagram: false,
  ...extra,
  text,
  words: searchable(text),
});

const joined = (units: readonly Unit[], ids: ReadonlySet<string>) =>
  units
    .filter((one) => ids.has(one.ref!))
    .map((one) => one.text)
    .join('. ');

/**
 * What is read as one explanation, by the id of each element in it: a part or arrow with the remarks on it, so
 * that a remark need not name what it is about, and everything standing in one deep-dive frame.
 */
function passagesOf({ annotations, zones }: SceneGraph, board: readonly Unit[]) {
  const found = new Map<string, Unit['passage']>();
  const read = (ids: ReadonlySet<string>) => {
    const text = joined(board, ids);
    for (const id of ids) found.set(id, { text, words: searchable(text) });
  };
  const remarks = new Map<string, string[]>();
  for (const { id, attachedTo } of annotations) {
    if (attachedTo) remarks.set(attachedTo, [...(remarks.get(attachedTo) ?? []), id]);
  }
  for (const [part, ids] of remarks) read(new Set([part, ...ids]));
  for (const zone of zones) {
    if (zone.kind !== 'deep_dive') continue;
    const inside = new Set([zone.id, ...zone.members]);
    for (const note of annotations) {
      if (note.zoneId === zone.id || inside.has(note.attachedTo!)) inside.add(note.id);
    }
    read(inside);
  }
  return found;
}

/** The words of what each remark is about, or else of the frame it stands in. */
function subjects({ annotations }: SceneGraph, board: readonly Unit[]) {
  return new Map(
    annotations.flatMap(({ id, attachedTo, zoneId }) => {
      const words = joined(board, new Set([attachedTo ?? zoneId ?? '']));
      return words ? [[id, words] as const] : [];
    }),
  );
}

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
    ...graph.annotations.flatMap((note) =>
      said([note.text], { ref: note.id, stepId: note.stepId ?? framework.untaggedStepId }),
    ),
  ];
  const together = passagesOf(graph, board);
  const about = subjects(graph, board);
  const sections = notes as Record<string, unknown>;
  const written = framework.steps.flatMap(({ id }) =>
    [...passages(sections[id]), ...passages(notes.custom?.[id])].map(({ text, passage }) =>
      unit(text, { stepId: id, passage: { text: passage, words: searchable(passage) } }),
    ),
  );
  return {
    board: board.map((one) => ({ ...one, passage: together.get(one.ref!), about: about.get(one.ref!) })),
    notes: written,
  };
}
