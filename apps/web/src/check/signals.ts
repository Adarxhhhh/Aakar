/**
 * The checks that apply to every problem (section 10.6). Each framework file says which of them
 * stand for each criterion.
 */
import type { Signal } from '../interview/frameworks.ts';
import type { ReviewInput, SceneGraph } from '../serialize/types.ts';
import type { Corpus, Unit } from './corpus.ts';
import type { Seen } from './match.ts';
import { phrase, says } from './words.ts';

export interface SignalContext {
  input: ReviewInput;
  corpus: Corpus;
  /** The step's notes and whatever was put on the board during it. */
  own: readonly Unit[];
  /** Deep dives needed for full marks at this level. */
  dives: number;
}

const value = (count: number, full: number, part = 1): Seen['value'] => {
  if (count >= full) return 1;
  return count >= part ? 0.5 : 0;
};
const seen = (count: number, full: number, part = 1, targets: string[] = []): Seen => ({
  value: value(count, full, part),
  targets,
});

const phrases = (list: readonly string[]) => list.map(phrase);
const TRADE_OFF = phrases([
  'because',
  'instead of',
  'at the cost of',
  'versus',
  'vs',
  'trade off',
  'rather than',
  'so that',
  'tradeoff',
]);
const FAILURE = phrases([
  'fail',
  'failure',
  'retry',
  'timeout',
  'failover',
  'replica',
  'backup',
  'monitoring',
  'alert',
  'backpressure',
  'circuit breaker',
  'dead letter',
]);
const SAFETY = phrases([
  'authentication',
  'token',
  'idempotency',
  'pagination',
  'paginate',
  'cursor',
  'rate limit',
]);
const SCOPE = phrases(['out of scope', 'not in scope', 'assume', 'assumption', 'later', 'will not']);
const RELATIONS = phrases(['has', 'have', 'belongs to', 'many', 'owns', 'references', 'per', 'one to']);
const IDENTIFIERS = phrases(['id', 'key', 'uuid', 'identifier']);

/** How many of the phrases are said somewhere in the units. */
const count = (units: readonly Unit[], list: readonly string[]) =>
  list.filter((one) => units.some((unit) => says(unit.words, [one]))).length;

