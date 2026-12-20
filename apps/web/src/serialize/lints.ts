/**
 * The local findings about a board's structure (section 8.4), computed for free. The wording is in
 * the locale file; it is calm and neutral.
 */
import type { Notes } from '../files/notes.ts';
import type { Framework } from '../interview/frameworks.ts';
import en from '../locales/en.json' with { type: 'json' };
import { componentOf } from '../palette/catalogue.ts';
import { layered } from './flow.ts';
import type { LooseArrow } from './graph.ts';
import type { GraphEdge, GraphNode, LintFinding, SceneGraph } from './types.ts';

export type LintId = keyof typeof en.lints;

export interface LintSource {
  graph: SceneGraph;
  loose: readonly LooseArrow[];
  notes: Notes;
  framework: Framework;
  /** Seconds spent on each step, and how long the session is meant to take. */
  perStepSec: Readonly<Record<string, number>>;
  durationMin: number | null;
  /** The steps with words of their own on the board. */
  written: ReadonlySet<string>;
  /** Whether capacity was worked out, in the calculator or in a box on the board. */
  estimated: boolean;
}

const SEVERITY = {
  empty_board: 'error',
  unlabelled_node: 'warn',
  dangling_arrow: 'warn',
  orphan_node: 'info',
  no_client: 'warn',
  no_entry_point: 'info',
  datastore_without_writer: 'warn',
  single_instance_datastore: 'info',
  single_instance_entry: 'info',
  unlabelled_edges_ratio: 'info',
  sync_chain_depth: 'info',
  async_without_consumer: 'warn',
  step_notes_empty: 'warn',
  estimates_missing: 'info',
  time_overrun: 'info',
  unknown_kind_ratio: 'info',
} as const satisfies Record<LintId, LintFinding['severity']>;

const COMPUTE = new Set(['service', 'monolith', 'serverless_fn', 'ml_service']);
const ENTRY = new Set(['load_balancer', 'api_gateway', 'reverse_proxy', 'cdn']);
const QUEUES = new Set(['queue', 'pubsub_topic', 'stream_log', 'event_bus']);
const MOST_HOPS = 4;
const OVERRUN = 1.5;
const MOST_UNKNOWN = 0.4;

const isDatastore = (kind: string) => {
  const group = componentOf(kind)?.group;
  return group === 'data' || group === 'cache';
};

/** A database or cache, as against files and warehouses, which are not scaled by copies. */
const isReplicated = (kind: string) => kind.startsWith('db_') || kind === 'cache';

const isReplica = (node: GraphNode) =>
  node.role === 'replica' || node.role === 'standby' || /\breplicas?\b/i.test(node.label);

/** How a node is spoken of: by its words, or as what it is. */
function spokenOf(node: GraphNode): string {
  if (node.label) {
    const words = node.label.replace(/\s+/g, ' ');
    const short = words.length > 40 ? `${words.slice(0, 39)}…` : words;
    return `“${short}”`;
  }
  const name = componentOf(node.kind)?.name ?? 'component';
  // "Cache" reads as "the cache", while "API gateway" keeps its capitals.
  return `the ${/^.[A-Z]/.test(name) ? name : name.charAt(0).toLowerCase() + name.slice(1)}`;
}

function finding(
  id: LintId,
  targets: readonly string[],
  values: Readonly<Record<string, string | number>> = {},
  { words, stepId }: { words?: string; stepId?: string } = {},
): LintFinding {
  const message = (words ?? en.lints[id]).replace(/\{\{(\w+)\}\}/g, (_, key) => String(values[key]));
  // A sentence starts with a capital even where its first word is a name that was filled in.
  return {
    id,
    severity: SEVERITY[id],
    message: message.charAt(0).toUpperCase() + message.slice(1),
    targets: [...targets],
    ...(stepId ? { stepId } : {}),
  };
}

const ids = (nodes: readonly GraphNode[]) => nodes.map((node) => node.id);

/** Which nodes each node has edges from and to; a two-way edge counts both ways. */
function neighbours(graph: SceneGraph) {
  const from = new Map<string, string[]>(graph.nodes.map((node) => [node.id, []]));
  const into = new Map<string, string[]>(graph.nodes.map((node) => [node.id, []]));
  for (const edge of graph.edges) {
    from.get(edge.from)!.push(edge.to);
    into.get(edge.to)!.push(edge.from);
    if (!edge.bidirectional) continue;
    from.get(edge.to)!.push(edge.from);
    into.get(edge.from)!.push(edge.to);
  }
  return { from, into };
}

