/** The board as a tree (section 13.8): zones and what they hold, then connections and remarks. */
import { componentOf } from '../palette/catalogue.ts';
import type { BuiltGraph } from './graph.ts';
import type { GraphNode } from './types.ts';

export interface OutlineItem {
  /** The element's id, or the name of a group. */
  key: string;
  type: 'zone' | 'node' | 'edge' | 'loose' | 'annotation' | 'group';
  /** The `n`, `e`, `z`, `a` or `d` id; none for a group. */
  ref?: string;
  /** Its words; empty when it has none. */
  name: string;
  /** For a node, what it is. */
  kind?: string;
  /** For an edge, what it joins. */
  from?: string;
  to?: string;
  bidirectional?: boolean;
  children?: OutlineItem[];
}

export type OutlineGroup = 'connections' | 'loose' | 'annotations';

export function outlineOf({ graph, ids, loose }: BuiltGraph): OutlineItem[] {
  const named = (node: GraphNode) => node.label.replace(/\s+/g, ' ') || (componentOf(node.kind)?.name ?? '');
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const nodeItem = (node: GraphNode): OutlineItem => ({
    key: ids[node.id]!,
    type: 'node',
    ref: node.id,
    name: named(node),
    kind: node.kind,
  });

  const inZone = new Map<string, OutlineItem[]>(graph.zones.map((zone) => [zone.id, []]));
  for (const node of graph.nodes) if (node.zoneId) inZone.get(node.zoneId)!.push(nodeItem(node));

  const zones: OutlineItem[] = graph.zones.map((zone) => ({
    key: ids[zone.id]!,
    type: 'zone',
    ref: zone.id,
    name: zone.name,
    // Under the smallest zone that holds it, so that nothing is listed twice.
    children: inZone.get(zone.id)!,
  }));
  const nodes = graph.nodes.filter((node) => !node.zoneId).map(nodeItem);

  const group = (key: OutlineGroup, children: OutlineItem[]): OutlineItem[] =>
    children.length ? [{ key, type: 'group', name: '', children }] : [];

  const edges: OutlineItem[] = graph.edges.map((edge) => ({
    key: ids[edge.id]!,
    type: 'edge',
    ref: edge.id,
    name: edge.label?.replace(/\s+/g, ' ') ?? '',
    from: named(byId.get(edge.from)!) || edge.from,
    to: named(byId.get(edge.to)!) || edge.to,
    bidirectional: edge.bidirectional,
  }));
  const dangling: OutlineItem[] = loose.map((arrow) => {
    const near = arrow.near ? byId.get(arrow.near)! : undefined;
    return {
      key: ids[arrow.id]!,
      type: 'loose',
      ref: arrow.id,
      name: near ? named(near) || near.id : '',
    };
  });
  const annotations: OutlineItem[] = graph.annotations.map((note) => ({
    key: ids[note.id]!,
    type: 'annotation',
    ref: note.id,
    name: note.text.replace(/\s+/g, ' '),
  }));

  return [
    ...zones,
    ...nodes,
    ...group('connections', edges),
    ...group('loose', dangling),
    ...group('annotations', annotations),
  ];
}

export interface Row {
  item: OutlineItem;
  level: number;
  parent: string | null;
}

/** The rows on show, top to bottom, given which branches are closed. */
export function visibleRows(
  items: readonly OutlineItem[],
  closed: ReadonlySet<string>,
  level = 1,
  parent: string | null = null,
): Row[] {
  return items.flatMap((item) => [
    { item, level, parent },
    ...(item.children && !closed.has(item.key)
      ? visibleRows(item.children, closed, level + 1, item.key)
      : []),
  ]);
}
