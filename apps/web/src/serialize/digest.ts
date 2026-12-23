/**
 * What a re-review is told about the last one (section 9.6): the scores it gave, what it suggested and
 * what the person marked as dealt with, and in plain words what has been added to or taken off the
 * board since. Pure: the same two graphs give the same words.
 */
import type { PreviousReviewDigest, SceneGraph } from './types.ts';

/** The parts of an earlier review that a digest is made from. */
export interface PreviousReview {
  graph: SceneGraph;
  stepScores: Record<string, number>;
  suggestions: { id: string; title: string; addressed: boolean }[];
}

/** The most changes listed; the rest are counted. */
const MOST_CHANGES = 20;

const clean = (words: string): string => words.replace(/\s+/g, ' ').trim();
const nameOf = (label: string, kind: string): string => clean(label) || kind.replaceAll('_', ' ');

interface Thing {
  /** What two of them are told apart by. */
  key: string;
  /** How they are spoken of. */
  words: string;
}

function things(graph: SceneGraph): { parts: Thing[]; links: Thing[]; zones: Thing[] } {
  const names = new Map(graph.nodes.map((node) => [node.id, nameOf(node.label, node.kind)]));
  return {
    parts: graph.nodes.map((node) => {
      const name = nameOf(node.label, node.kind);
      return { key: name.toLowerCase(), words: `“${name}”` };
    }),
    links: graph.edges.map((edge) => {
      const [from, to] = [names.get(edge.from) ?? edge.from, names.get(edge.to) ?? edge.to];
      return { key: `${from} > ${to}`.toLowerCase(), words: `“${from}” to “${to}”` };
    }),
    zones: graph.zones.map((zone) => {
      const name = clean(zone.name) || zone.kind || 'zone';
      return { key: name.toLowerCase(), words: `“${name}”` };
    }),
  };
}

/** What is in `now` and not in `before`, counting repeats: a second cache is a new one. */
function added(now: readonly Thing[], before: readonly Thing[]): Thing[] {
  const left = new Map<string, number>();
  for (const { key } of before) left.set(key, (left.get(key) ?? 0) + 1);
  return now.filter(({ key }) => {
    const count = left.get(key) ?? 0;
    if (count) left.set(key, count - 1);
    return !count;
  });
}

export function digestOf(previous: PreviousReview, graph: SceneGraph): PreviousReviewDigest {
  const [then, now] = [things(previous.graph), things(graph)];
  const lines = (what: string, list: readonly Thing[], verb: string) =>
    list.map(({ words }) => `${verb} ${what} ${words}`);
  const changes = [
    ...lines('component', added(now.parts, then.parts), 'Added'),
    ...lines('component', added(then.parts, now.parts), 'Removed'),
    ...lines('connection', added(now.links, then.links), 'Added'),
    ...lines('connection', added(then.links, now.links), 'Removed'),
    ...lines('zone', added(now.zones, then.zones), 'Added'),
    ...lines('zone', added(then.zones, now.zones), 'Removed'),
  ];
  const shown = changes.slice(0, MOST_CHANGES);
  if (changes.length > MOST_CHANGES) shown.push(`And ${changes.length - MOST_CHANGES} more changes`);
  return {
    stepScores: { ...previous.stepScores },
    suggestions: previous.suggestions.map(({ id, title, addressed }) => ({ id, title, addressed })),
    changes: shown.length ? shown : ['No components, connections or zones were added or removed.'],
  };
}
