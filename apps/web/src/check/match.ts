/** Whether each thing a problem expects is seen (section 10.6). */
import type { ReviewInput, SceneGraph } from '../serialize/types.ts';
import { estimatesSchema } from '../palette/estimate.ts';
import type { ProblemChecks } from './checks.ts';
import type { Corpus, Unit } from './corpus.ts';
import { phrase, says, searchable } from './words.ts';

export interface Seen {
  /** 1 met, 0.5 partial, 0 missing. */
  value: 0 | 0.5 | 1;
  /** Graph ids of what showed it. */
  targets: string[];
  /** Written down, but not on the diagram where it belongs. */
  notesOnly?: boolean;
}

const MISSING: Seen = { value: 0, targets: [] };
const MOST_TARGETS = 8;

const refs = (units: readonly Unit[]): string[] =>
  [...new Set(units.flatMap((unit) => unit.ref ?? []))].slice(0, MOST_TARGETS);

/** The step's own notes, and anything on the board. */
export function inScope(corpus: Corpus, stepId: string): Unit[] {
  return [...corpus.board, ...corpus.notes.filter((unit) => unit.stepId === stepId)];
}

/** The units that say one of the names. */
export function sayingAny(aliases: readonly string[], units: readonly Unit[]): Unit[] {
  const wanted = aliases.map(phrase);
  return units.filter((unit) => says(unit.words, wanted));
}

export function matchWords(aliases: readonly string[], units: readonly Unit[]): Seen {
  const found = sayingAny(aliases, units);
  return found.length ? { value: 1, targets: refs(found) } : MISSING;
}

export function matchComponent(anyOf: readonly string[], graph: SceneGraph, units: readonly Unit[]): Seen {
  const kinds = new Set(anyOf);
  const wanted = anyOf.map(phrase);
  const drawn = [
    ...graph.nodes.filter((node) => kinds.has(node.kind)).map((node) => node.id),
    ...refs(units.filter((unit) => unit.diagram && says(unit.words, wanted))),
  ];
  if (drawn.length) return { value: 1, targets: [...new Set(drawn)].slice(0, MOST_TARGETS) };
  const written = units.filter((unit) => !unit.diagram && says(unit.words, wanted));
  return written.length ? { value: 0.5, targets: refs(written), notesOnly: true } : MISSING;
}

/** For each node, by its place in the list, the places of those an arrow leads to. */
function neighbours(graph: SceneGraph): number[][] {
  const index = new Map(graph.nodes.map((node, i) => [node.id, i]));
  const next: number[][] = graph.nodes.map(() => []);
  for (const { from, to, bidirectional } of graph.edges) {
    const [a, b] = [index.get(from), index.get(to)];
    if (a === undefined || b === undefined) continue;
    next[a]!.push(b);
    if (bidirectional) next[b]!.push(a);
  }
  return next;
}

/** Where a request starts or stops, and so is not a way to somewhere else. */
const ENDS = /^client_|^db_|^object_store$|^file_system$|^data_warehouse$/;

/**
 * The longest chain that can walk to each node, from at least one arrow back. A walk may come back to a part
 * the chain already has, but not go on through it: a request that has been to the database cannot make its
 * way back to the client and out again. Nor does it pass through a client or a place data is kept, other than
 * a cache, which may stand in front of a database.
 */
function reachingChains(
  best: readonly string[][],
  next: readonly number[][],
  ids: readonly string[],
  kinds: readonly string[],
): readonly (string[] | undefined)[] {
  const reaching: (string[] | undefined)[] = [];
  const starts = best.map((_, i) => i).filter((i) => best[i]!.length);
  starts.sort((a, b) => best[b]!.length - best[a]!.length || a - b);
  for (const start of starts) {
    const chain = best[start]!;
    const waiting = [...next[start]!];
    for (const at of waiting) {
      if (reaching[at]) continue;
      reaching[at] = chain;
      if (chain.includes(ids[at]!) || ENDS.test(kinds[at]!)) continue;
      for (const after of next[at]!) waiting.push(after);
    }
  }
  return reaching;
}

/**
 * The most of a flow's kinds that appear in order along a path, and the nodes that showed them. One
 * pass over the graph for each kind in the flow.
 */
export function matchFlow(path: readonly string[], graph: SceneGraph): Seen {
  const next = neighbours(graph);
  const names = graph.nodes.map((node) => searchable(`${node.label} ${node.tech ?? ''}`));
  /** The longest chain of matches ending at each node. */
  const best: string[][] = graph.nodes.map(() => []);
  for (const hop of path) {
    const either = hop.split('|');
    const phrases = either.map(phrase);
    const reaching = reachingChains(
      best,
      next,
      graph.nodes.map((node) => node.id),
      graph.nodes.map((node) => node.kind),
    );
    const found: [number, string[]][] = graph.nodes.flatMap((node, i) =>
      either.includes(node.kind) || says(names[i]!, phrases) ? [[i, [...(reaching[i] ?? []), node.id]]] : [],
    );
    for (const [i, chain] of found) if (chain.length > best[i]!.length) best[i] = chain;
  }
  const chain = best.reduce((longest, one) => (one.length > longest.length ? one : longest), []);
  // A request may come back through a part it has been to, which is still pointed at once.
  const targets = [...new Set(chain)];
  if (chain.length === path.length) return { value: 1, targets };
  return chain.length >= 2 ? { value: 0.5, targets } : MISSING;
}

const QUANTITY_WORDS: Record<ProblemChecks['estimates'][number]['quantity'], readonly string[]> = {
  users: ['users', 'dau', 'mau'],
  qps: ['qps', 'rps', 'requests per second', 'reads per second', 'writes per second'],
  storage: ['storage', 'gb', 'tb', 'pb'],
  bandwidth: ['bandwidth', 'gbps', 'mbps', 'egress'],
};

/** A figure worked out in the calculator, or written down beside its name. */
export function matchEstimate(
  quantity: ProblemChecks['estimates'][number]['quantity'],
  input: ReviewInput,
  units: readonly Unit[],
): Seen {
  const calculator = estimatesSchema.safeParse(input.notes.requirements?.estimates);
  const worked = calculator.success ? calculator.data : undefined;
  const known = {
    users: worked?.dau,
    qps: worked?.results?.avgReadQps,
    storage: worked?.results?.totalStorageBytes,
    bandwidth: worked?.results?.bandwidthBytesPerSec,
  }[quantity];
  if (known) return { value: 1, targets: [] };
  const wanted = QUANTITY_WORDS[quantity].map(phrase);
  const found = units.filter((unit) => /\d/.test(unit.text) && says(unit.words, wanted));
  return found.length ? { value: 1, targets: refs(found) } : MISSING;
}
