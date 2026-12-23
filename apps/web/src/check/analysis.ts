/**
 * Whether a design holds up, worked out from the board alone and with no model: the peak load the
 * calculator gave, spread along the arrows and set against what one copy of each part usually takes; each
 * part taken away in turn, to see what can no longer be reached; and the time the slowest path adds up to
 * against the target the candidate wrote. The figures are rules of thumb (`data/typical.json`), so only a
 * clear shortfall is named. A part with no figure, and anything that happens after a queue, is not judged.
 */
import { z } from 'zod';
import typical from '../data/typical.json' with { type: 'json' };
import { estimatesSchema, parseAmount } from '../palette/estimate.ts';
import type { GraphEdge, GraphNode, ReviewInput } from '../serialize/types.ts';

const figures = z.record(
  z.string(),
  z.strictObject({
    qps: z.number(),
    writes: z.number().optional(),
    ms: z.number(),
    load: z.boolean().optional(),
  }),
);
export const TYPICAL = figures.parse(typical.kinds);

/** Nine reads in ten are taken to be served by a cache that stands in front of a store. */
export const HIT_RATE = 0.9;
/** The figures are rough, so a part is named only where it is asked for this many times what one copy takes. */
export const OVER = 1.5;
/** A call from one part to the next, there and back. */
const HOP_MS = 1;

export type ProblemId = 'overloaded' | 'single_point' | 'slow_path';

export interface Problem {
  id: ProblemId;
  /** Nodes the finding is about. */
  targets: string[];
  /** The words' blanks: names, figures. */
  values: Record<string, string | number>;
}

export interface Analysis {
  problems: Problem[];
  /** Whether there were figures to judge load by. */
  loaded: boolean;
  /** Peak requests a second reaching each part. */
  load: Map<string, { reads: number; writes: number }>;
}

const isClient = (node: GraphNode) => node.kind.startsWith('client_');
const isStore = (node: GraphNode) => node.kind.startsWith('db_') || node.kind === 'object_store';
const isQueue = (node: GraphNode) => ['queue', 'pubsub_topic', 'stream_log', 'event_bus'].includes(node.kind);
const isReplica = (node: GraphNode) =>
  node.role === 'replica' || node.role === 'standby' || /\breplicas?\b/i.test(node.label);

const name = (node: GraphNode): string => node.label || node.kind.replaceAll('_', ' ');
const count = (value: number): string => Math.round(value).toLocaleString('en-US');

/** What the candidate said one copy takes, as in "10k rps"; undefined if they said nothing like it. */
export function statedCapacity(text: string | undefined): number | undefined {
  const match = /(\d[\d,.]{0,20}\s?[kmb]?)\s?(?:rps|qps|req(?:uest)?s?\b|ops|\/s\b|per\s?sec)/i.exec(
    text ?? '',
  );
  return match ? parseAmount(match[1]!.replaceAll(/\s/g, '')) : undefined;
}

interface Links {
  out: Map<string, GraphEdge[]>;
  byId: Map<string, GraphNode>;
}

/** Edges as they run, a two-way one both ways. */
function linksOf(input: ReviewInput): Links {
  const byId = new Map(input.graph.nodes.map((node) => [node.id, node]));
  const out = new Map<string, GraphEdge[]>(input.graph.nodes.map((node) => [node.id, []]));
  for (const edge of input.graph.edges) {
    out.get(edge.from)?.push(edge);
    if (edge.bidirectional) out.get(edge.to)?.push({ ...edge, from: edge.to, to: edge.from });
  }
  return { out, byId };
}

/** How many copies and shards a part's own words speak of: "3 servers", "replicated", "sharded". */
export function spokenCopies(node: GraphNode): { copies: number; shards: number } {
  const words = `${node.label} ${node.tech ?? ''} ${node.notes ?? ''}`;
  const number = /\b(\d+)\s*(?:x\b|copies|replicas|instances|nodes|servers|pods|machines)/i.exec(words);
  const times = /[x×]\s*(\d+)\b/i.exec(words);
  const said = Number(number?.[1] ?? times?.[1] ?? 0);
  const scaled = /replicat|auto.?scal|horizontal|cluster|fleet|scaled out|multi.?az|failover|standby/i.test(
    words,
  );
  const alone = scaled ? 2 : 1;
  return {
    copies: said > 1 ? said : alone,
    shards: /shard|partition/i.test(words) ? 4 : 1,
  };
}

/** Copies of a part: its own, what its words say, and any replica drawn beside it. */
function copies(node: GraphNode, { out, byId }: Links, input: ReviewInput): number {
  let total = Math.max(1, node.replicas ?? 1, spokenCopies(node).copies);
  for (const other of input.graph.nodes) {
    if (other.id === node.id || other.kind !== node.kind || !isReplica(other)) continue;
    const beside =
      (out.get(node.id) ?? []).some((edge) => edge.to === other.id) ||
      (out.get(other.id) ?? []).some((edge) => edge.to === node.id);
    if (beside && byId.has(other.id)) total += Math.max(1, other.replicas ?? 1);
  }
  return total;
}

