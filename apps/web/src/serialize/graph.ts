/**
 * Turns the elements of a board into the SceneGraph (section 8.2). Pure: the same elements give the
 * same graph, whatever order they arrive in.
 */
import {
  boundsOf,
  centre,
  componentMeta,
  edgeMeta,
  outlineDistance,
  SpatialGrid,
  worldPoints,
  type Box,
  type Element,
  type ElementOf,
  type Point,
} from '../engine/index.ts';
import type { Notes } from '../files/notes.ts';
import type { Framework } from '../interview/frameworks.ts';
import { componentOf } from '../palette/catalogue.ts';
import { flowSummary } from './flow.ts';
import { inferKind } from './inference.ts';
import type { GraphAnnotation, GraphEdge, GraphNode, GraphZone, SceneGraph } from './types.ts';

/** Scene units from a shape's outline within which a loose arrow end is taken as joined. */
export const SNAP = 24;
/** Elements whose tops are within one such band read left to right. */
const ROW = 80;
/** Node centres closer than this share a column or a row. */
const CELL = 160;

export interface GraphSource {
  elements: readonly Element[];
  notes: Notes;
  framework: Framework;
}

/** An arrow with an end that joins nothing. It is no edge, but lints point to it. */
export interface LooseArrow {
  /** `d1`, `d2` and so on. */
  id: string;
  /** The node at its other end, if there is one. */
  near?: string;
  stepId: string;
}

export interface BuiltGraph {
  graph: SceneGraph;
  /** Which element each `n`, `e`, `z`, `a` and `d` id stands for. */
  ids: Record<string, string>;
  loose: LooseArrow[];
}

type Arrow = ElementOf<'arrow'>;
type Text = ElementOf<'text'>;
type Frame = ElementOf<'frame'>;
type Shape = ElementOf<'rectangle' | 'diamond' | 'ellipse' | 'image' | 'text'>;

interface End {
  shape: Shape;
  snapped: boolean;
}

interface Joined {
  arrow: Arrow;
  start?: End;
  end?: End;
}

const compare = (a: string, b: string) => Number(a > b) - Number(a < b);

/** Top to bottom in bands, then left to right. */
function reading(a: Element, b: Element): number {
  const [p, q] = [boundsOf(a), boundsOf(b)];
  return Math.round(p.y / ROW) - Math.round(q.y / ROW) || p.x - q.x || p.y - q.y || compare(a.id, b.id);
}

const contains = (box: Box, [x, y]: Point) =>
  x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;

const area = (box: Box) => box.width * box.height;

/** The smallest of some boxes that a test passes. */
const smallest = <T extends Element>(list: readonly T[], fits: (item: T) => boolean): T | undefined =>
  list.reduce<T | undefined>(
    (best, item) => (fits(item) && (!best || area(item) < area(best)) ? item : best),
    undefined,
  );

/**
 * Finds the elements of a list at a place without looking through all of it, so that a very large
 * board stays quick. They come back in the order of the list.
 */
function placed<T extends Element>(list: readonly T[]) {
  const grid = new SpatialGrid();
  const order = new Map(list.map((item, i) => [item.id, i]));
  for (const item of list) grid.set(item.id, boundsOf(item));
  const near = (box: Box): T[] =>
    [...grid.query(box)]
      .map((id) => order.get(id)!)
      .sort((a, b) => a - b)
      .map((i) => list[i]!);
  /** Those whose bounds hold a point. */
  const at = ([x, y]: Point): T[] =>
    near({ x, y, width: 0, height: 0 }).filter((item) => contains(boundsOf(item), [x, y]));
  return { near, at };
}

type Placed<T extends Element> = ReturnType<typeof placed<T>>;

/** The frames an element is in: the one that holds it, and any its centre lies inside. */
function framing(frames: readonly Frame[]): (element: Element) => Frame[] {
  const places = placed(frames);
  const byId = new Map(frames.map((frame) => [frame.id, frame]));
  return (element) => {
    const inside = places.at(centre(boundsOf(element)));
    const own = element.frameId ? byId.get(element.frameId) : undefined;
    return own && !inside.includes(own) ? [...inside, own] : inside;
  };
}

const annotationKind = (element: Element): boolean =>
  componentOf(componentMeta(element)?.kind)?.group === 'annotations';

const isShape = (element: Element): element is Shape =>
  element.type === 'rectangle' ||
  element.type === 'diamond' ||
  element.type === 'ellipse' ||
  element.type === 'image' ||
  element.type === 'text';