type Links = ReturnType<typeof neighbours>;

function labelsAndArrows({ graph, loose }: LintSource, links: Links): LintFinding[] {
  const found: LintFinding[] = [];
  const unlabelled = graph.nodes.filter((node) => !node.label);
  if (unlabelled.length === 1) found.push(finding('unlabelled_node', ids(unlabelled)));
  else if (unlabelled.length) {
    const words = en.lintVariants.unlabelled_nodes;
    found.push(finding('unlabelled_node', ids(unlabelled), { count: unlabelled.length }, { words }));
  }
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  for (const arrow of loose) {
    const node = arrow.near ? byId.get(arrow.near) : undefined;
    const targets = node ? [arrow.id, node.id] : [arrow.id];
    const extra = { stepId: arrow.stepId, ...(node ? {} : { words: en.lintVariants.dangling_both }) };
    found.push(finding('dangling_arrow', targets, node ? { name: spokenOf(node) } : {}, extra));
  }
  for (const node of graph.nodes) {
    if (links.from.get(node.id)!.length || links.into.get(node.id)!.length) continue;
    found.push(finding('orphan_node', [node.id], { name: spokenOf(node) }, { stepId: node.stepId }));
  }
  return found;
}

/** Whether there is a client, and how requests from it come in. */
function entry({ graph }: LintSource, links: Links): LintFinding[] {
  const clients = graph.nodes.filter((node) => node.kind.startsWith('client_'));
  if (!clients.length) return [finding('no_client', [])];
  const services = graph.nodes.filter((node) => COMPUTE.has(node.kind));
  if (!services.length) return [];
  if (!graph.nodes.some((node) => ENTRY.has(node.kind))) return [finding('no_entry_point', ids(services))];
  // Which services a client can reach without passing anything that stands in front of them.
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const seen = new Set(ids(clients));
  const waiting = [...seen];
  for (const id of waiting) {
    for (const other of links.from.get(id)!) {
      if (seen.has(other) || ENTRY.has(byId.get(other)!.kind)) continue;
      seen.add(other);
      if (!COMPUTE.has(byId.get(other)!.kind)) waiting.push(other);
    }
  }
  const bare = services.filter((node) => seen.has(node.id));
  return bare.length ? [finding('no_entry_point', ids(bare))] : [];
}

/** Whether a database or cache stands with no copy of itself. */
function unreplicated(
  node: GraphNode,
  links: Links,
  byId: ReadonlyMap<string, GraphNode>,
  replicatedKinds: ReadonlySet<string>,
): boolean {
  if (!isReplicated(node.kind) || isReplica(node) || replicatedKinds.has(node.kind)) return false;
  const beside = [...links.from.get(node.id)!, ...links.into.get(node.id)!];
  return !beside.some((id) => isReplica(byId.get(id)!));
}

/** Stores that nothing writes to, and entries and stores there is only one of. */
function alone({ graph }: LintSource, links: Links): LintFinding[] {
  const found: LintFinding[] = [];
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const replicatedKinds = new Set(graph.nodes.filter(isReplica).map((node) => node.kind));
  for (const node of graph.nodes) {
    const name = spokenOf(node);
    const extra = { stepId: node.stepId };
    if (isDatastore(node.kind) && !links.into.get(node.id)!.length) {
      found.push(finding('datastore_without_writer', [node.id], { name }, extra));
    }
    if ((node.replicas ?? 1) > 1) continue;
    if (ENTRY.has(node.kind) && node.kind !== 'cdn' && node.kind !== 'reverse_proxy') {
      found.push(finding('single_instance_entry', [node.id], { name }, extra));
    }
    if (unreplicated(node, links, byId, replicatedKinds)) {
      found.push(finding('single_instance_datastore', [node.id], { name }, extra));
    }
  }
  return found;
}

/** Queues and streams that lack a sender or a reader. */
function halfQueues({ graph }: LintSource, links: Links): LintFinding[] {
  const found: LintFinding[] = [];
  for (const node of graph.nodes) {
    if (!QUEUES.has(node.kind)) continue;
    const produced = links.into.get(node.id)!.length;
    const consumed = links.from.get(node.id)!.length;
    if (produced && consumed) continue;
    let words: string = en.lints.async_without_consumer;
    if (!produced) words = consumed ? en.lintVariants.no_producer : en.lintVariants.no_producer_or_consumer;
    const extra = { words, stepId: node.stepId };
    found.push(finding('async_without_consumer', [node.id], { name: spokenOf(node) }, extra));
  }
  return found;
}