function peaks(input: ReviewInput): { reads: number; writes: number } | undefined {
  const parsed = estimatesSchema.safeParse(input.notes.requirements?.estimates ?? {});
  const results = parsed.success ? parsed.data.results : undefined;
  return results ? { reads: results.peakReadQps, writes: results.peakWriteQps } : undefined;
}

/** What reaches each part, going outwards from the clients by arrows that wait for an answer. */
function spread(input: ReviewInput, links: Links, start: { reads: number; writes: number }) {
  const load = new Map<string, { reads: number; writes: number }>();
  const clients = input.graph.nodes.filter(isClient);
  const share = 1 / Math.max(1, clients.length);
  const waiting: string[] = [];
  const give = (id: string, reads: number, writes: number) => {
    const now = load.get(id) ?? { reads: 0, writes: 0 };
    // Several arrows into a part are often the one request drawn twice, so the largest counts.
    const next = { reads: Math.max(now.reads, reads), writes: Math.max(now.writes, writes) };
    if (next.reads === now.reads && next.writes === now.writes && load.has(id)) return;
    load.set(id, next);
    waiting.push(id);
  };
  for (const client of clients) {
    for (const edge of links.out.get(client.id)!) give(edge.to, start.reads * share, start.writes * share);
  }
  // What a part passes on along its arrows, with a cache taking its share of the reads.
  const pass = (node: GraphNode, here: { reads: number; writes: number }, edges: readonly GraphEdge[]) => {
    const fronted = edges.some((edge) => links.byId.get(edge.to)?.kind === 'cache');
    const misses = node.kind === 'cache' || fronted ? 1 - HIT_RATE : 1;
    for (const edge of edges) {
      const target = links.byId.get(edge.to)!;
      if (edge.mode === 'async' && !isQueue(target)) continue;
      const thinned = isStore(target) || (!isQueue(target) && node.kind === 'cache');
      give(target.id, here.reads * (thinned ? misses : 1), here.writes);
    }
  };
  for (let step = 0; step < 1000 && waiting.length; step++) {
    const id = waiting.shift()!;
    const node = links.byId.get(id)!;
    // Past a queue, work is taken off at the reader's pace, so what follows is not judged.
    if (isQueue(node) || isStore(node) || isClient(node)) continue;
    pass(node, load.get(id)!, links.out.get(id) ?? []);
  }
  return load;
}

/** How much a part can take: by its own words when it has them, else by its kind, with its copies and shards. */
function capacities(
  node: GraphNode,
  figure: NonNullable<(typeof TYPICAL)[string]>,
  links: Links,
  input: ReviewInput,
) {
  const shards = Math.max(1, node.shards ?? 1, spokenCopies(node).shards);
  const total = copies(node, links, input) * shards;
  const stated = statedCapacity(node.capacity);
  return {
    total,
    stated,
    readCapacity: stated ?? figure.qps * total,
    // A copy of a store takes more reads, not more writes; a shard takes more of both.
    writeCapacity: stated ?? (figure.writes ?? figure.qps) * shards,
  };
}

/** What to add to a part that is overloaded: with a store, whichever of the writes and the reads it falls short on. */
const adviceFor = (stores: boolean, byWrites: boolean): string => {
  if (!stores) return 'requests';
  return byWrites ? 'writes' : 'reads';
};

function overloaded(input: ReviewInput, links: Links, load: Analysis['load']): Problem[] {
  const found: (Problem & { ratio: number })[] = [];
  for (const node of input.graph.nodes) {
    const figure = TYPICAL[node.kind];
    const here = load.get(node.id);
    if (!figure || figure.load === false || !here || isReplica(node)) continue;
    const { total, stated, readCapacity, writeCapacity } = capacities(node, figure, links, input);
    const stores = isStore(node);
    const ratio = stores
      ? Math.max(here.reads / readCapacity, here.writes / writeCapacity)
      : (here.reads + here.writes) / readCapacity;
    if (ratio <= OVER) continue;
    const one = stated ? stated / total : figure.qps;
    const need = Math.ceil((here.reads + here.writes) / one);
    found.push({
      id: 'overloaded',
      targets: [node.id],
      values: {
        name: name(node),
        load: count(here.reads + here.writes),
        one: count(one),
        have: total,
        need,
        advice: adviceFor(stores, ratio === here.writes / writeCapacity),
      },
      ratio,
    });
  }
  return found
    .toSorted((a, b) => b.ratio - a.ratio)
    .slice(0, 3)
    .map(({ id, targets, values }) => ({ id, targets, values }));
}

/** Everything the clients can reach, optionally with one part taken away. */
function reach(input: ReviewInput, links: Links, without?: string): Set<string> {
  const seen = new Set<string>();
  const waiting = input.graph.nodes.filter((node) => isClient(node) && node.id !== without).map((n) => n.id);
  for (const id of waiting) seen.add(id);
  for (const id of waiting) {
    for (const edge of links.out.get(id) ?? []) {
      if (edge.to === without || seen.has(edge.to)) continue;
      seen.add(edge.to);
      waiting.push(edge.to);
    }
  }
  return seen;
}

