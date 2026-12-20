/**
 * What separates a sound design from a list of the right words: whether requests get through it, whether
 * its choices are explained, how much is asked at each level, and known mistakes in its wiring.
 */
import type { Level } from '../interview/frameworks.ts';
import type { ReviewInput } from '../serialize/types.ts';
import type { Unit } from './corpus.ts';
import { phrase, says } from './words.ts';

/** Deep dives needed for full marks at this level. */
export const DIVES: Record<Level, number> = { junior: 1, mid: 2, senior: 3, staff: 4 };
/** The share of a problem's list that earns full marks: less is asked of a junior. */
export const ENOUGH: Record<Level, number> = { junior: 0.7, mid: 0.8, senior: 0.9, staff: 1 };

const phrases = (list: readonly string[]) => list.map(phrase);
const WHY = phrases(['because', 'since', 'so that', 'to avoid', 'to keep', 'to stop', 'in order to']);
const COST = phrases([
  'instead of',
  'rather than',
  'at the cost of',
  'costs',
  'versus',
  'vs',
  'trade off',
  'tradeoff',
  'but',
  'however',
  'downside',
  'give up',
  'gives up',
]);

export interface Explained {
  /** How much a deep dive said like this counts towards the number needed. */
  counts: number;
  /** What is still to be said, for full marks at this level. */
  missing: ('why' | 'cost' | 'number')[];
}

/** A junior or mid need say why or what it costs; a senior both; a staff engineer both, with figures. */
export function explained(passage: Pick<Unit, 'words' | 'text'>, level: Level): Explained {
  const why = says(passage.words, WHY);
  const cost = says(passage.words, COST);
  const number = /\d/.test(passage.text);
  if (level === 'junior' || level === 'mid') {
    if (why || cost) return { counts: 1, missing: [] };
    return { counts: level === 'junior' ? 0.5 : 0.25, missing: ['why'] };
  }
  const missing: Explained['missing'] = [];
  if (!why) missing.push('why');
  if (!cost) missing.push('cost');
  if (level === 'staff' && !number) missing.push('number');
  if (!missing.length) return { counts: 1, missing };
  return { counts: why || cost ? 0.6 : 0.25, missing };
}

/**
 * The most a criterion of a design step may score when requests cannot be followed through the design:
 * 1 of 4 where none can, rising to 4 where all can. A path followed only in part does not count.
 */
export function pathCap(flows: readonly number[]): number {
  if (!flows.length) return 4;
  return Math.floor(1 + (3 * flows.filter((value) => value === 1).length) / flows.length);
}

const COMPUTE = new Set(['service', 'monolith', 'serverless_fn']);

export type MistakeId = 'client_to_store' | 'nothing_from_client' | 'store_without_writer' | 'half_queue';

export interface Mistake {
  id: MistakeId;
  targets: string[];
}

const LINTS: Readonly<Record<string, MistakeId>> = {
  datastore_without_writer: 'store_without_writer',
  async_without_consumer: 'half_queue',
};

/** Wiring that would not work, or that no sound design has. */
export function mistakes({ graph, lints }: ReviewInput): Mistake[] {
  const found = new Map<MistakeId, string[]>();
  const add = (id: MistakeId, ...targets: string[]) => found.set(id, [...(found.get(id) ?? []), ...targets]);
  const kind = new Map(graph.nodes.map((node) => [node.id, node.kind]));
  const client = (id: string) => kind.get(id)!.startsWith('client_');
  const store = (id: string) => kind.get(id)!.startsWith('db_') || kind.get(id) === 'cache';

  let fromClient = false;
  for (const { id, from, to, bidirectional } of graph.edges) {
    if ((client(from) && store(to)) || (bidirectional && client(to) && store(from))) {
      add('client_to_store', id);
    }
    if (client(from) || (bidirectional && client(to))) fromClient = true;
  }
  // Skipping the services only means something where there are services to skip.
  if (!graph.nodes.some((node) => COMPUTE.has(node.kind))) found.delete('client_to_store');
  const clients = graph.nodes.filter((node) => client(node.id));
  if (clients.length && graph.edges.length && !fromClient) {
    add('nothing_from_client', ...clients.map((node) => node.id));
  }
  for (const lint of lints) {
    const id = LINTS[lint.id];
    if (id) add(id, ...lint.targets);
  }
  return [...found].map(([id, targets]) => ({ id, targets: [...new Set(targets)].slice(0, 8) }));
}

/** A client reaching a store directly is the plainest mistake, and counts for two. */
const WEIGHT: Readonly<Record<MistakeId, number>> = {
  client_to_store: 2,
  nothing_from_client: 1,
  store_without_writer: 1,
  half_queue: 1,
};

/** The most a criterion of the design may score with these mistakes in it. */
export const mistakeCap = (found: readonly Mistake[]): number =>
  Math.max(1, 4 - found.reduce((sum, { id }) => sum + WEIGHT[id], 0));