/** The words bound to each shape or arrow. */
function boundWords(live: readonly Element[]): Map<string, string> {
  const holders = new Set(live.flatMap((element) => (element.type === 'frame' ? [] : [element.id])));
  const words = new Map<string, string>();
  for (const element of live) {
    if (element.type !== 'text' || !element.containerId || !holders.has(element.containerId)) continue;
    words.set(element.containerId, element.originalText.trim());
  }
  return words;
}

/** Loose words lying wholly inside a shape with none of its own are its label (section 8.2). */
function foldLooseWords(
  texts: readonly Text[],
  shapes: readonly Shape[],
  words: Map<string, string>,
): Set<string> {
  const unnamed = shapes.filter(
    (shape) =>
      (shape.type === 'rectangle' || shape.type === 'diamond' || shape.type === 'ellipse') &&
      !words.has(shape.id) &&
      !annotationKind(shape),
  );
  const found = new Map<string, Text[]>();
  const folded = new Set<string>();
  const places = placed(unnamed);
  for (const text of texts) {
    const box = boundsOf(text);
    const holder = smallest(places.at([box.x, box.y]), (shape) =>
      contains(boundsOf(shape), [box.x + box.width, box.y + box.height]),
    );
    if (!holder) continue;
    const held = found.get(holder.id);
    if (held) held.push(text);
    else found.set(holder.id, [text]);
    folded.add(text.id);
  }
  for (const [id, inside] of found) {
    inside.sort(reading);
    words.set(id, inside.map((text) => text.originalText.trim()).join(' '));
  }
  return folded;
}

/** The shape an unbound end is close enough to: a drawn shape before loose words, then the nearest. */
function snap(point: Point, shapes: Placed<Shape>): Shape | undefined {
  const reach = { x: point[0] - SNAP, y: point[1] - SNAP, width: SNAP * 2, height: SNAP * 2 };
  const near = shapes.near(reach).flatMap((shape) => {
    const distance = outlineDistance(shape, point);
    return distance <= SNAP ? [{ shape, distance }] : [];
  });
  near.sort(
    (a, b) =>
      Number(a.shape.type === 'text') - Number(b.shape.type === 'text') ||
      a.distance - b.distance ||
      area(a.shape) - area(b.shape) ||
      compare(a.shape.id, b.shape.id),
  );
  return near[0]?.shape;
}

/** What each end of an arrow joins, the start being where it comes from. */
function join(arrow: Arrow, shapes: Placed<Shape>, byId: ReadonlyMap<string, Shape>): Joined {
  const points = worldPoints(arrow);
  const at = (binding: Arrow['startBinding'], point: Point): End | undefined => {
    const bound = binding ? byId.get(binding.elementId) : undefined;
    if (bound) return { shape: bound, snapped: false };
    const near = snap(point, shapes);
    return near ? { shape: near, snapped: true } : undefined;
  };
  let start = at(arrow.startBinding, points[0]!);
  let end = at(arrow.endBinding, points.at(-1)!);
  // A loop is meant only when both ends were bound; a short stroke beside one shape is not one.
  if (start && end && start.shape.id === end.shape.id && (start.snapped || end.snapped)) {
    if (start.snapped) start = undefined;
    else end = undefined;
  }
  // With its only head at the start, an arrow points backwards along its points.
  if (arrow.startArrowhead && !arrow.endArrowhead) [start, end] = [end, start];
  return { arrow, start, end };
}

/** The frames that are deep dives: those a topic names, and plain ones drawn in that step. */
function deepDiveFrames({ notes, framework }: GraphSource, frames: readonly Frame[]): Set<string> {
  const named = new Set(notes.deep_dives?.topics.flatMap((topic) => topic.frameId ?? []));
  return new Set(
    frames.flatMap((frame) => {
      const drawn = !componentMeta(frame) && frame.customData?.stepId === framework.deepDiveStepId;
      return named.has(frame.id) || drawn ? [frame.id] : [];
    }),
  );
}

/** Which step each element counts towards. */
function stepper(source: GraphSource, frames: readonly Frame[]): (element: Element) => string {
  const { framework } = source;
  const known = new Set(framework.steps.map((step) => step.id));
  const deep = deepDiveFrames(source, frames);
  const divesOf = framing(frames.filter((frame) => deep.has(frame.id)));
  return (element) => {
    const tagged = element.customData?.stepId;
    if (tagged && known.has(tagged)) return tagged;
    const inside = divesOf(element).length > 0;
    return inside ? framework.deepDiveStepId : framework.untaggedStepId;
  };
}