const PASSIVE = new Set(['monitoring', 'logging', 'secrets', 'service_discovery', 'config_store']);

function singlePoints(input: ReviewInput, links: Links): Problem[] {
  const before = reach(input, links);
  const found: (Problem & { lost: number })[] = [];
  for (const node of input.graph.nodes) {
    if (isClient(node) || !before.has(node.id) || PASSIVE.has(node.kind) || !TYPICAL[node.kind]) continue;
    // A second copy, or a replica drawn beside it, carries on.
    if (copies(node, links, input) > 1) continue;
    const after = reach(input, links, node.id);
    const lost = input.graph.nodes.filter(
      (other) =>
        other.id !== node.id &&
        before.has(other.id) &&
        !after.has(other.id) &&
        (isStore(other) || other.kind === 'cache' || ['service', 'monolith'].includes(other.kind)),
    );
    if (!lost.length) continue;
    const more = lost.length > 3 ? ` and ${lost.length - 3} more` : '';
    found.push({
      id: 'single_point',
      targets: [node.id, ...lost.map((one) => one.id).slice(0, 3)],
      values: {
        name: name(node),
        lost: `${lost.slice(0, 3).map(name).join(', ')}${more}`,
      },
      lost: lost.length,
    });
  }
  return found
    .toSorted((a, b) => b.lost - a.lost)
    .slice(0, 2)
    .map(({ id, targets, values }) => ({ id, targets, values }));
}

/** The tightest time the candidate asked for, in milliseconds, if they gave one. */
export function targetMs(input: ReviewInput): number | undefined {
  const times: number[] = [];
  for (const { text, target } of input.notes.requirements?.nonFunctional ?? []) {
    const said = target ?? '';
    const match = /(\d{1,9}(?:\.\d{1,9})?)\s?(ms|milliseconds?|s|sec|seconds?)\b/i.exec(said);
    if (!match) continue;
    if (!/latency|respon|redirect|fast|slow|time|p9\d|read|load/i.test(`${text} ${said}`)) continue;
    const value = Number(match[1]) * (match[2]!.toLowerCase().startsWith('m') ? 1 : 1000);
    times.push(value);
  }
  return times.length ? Math.min(...times) : undefined;
}

/** The longest chain of calls from a client that each wait for an answer, and what it adds up to. */
function slowest(input: ReviewInput, links: Links): { ms: number; path: string[] } | undefined {
  let best: { ms: number; path: string[] } | undefined;
  const walk = (id: string, path: string[], ms: number) => {
    const node = links.byId.get(id)!;
    const here = ms + (TYPICAL[node.kind]?.ms ?? 0) + (path.length ? HOP_MS : 0);
    const now = [...path, id];
    if (!best || here > best.ms) best = { ms: here, path: now };
    // A store or a client ends a path, and so does any part already on it.
    if (isStore(node) || (isClient(node) && path.length)) return;
    const edges = (links.out.get(id) ?? []).filter((edge) => edge.mode === 'sync' && !now.includes(edge.to));
    const cache = edges.some((edge) => links.byId.get(edge.to)?.kind === 'cache');
    for (const edge of edges) {
      const target = links.byId.get(edge.to)!;
      // Looked for in the cache first, and the store asked on a miss.
      const extra = cache && isStore(target) ? (TYPICAL.cache?.ms ?? 0) + HOP_MS : 0;
      if (isQueue(target)) continue;
      walk(edge.to, now, here + extra);
    }
  };
  for (const node of input.graph.nodes.filter(isClient)) walk(node.id, [], 0);
  return best;
}

function slowPaths(input: ReviewInput, links: Links): Problem[] {
  const limit = targetMs(input);
  const worst = limit === undefined ? undefined : slowest(input, links);
  if (limit === undefined || !worst || worst.ms <= limit) return [];
  return [
    {
      id: 'slow_path',
      targets: worst.path,
      values: {
        ms: Math.round(worst.ms),
        limit,
        steps: worst.path.map((id) => name(links.byId.get(id)!)).join(', then '),
      },
    },
  ];
}

export function analyse(input: ReviewInput): Analysis {
  const links = linksOf(input);
  const start = peaks(input);
  const load = start ? spread(input, links, start) : new Map<string, { reads: number; writes: number }>();
  return {
    loaded: start !== undefined,
    load,
    problems: [
      ...(start ? overloaded(input, links, load) : []),
      ...singlePoints(input, links),
      ...slowPaths(input, links),
    ],
  };
}

/** How much a criterion of the design may score with problems in it: full marks are kept for a design that holds up. */
export const problemCap = (problems: readonly Problem[]): number => (problems.length ? 3 : 4);

const done = new WeakMap<ReviewInput, Analysis>();
/** The same input is asked about once for each step. */
export function analysed(input: ReviewInput): Analysis {
  let known = done.get(input);
  if (!known) {
    known = analyse(input);
    done.set(input, known);
  }
  return known;
}