function stores(source: LintSource, links: Links): LintFinding[] {
  return [...alone(source, links), ...halfQueues(source, links)];
}

/** The most calls from a client to each node that one reaches, and the node before it on that path. */
function hopsFromClients(nodes: readonly GraphNode[], edges: readonly GraphEdge[]) {
  const { order, next } = layered(nodes, edges);
  const hops = new Map<string, number>();
  const before = new Map<string, string>();
  for (const node of nodes) if (node.kind.startsWith('client_')) hops.set(node.id, 0);
  for (const id of order) {
    const so = hops.get(id);
    if (so === undefined) continue;
    for (const other of next.get(id)!) {
      if ((hops.get(other) ?? -1) >= so + 1) continue;
      hops.set(other, so + 1);
      before.set(other, id);
    }
  }
  return { hops, before };
}

/** The longest chain of synchronous calls from a client to where data is kept. */
function depth({ graph }: LintSource): LintFinding[] {
  const sync = graph.edges.filter((edge) => edge.mode === 'sync');
  const { hops, before } = hopsFromClients(graph.nodes, sync);
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  let deepest: string | undefined;
  for (const node of graph.nodes) {
    const count = hops.get(node.id) ?? 0;
    if (count > MOST_HOPS && isDatastore(node.kind) && count > (hops.get(deepest ?? '') ?? 0)) {
      deepest = node.id;
    }
  }
  if (!deepest) return [];
  const path = [deepest];
  while (before.has(path[0]!)) path.unshift(before.get(path[0]!)!);
  const values = { name: spokenOf(byId.get(deepest)!), count: hops.get(deepest)! };
  return [finding('sync_chain_depth', path, values)];
}

function ratios({ graph }: LintSource): LintFinding[] {
  const found: LintFinding[] = [];
  const bare = graph.edges.filter((edge) => !edge.label && !edge.protocol);
  if (bare.length * 2 > graph.edges.length) {
    const targets = bare.map((edge) => edge.id);
    found.push(finding('unlabelled_edges_ratio', targets));
  }
  return found;
}

/** Whether a step's notes say anything at all; a calculator's numbers alone are not notes. */
function noted(notes: Notes, stepId: string): boolean {
  const says = (value: unknown): boolean => {
    if (typeof value === 'string') return value.trim() !== '';
    if (value === null || typeof value !== 'object') return false;
    return Object.entries(value).some(([key, item]) => key !== 'estimates' && key !== 'method' && says(item));
  };
  return says((notes as Record<string, unknown>)[stepId]) || says(notes.custom?.[stepId]);
}

function process(source: LintSource): LintFinding[] {
  const { framework, notes, written, perStepSec, durationMin } = source;
  const found: LintFinding[] = [];
  for (const step of framework.steps) {
    if (!framework.notedSteps.includes(step.id) || noted(notes, step.id) || written.has(step.id)) continue;
    found.push(finding('step_notes_empty', [], { step: step.title }, { stepId: step.id }));
  }
  if (!source.estimated) found.push(finding('estimates_missing', []));
  if (durationMin) {
    for (const step of framework.steps) {
      const meant = durationMin * 60 * step.timeShare;
      const took = perStepSec[step.id] ?? 0;
      if (took <= meant * OVERRUN) continue;
      const values = { step: step.title, percent: Math.round((took / meant) * 100) };
      found.push(finding('time_overrun', [], values, { stepId: step.id }));
    }
  }
  return found;
}

export function lint(source: LintSource): LintFinding[] {
  const { graph } = source;
  // With nothing drawn, every finding about the drawing would say the same thing again.
  if (!graph.nodes.length) return [finding('empty_board', []), ...process(source)];
  const links = neighbours(graph);
  const unknown = graph.nodes.filter((node) => node.kind === 'generic_box');
  return [
    ...labelsAndArrows(source, links),
    ...entry(source, links),
    ...stores(source, links),
    ...ratios(source),
    ...depth(source),
    ...process(source),
    ...(unknown.length > graph.nodes.length * MOST_UNKNOWN
      ? [finding('unknown_kind_ratio', ids(unknown))]
      : []),
  ];
}