/** What a shape is: told by the library, guessed from its words, or unknown. */
function classify(shape: Shape, label: string): Pick<GraphNode, 'kind' | 'kindSource'> {
  const kind = componentMeta(shape)?.kind;
  if (componentOf(kind)) return { kind: kind!, kindSource: 'palette' };
  const guessed = shape.type === 'image' ? undefined : inferKind(label);
  return guessed ? { kind: guessed, kindSource: 'inferred' } : { kind: 'generic_box', kindSource: 'unknown' };
}

const DETAILS = [
  'tech',
  'replicas',
  'shards',
  'role',
  'consistency',
  'ttl',
  'partitionKey',
  'capacity',
  'notes',
] as const;

/** The fields that are set, in a fixed order. */
function set<T extends object>(source: T | undefined, keys: readonly (keyof T)[]): Partial<T> {
  return Object.fromEntries(
    keys.flatMap((key) => {
      const value = source?.[key];
      return value === undefined || value === '' ? [] : [[key, value]];
    }),
  ) as Partial<T>;
}

/** The column or row of each value: a new one starts past the reach of the one before. */
function cells(values: readonly number[]): (value: number) => number {
  const starts: number[] = [];
  for (const value of [...values].sort((a, b) => a - b)) {
    if (!starts.length || value - starts.at(-1)! > CELL) starts.push(value);
  }
  return (value) => starts.findLastIndex((start) => start <= value);
}

interface Parts {
  nodes: Shape[];
  notes: Shape[];
}

/** Which shapes are parts of the design and which are remarks on it. */
function sort(shapes: readonly Shape[], words: Map<string, string>, joined: readonly Joined[]): Parts {
  const ends = new Set(joined.flatMap(({ start, end }) => [start?.shape.id, end?.shape.id]));
  const nodes: Shape[] = [];
  const notes: Shape[] = [];
  for (const shape of shapes) {
    if (annotationKind(shape)) notes.push(shape);
    // A picture is a part only if it is used as one.
    else if (shape.type === 'image') {
      if (ends.has(shape.id) || words.has(shape.id)) nodes.push(shape);
    } else if (shape.type === 'text' && !ends.has(shape.id) && !componentMeta(shape)) notes.push(shape);
    else nodes.push(shape);
  }
  nodes.sort(reading);
  notes.sort(reading);
  return { nodes, notes };
}

interface Naming {
  nodeIds: ReadonlyMap<string, string>;
  noteIds: ReadonlyMap<string, string>;
  words: ReadonlyMap<string, string>;
  stepOf: (element: Element) => string;
  /** Takes in the ids given to arrows here. */
  ids: Record<string, string>;
}

/** What an edge's arrow says about it. */
function edgeDetails(arrow: Arrow, label: string | undefined, stepId: string, snapped: boolean) {
  const meta = edgeMeta(arrow);
  return {
    bidirectional: Boolean(arrow.startArrowhead && arrow.endArrowhead),
    ...(label ? { label } : {}),
    ...set(meta, ['protocol']),
    mode: meta?.mode ?? (arrow.strokeStyle === 'dashed' ? 'async' : 'sync'),
    ...set(meta, ['qps', 'payload', 'seq']),
    stepId,
    bindingSource: snapped ? ('snapped' as const) : ('bound' as const),
  };
}

/** The arrows as edges, those with an end in the air, and what each remark points at. */
function connect(
  joined: readonly ReturnType<typeof join>[],
  { nodeIds, noteIds, words, stepOf, ids }: Naming,
) {
  const edges: GraphEdge[] = [];
  const dangling: LooseArrow[] = [];
  const attached = new Map<string, string>();
  for (const { arrow, start, end } of joined) {
    const from = start && nodeIds.get(start.shape.id);
    const to = end && nodeIds.get(end.shape.id);
    const stepId = stepOf(arrow);
    if (!start || !end) {
      const near = from ?? to;
      const id = `d${dangling.length + 1}`;
      ids[id] = arrow.id;
      dangling.push({ id, ...(near ? { near } : {}), stepId });
      continue;
    }
    if (!from || !to) {
      // An arrow from a remark points at what the remark is about.
      const note = noteIds.get(start.shape.id) ?? noteIds.get(end.shape.id);
      const node = from ?? to;
      if (note && node && !attached.has(note)) attached.set(note, node);
      continue;
    }
    const id = `e${edges.length + 1}`;
    ids[id] = arrow.id;
    const snapped = start.snapped || end.snapped;
    edges.push({ id, from, to, ...edgeDetails(arrow, words.get(arrow.id), stepId, snapped) });
  }
  return { edges, dangling, attached };
}