/** Lines that read as an endpoint: a verb and something, or a path. */
const endpoints = (units: readonly Unit[]) =>
  units.filter(
    ({ text }) =>
      /^\s*(?:GET|POST|PUT|PATCH|DELETE|RPC|WS)\s+\S/i.test(text) || /(?:^|\s)\/[\w{:]/.test(text),
  );

// Case matters: "/getUser" and "/get-user" name an action, and "/address" does not.
const VERB_PATH = /\/(?:get|create|update|delete|add|remove|fetch)(?:[A-Z_-]\w*)?(?=[/?\s]|$)/;

const isStore = (kind: string) =>
  kind.startsWith('db_') || ['cache', 'object_store', 'file_system', 'data_warehouse'].includes(kind);

/** Whether arrows lead from a client to somewhere data is kept. */
function clientToStore({ nodes, edges }: SceneGraph): { found: boolean; client: boolean; store: boolean } {
  const next = new Map<string, string[]>(nodes.map((node) => [node.id, []]));
  for (const { from, to, bidirectional } of edges) {
    next.get(from)?.push(to);
    if (bidirectional) next.get(to)?.push(from);
  }
  const clients = nodes.filter((node) => node.kind.startsWith('client_')).map((node) => node.id);
  const stores = new Set(nodes.filter((node) => isStore(node.kind)).map((node) => node.id));
  const reached = new Set(clients);
  for (const id of reached) for (const other of next.get(id) ?? []) reached.add(other);
  return {
    found: [...reached].some((id) => stores.has(id)),
    client: clients.length > 0,
    store: stores.size > 0,
  };
}

/** A few of them, to point at; more would fill the panel. */
const few = (items: readonly { id: string }[]) => items.slice(0, 8).map((item) => item.id);
const lintTargets = (input: ReviewInput, ...ids: string[]) =>
  input.lints.flatMap((lint) => (ids.includes(lint.id) ? lint.targets : [])).slice(0, 8);
const lintCount = (input: ReviewInput, ...ids: string[]) =>
  input.lints.filter((lint) => ids.includes(lint.id)).length;

/**
 * The checks of how full, how tidy or how joined up a board is, which say nothing about whether the design
 * suits its problem. Where a problem has a list of expected parts they are tips, and count for nothing:
 * the list's own flows say which path matters.
 */
export const FORM: ReadonlySet<Signal> = new Set([
  'points',
  'drawn',
  'path',
  'endpoints',
  'clean_paths',
  'flow_written',
  'labelled_edges',
  'connected',
  'topics',
]);

// The notes that are sent leave out whatever is empty, so no list here can be counted on.
export const SIGNAL_CHECKS: Record<Signal, (context: SignalContext) => Seen> = {
  points: ({ own }) => seen(own.length, 3),
  numbers: ({ own }) => seen(own.filter((unit) => /\d/.test(unit.text)).length, 2),
  estimates: ({ input }) => ({
    value: input.lints.some((lint) => lint.id === 'estimates_missing') ? 0 : 1,
    targets: [],
  }),
  scope: ({ input, own }) => {
    const form = input.notes.requirements;
    const parts = [form?.outOfScope, form?.assumptions, form?.clarifyingQs].filter(
      (list) => list?.length,
    ).length;
    const said = count(own, SCOPE) + Number(own.some((unit) => unit.text.includes('?')));
    return seen(Math.max(parts, said), 2);
  },
  relations: ({ own }) => seen(count(own, RELATIONS), 2),
  identifiers: ({ input, own }) => {
    const fields = input.notes.core_entities?.entities?.some((entity) => entity.keyFields?.length);
    return { value: fields || count(own, IDENTIFIERS) ? 1 : 0, targets: [] };
  },
  endpoints: ({ own }) => seen(endpoints(own).length, 3),
  clean_paths: ({ own }) => {
    const lines = endpoints(own);
    const clean = lines.filter((unit) => !VERB_PATH.test(unit.text)).length;
    if (!lines.length) return { value: 0, targets: [] };
    return seen(clean, lines.length, Math.ceil(lines.length / 2));
  },
  contracts: ({ input, own }) => {
    const rows = input.notes.api?.endpoints ?? [];
    const shaped = rows.filter((row) => row.request || row.response).length;
    return seen(shaped + count(own, phrases(['returns', 'request', 'response', 'body'])), 2);
  },
  safety: ({ input, own }) => {
    const form = [input.notes.api?.auth, input.notes.api?.pagination].filter(Boolean).length;
    return seen(Math.max(form, count(own, SAFETY)), 2);
  },
  flow_written: ({ input, own }) => {
    const numbered = input.graph.edges.filter((edge) => edge.seq !== undefined);
    return seen(
      Math.max(own.length, numbered.length),
      3,
      1,
      numbered.slice(0, 8).map((edge) => edge.id),
    );
  },
  async_or_failure: ({ input, own }) => {
    const later = input.graph.edges.filter((edge) => edge.mode === 'async').map((edge) => edge.id);
    const half = Number(later.length > 0) + Number(count(own, FAILURE) > 0);
    return seen(half, 2, 1, later.slice(0, 8));
  },
  drawn: ({ input }) => seen(input.graph.nodes.length, 4, 2, few(input.graph.nodes)),
  path: ({ input }) => {
    const { found, client, store } = clientToStore(input.graph);
    if (found) return { value: 1, targets: [] };
    return { value: client || store ? 0.5 : 0, targets: [] };
  },
  labelled_edges: ({ input }) => {
    const { edges } = input.graph;
    const said = edges.filter((edge) => edge.label || edge.protocol);
    const share = edges.length ? said.length / edges.length : 0;
    const found = seen(share, 0.7, 0.3);
    // Short of the mark, the arrows with nothing on them are the ones to go to.
    const bare = edges.filter((edge) => !edge.label && !edge.protocol);
    return { ...found, targets: few(found.value === 1 ? said : bare) };
  },
  connected: ({ input }) => {
    if (!input.graph.edges.length) return { value: 0, targets: lintTargets(input, 'orphan_node') };
    const loose = lintCount(input, 'orphan_node', 'dangling_arrow');
    if (!loose) return { value: 1, targets: [] };
    return { value: loose <= 2 ? 0.5 : 0, targets: lintTargets(input, 'orphan_node', 'dangling_arrow') };
  },
  reasons: ({ input, own }) => {
    const reasoned = input.notes.high_level_design?.decisions?.filter((one) => one.reason) ?? [];
    // A decision's reason counts where the step being judged is the one it was written in.
    const written = reasoned.filter((one) => own.some((unit) => unit.text === one.reason)).length;
    return seen(Math.max(written, count(own, TRADE_OFF)), 2);
  },
  redundancy: ({ input }) => {
    if (input.graph.nodes.length < 3) return { value: 0, targets: [] };
    const single = input.lints.filter((lint) => lint.id.startsWith('single_instance'));
    if (!single.length) return { value: 1, targets: [] };
    return {
      value: single.length === 1 ? 0.5 : 0,
      targets: single.flatMap((lint) => lint.targets).slice(0, 8),
    };
  },
  topics: ({ input, dives }) => {
    const written =
      input.notes.deep_dives?.topics?.filter((topic) => topic.notes || topic.tradeoffs).length ?? 0;
    const framed = input.graph.zones.filter((zone) => zone.kind === 'deep_dive' && zone.members.length);
    return seen(Math.max(written, framed.length), dives, 1, framed.map((zone) => zone.id).slice(0, 8));
  },
  failures: ({ own }) => seen(count(own, FAILURE), 2),
};
