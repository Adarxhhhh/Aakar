/** The order things happen in, read from the edges: for the flow summary and the depth lint. */
import type { GraphEdge, GraphNode } from './types.ts';

export interface Layers {
  /** The nodes in an order in which every kept edge runs forwards. */
  order: string[];
  /** The edges that are left once those closing a circle are dropped. */
  next: Map<string, string[]>;
}

/** Whether there is a way from one node to another. */
function reaches(next: ReadonlyMap<string, readonly string[]>, from: string, to: string): boolean {
  const seen = new Set([from]);
  const waiting = [from];
  while (waiting.length) {
    const id = waiting.pop()!;
    if (id === to) return true;
    for (const other of next.get(id) ?? []) {
      if (seen.has(other)) continue;
      seen.add(other);
      waiting.push(other);
    }
  }
  return false;
}

/**
 * Walks the synchronous edges depth first from the clients, dropping those that lead back, then adds
 * each asynchronous edge that closes no circle.
 */
export function layered(nodes: readonly GraphNode[], edges: readonly GraphEdge[]): Layers {
  const next = new Map<string, string[]>(nodes.map((node) => [node.id, []]));
  const out = new Map<string, string[]>(nodes.map((node) => [node.id, []]));
  const entered = new Set<string>();
  for (const edge of edges) {
    if (edge.mode !== 'sync') continue;
    out.get(edge.from)!.push(edge.to);
    if (edge.from !== edge.to) entered.add(edge.to);
  }
  const rank = (node: GraphNode) => {
    if (node.kind.startsWith('client_')) return 0;
    return entered.has(node.id) ? 2 : 1;
  };
  const open = new Set<string>();
  const done = new Set<string>();
  const finished: string[] = [];
  for (const root of [...nodes].sort((a, b) => rank(a) - rank(b))) {
    if (done.has(root.id)) continue;
    // A stack of its own, so that a very long chain cannot run out of the language's.
    const stack = [{ id: root.id, at: 0 }];
    open.add(root.id);
    while (stack.length) {
      const top = stack.at(-1)!;
      const to = out.get(top.id)![top.at++];
      if (to === undefined) {
        stack.pop();
        open.delete(top.id);
        done.add(top.id);
        finished.push(top.id);
        continue;
      }
      if (open.has(to)) continue;
      next.get(top.id)!.push(to);
      if (!done.has(to)) {
        open.add(to);
        stack.push({ id: to, at: 0 });
      }
    }
  }
  for (const edge of edges) {
    if (edge.mode === 'async' && !reaches(next, edge.to, edge.from)) next.get(edge.from)!.push(edge.to);
  }
  return { order: sorted(nodes, next), next };
}

/** Each node after everything that leads to it. */
function sorted(nodes: readonly GraphNode[], next: ReadonlyMap<string, readonly string[]>): string[] {
  const waiting = new Map(nodes.map((node) => [node.id, 0]));
  for (const list of next.values()) for (const id of list) waiting.set(id, waiting.get(id)! + 1);
  const order = nodes.filter((node) => !waiting.get(node.id)).map((node) => node.id);
  for (const id of order) {
    for (const other of next.get(id)!) {
      const left = waiting.get(other)! - 1;
      waiting.set(other, left);
      if (!left) order.push(other);
    }
  }
  return order;
}

/** How a node reads in the summary: its kind, or its words where the kind says nothing. */
const nameOf = (node: GraphNode): string =>
  node.kind === 'generic_box' && node.label ? `"${node.label.replace(/\s+/g, ' ').slice(0, 40)}"` : node.kind;

function listed(names: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].map(([name, count]) => (count > 1 ? `${name} x${count}` : name)).join(', ');
}

/** Such as `client_web -> cdn -> service -> cache, db_sql`, one chain for each joined group. */
export function flowSummary(nodes: readonly GraphNode[], edges: readonly GraphEdge[]): string {
  const { order, next } = layered(nodes, edges);
  const depth = new Map(order.map((id) => [id, 0]));
  for (const id of order) {
    for (const other of next.get(id)!) depth.set(other, Math.max(depth.get(other)!, depth.get(id)! + 1));
  }
  // Which group each node is in, edges taken both ways.
  const beside = new Map<string, string[]>();
  const join = (a: string, b: string) => {
    const list = beside.get(a);
    if (list) list.push(b);
    else beside.set(a, [b]);
  };
  for (const { from, to } of edges) {
    join(from, to);
    join(to, from);
  }
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const seen = new Set<string>();
  const groups: { client: boolean; text: string }[] = [];
  for (const node of nodes) {
    if (seen.has(node.id) || !beside.has(node.id)) continue;
    const members = [node.id];
    seen.add(node.id);
    for (const id of members) {
      for (const other of beside.get(id)!) {
        if (seen.has(other)) continue;
        seen.add(other);
        members.push(other);
      }
    }
    const inGroup = new Set(members);
    const layers: string[][] = [];
    for (const other of nodes) {
      if (inGroup.has(other.id)) (layers[depth.get(other.id)!] ??= []).push(nameOf(other));
    }
    groups.push({
      client: members.some((id) => byId.get(id)!.kind.startsWith('client_')),
      text: layers.filter(Boolean).map(listed).join(' -> '),
    });
  }
  return groups
    .sort((a, b) => Number(b.client) - Number(a.client))
    .map((group) => group.text)
    .join('; ');
}