export function buildSceneGraph(source: GraphSource): BuiltGraph {
  // Sorted by id first, so that nothing depends on the order the elements came in.
  const live = source.elements
    .filter((element) => !element.isDeleted && !(element.type === 'text' && !element.originalText.trim()))
    .sort((a, b) => compare(a.id, b.id));
  const words = boundWords(live);
  const frames = live.filter((element): element is Frame => element.type === 'frame').sort(reading);
  const arrows = live.filter((element): element is Arrow => element.type === 'arrow');
  const stepOf = stepper(source, frames);

  const loose = live.filter(isShape).filter((shape) => !(shape.type === 'text' && shape.containerId));
  const taken = new Set(
    arrows.flatMap((arrow) => [arrow.startBinding?.elementId, arrow.endBinding?.elementId]),
  );
  const folded = foldLooseWords(
    loose.filter((s): s is Text => s.type === 'text' && !componentMeta(s) && !taken.has(s.id)),
    loose,
    words,
  );
  const shapes = loose.filter((shape) => !folded.has(shape.id));
  const byId = new Map(shapes.map((shape) => [shape.id, shape]));
  const places = placed(shapes);
  const joined = arrows.map((arrow) => join(arrow, places, byId)).sort((a, b) => reading(a.arrow, b.arrow));
  const parts = sort(shapes, words, joined);

  const ids: Record<string, string> = {};
  const assign = (prefix: string, list: readonly Element[]) =>
    new Map(
      list.map((element, i) => {
        ids[`${prefix}${i + 1}`] = element.id;
        return [element.id, `${prefix}${i + 1}`];
      }),
    );
  const nodeIds = assign('n', parts.nodes);
  const zoneIds = assign('z', frames);
  const noteIds = assign('a', parts.notes);

  const column = cells(parts.nodes.map((node) => centre(boundsOf(node))[0]));
  const row = cells(parts.nodes.map((node) => centre(boundsOf(node))[1]));
  const framesOf = framing(frames);
  const members = new Map<string, string[]>(frames.map((frame) => [frame.id, []]));
  for (const node of parts.nodes) {
    for (const frame of framesOf(node)) members.get(frame.id)!.push(nodeIds.get(node.id)!);
  }

  const nodes: GraphNode[] = parts.nodes.map((shape) => {
    const own = shape.type === 'text' ? shape.originalText.trim() : '';
    const label = words.get(shape.id) ?? own;
    const zone = smallest(framesOf(shape), () => true);
    const [x, y] = centre(boundsOf(shape));
    return {
      id: nodeIds.get(shape.id)!,
      ...classify(shape, label),
      label,
      ...set(componentMeta(shape), DETAILS),
      stepId: stepOf(shape),
      ...(zone ? { zoneId: zoneIds.get(zone.id)! } : {}),
      pos: { col: column(x), row: row(y) },
    };
  });

  const zones: GraphZone[] = frames.map((frame) => {
    const kind = componentMeta(frame)?.kind;
    const dive = stepOf(frame) === source.framework.deepDiveStepId;
    return {
      id: zoneIds.get(frame.id)!,
      kind: kind ?? (dive ? 'deep_dive' : 'frame'),
      name: frame.name.trim(),
      members: members.get(frame.id)!,
    };
  });

  const { edges, dangling, attached } = connect(joined, { nodeIds, noteIds, words, stepOf, ids });

  const nodePlaces = placed(parts.nodes);
  const annotations: GraphAnnotation[] = parts.notes.map((shape) => {
    const id = noteIds.get(shape.id)!;
    const under = smallest(nodePlaces.at(centre(boundsOf(shape))), (node) => node.id !== shape.id);
    const about = attached.get(id) ?? (under && nodeIds.get(under.id));
    const zone = smallest(framesOf(shape), () => true);
    const own = shape.type === 'text' ? shape.originalText.trim() : '';
    const text = words.get(shape.id) ?? own;
    // A remark is given a step only where one was chosen as it was written, or a deep-dive frame holds it:
    // left to the usual step, a reader would take it to be about nothing else.
    const step = stepOf(shape);
    const chosen = step !== source.framework.untaggedStepId || shape.customData?.stepId === step;
    return {
      id,
      text,
      ...(about ? { attachedTo: about } : {}),
      ...(zone ? { zoneId: zoneIds.get(zone.id)! } : {}),
      ...(chosen ? { stepId: step } : {}),
    };
  });

  return {
    graph: {
      nodes,
      edges,
      zones,
      annotations,
      flowSummary: flowSummary(nodes, edges),
      stats: {
        nodeCount: nodes.length,
        edgeCount: edges.length,
        unknownKindCount: nodes.filter((node) => node.kind === 'generic_box').length,
      },
    },
    ids,
    loose: dangling,
  };
}
