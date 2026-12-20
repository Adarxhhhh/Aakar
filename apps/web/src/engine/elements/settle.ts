/**
 * What follows from a change (sections 4.5 to 4.7): labels stay inside their shapes and on their
 * arrows, bound arrows stay attached, deleting lets go, `boundElements` matches both, and frames
 * take in what is put inside them. It runs inside the same action, so one undo takes all of it back.
 */
import { boundsOf, boxContains, boxesOverlap, centre } from '../geometry/bounds.ts';
import {
  fromLocal,
  focusPoint,
  insideShape,
  lookTowards,
  outlineExit,
  toLocal,
} from '../geometry/binding.ts';
import { crossesShapes, elbowLoop, elbowRoute, simplify, type ElbowEnd } from '../geometry/elbow.ts';
import { rotate } from '../geometry/math.ts';
import { isCurved, labelAnchor } from '../geometry/path.ts';
import { ACROSS, LONGEST_WORD, roomInside, sideFor, wrapText, type Measure } from '../geometry/text.ts';
import type { Draft } from './draft.ts';
import type { Element, ElementOf, Point } from './types.ts';

type Arrow = ElementOf<'arrow'>;
type Text = ElementOf<'text'>;

const PARALLEL_SPACING = 14;
const LOOP_SIZE = 32;
const PLACE = ['x', 'y', 'width', 'height', 'angle'] as const;
const PATH = ['x', 'y', 'width', 'height', 'angle', 'points', 'startBinding', 'endBinding'] as const;
const ROUTE = [...PATH, 'elbowed', 'adjusted'] as const;
const WORDING = ['originalText', 'fontSize', 'fontFamily', 'autoResize', 'width', 'containerId'] as const;

const round = (value: number) => Math.round(value * 100) / 100;

export function settle(draft: Draft, measure: Measure): void {
  cascadeDeletes(draft);
  syncReferences(draft);
  layoutText(draft, measure);
  layoutArrows(draft);
  placeLabels(draft, measure);
  assignFrames(draft);
}

/** Deleting a shape or arrow takes its label along, and lets go of arrows bound to it. */
function cascadeDeletes(draft: Draft): void {
  for (const id of draft.touched()) {
    const element = draft.get(id)!;
    if (!element.isDeleted || draft.before(id)?.isDeleted !== false) continue;
    for (const bound of element.boundElements ?? []) forsake(draft, bound.id, id);
  }
}

/** What an element bound to a deleted one does about it. */
function forsake(draft: Draft, id: string, gone: string): void {
  const other = draft.live(id);
  if (other?.type === 'text' && other.containerId === gone) draft.patch(id, { isDeleted: true });
  else if (other?.type === 'arrow') unbind(draft, other, gone);
}

/** Lets go of whichever ends of an arrow hold this element. */
function unbind(draft: Draft, arrow: Arrow, target: string): void {
  if (arrow.startBinding?.elementId === target) draft.patch(arrow.id, { startBinding: null });
  if (arrow.endBinding?.elementId === target) draft.patch(arrow.id, { endBinding: null });
}

/** What the ends of an arrow hold. */
const held = (element: Element | undefined): string[] =>
  element?.type === 'arrow'
    ? [element.startBinding, element.endBinding].flatMap((binding) => binding?.elementId ?? [])
    : [];

const references = (element: Element | undefined): string[] => {
  if (!element || element.isDeleted) return [];
  if (element.type === 'text') return element.containerId ? [element.containerId] : [];
  return held(element);
};

/** Keeps `boundElements` the exact reverse of bindings and containers, dropping dangling ones. */
function syncReferences(draft: Draft): void {
  for (const id of draft.touched()) {
    const element = draft.get(id)!;
    if (element.type !== 'arrow' && element.type !== 'text') continue;
    dropDangling(draft, element);
    const before = references(draft.before(id));
    const after = references(draft.get(id));
    for (const target of new Set([...before, ...after])) {
      mirror(draft, target, element, after.includes(target));
    }
  }
}

export const canHold = (holder: Element | undefined, element: Arrow | Text): boolean => {
  if (!holder || holder.id === element.id) return false;
  if (holder.type === 'frame' || holder.type === 'freedraw') return false;
  return element.type === 'text' || holder.type !== 'arrow';
};

/** Lets go of anything that is gone, or that could never have held this element. */
function dropDangling(draft: Draft, element: Arrow | Text): void {
  for (const target of references(element)) {
    if (canHold(draft.live(target), element)) continue;
    if (element.type === 'text') draft.patch(element.id, { containerId: null });
    else unbind(draft, draft.get(element.id) as Arrow, target);
  }
}

/** Lists an element in, or takes it off, what another one says is bound to it. */
function mirror(draft: Draft, target: string, element: Arrow | Text, wanted: boolean): void {
  const holder = draft.live(target);
  if (!holder) return;
  const list = holder.boundElements ?? [];
  const present = list.some((bound) => bound.id === element.id);
  if (wanted === present) return;
  const next = present
    ? list.filter((bound) => bound.id !== element.id)
    : [...list, { id: element.id, type: element.type }];
  draft.patch(target, { boundElements: next.length ? next : null });
}

export function labelOf(draft: Draft, container: Element): Text | undefined {
  for (const bound of container.boundElements ?? []) {
    const other = draft.live(bound.id);
    if (other?.type === 'text' && other.containerId === container.id) return other;
  }
}

/** The new top-left that keeps one point of the top edge where it was, rotation included. */
function keepTop(element: Element, width: number, height: number, across: number) {
  const [cx, cy] = centre(element);
  const [ax, ay] = rotate([element.x + element.width * across, element.y], [cx, cy], element.angle) as Point;
  const [ox, oy] = rotate([(across - 0.5) * width, -height / 2], [0, 0], element.angle);
  return { x: ax - ox - width / 2, y: ay - oy - height / 2 };
}

/** The texts whose wording changed, or whose shape was resized. */
function rewordedTexts(draft: Draft): Set<string> {
  const texts = new Set<string>();
  for (const id of draft.touched()) {
    const element = draft.live(id);
    if (!element || element.type === 'arrow') continue;
    if (element.type === 'text') {
      if (draft.changed(id, WORDING)) texts.add(id);
    } else if (draft.changed(id, ['width', 'height'])) {
      const label = labelOf(draft, element);
      if (label) texts.add(label.id);
    }
  }
  return texts;
}

type Width = (part: string) => number;

/** Wraps a label to its shape, growing a shape it has outgrown. */
function fitInShape(draft: Draft, text: Text, container: Element, width: Width): void {
  const longest = Math.min(LONGEST_WORD, Math.max(...text.originalText.split(/\s/).map(width)));
  let { width: w, height: h } = container;
  if (roomInside(container.type, w) < longest) w = sideFor(container.type, longest);
  const lines = wrapText(text.originalText, roomInside(container.type, w), width);
  const tall = lines.length * text.fontSize * text.lineHeight;
  if (roomInside(container.type, h) < tall) h = sideFor(container.type, tall);
  if (w !== container.width || h !== container.height) {
    draft.patch(container.id, { width: w, height: h, ...keepTop(container, w, h, 0.5) });
  }
  draft.patch(text.id, {
    text: lines.join('\n'),
    width: round(Math.max(...lines.map(width))),
    height: round(tall),
  });
}

/** Sizes text that stands on its own. */
function sizeFreeText(draft: Draft, text: Text, width: Width): void {
  const lines = text.autoResize
    ? text.originalText.split('\n')
    : wrapText(text.originalText, text.width, width);
  const height = round(lines.length * text.fontSize * text.lineHeight);
  const wide = text.autoResize ? round(Math.max(...lines.map(width))) : text.width;
  // Growing as you type keeps the side the text is aligned to where it is. A resize or a new text
  // has already said where it goes.
  const placed = draft.changed(text.id, ['x', 'y', 'width', 'height']);
  const grown = wide !== text.width || height !== text.height;
  const moved = !placed && grown ? keepTop(text, wide, height, ACROSS[text.textAlign]) : {};
  draft.patch(text.id, { text: lines.join('\n'), width: wide, height, ...moved });
}

/** Wraps and sizes text whose wording or width changed. */
function layoutText(draft: Draft, measure: Measure): void {
  for (const id of rewordedTexts(draft)) {
    const text = draft.live(id) as Text;
    const container = text.containerId ? draft.live(text.containerId) : undefined;
    const width = (part: string) => measure(part, text.fontFamily, text.fontSize);
    // Arrow labels are wrapped once the arrow itself is in place.
    if (!container) sizeFreeText(draft, text, width);
    else if (container.type !== 'arrow') fitInShape(draft, text, container, width);
  }
}

const bound = (draft: Draft, binding: Arrow['startBinding']) =>
  binding ? draft.live(binding.elementId) : undefined;

/** Every arrow that may need to move: changed itself, or bound to something that changed. */
function affectedArrows(draft: Draft): Set<string> {
  const arrows = new Set<string>();
  const neighbours = (shapeId: string) => {
    for (const other of draft.get(shapeId)?.boundElements ?? []) {
      if (other.type === 'arrow') arrows.add(other.id);
    }
  };
  for (const id of draft.touched()) {
    const element = draft.get(id)!;
    if (element.type !== 'arrow') {
      if (draft.changed(id, PLACE)) neighbours(id);
      continue;
    }
    if (!draft.changed(id, [...ROUTE, 'isDeleted'])) continue;
    arrows.add(id);
    // Arrows between the same shapes spread out or close up together.
    if (!draft.changed(id, ['startBinding', 'endBinding', 'isDeleted'])) continue;
    for (const shape of [...held(element), ...held(draft.before(id))]) neighbours(shape);
  }
  return arrows;
}

/** Arrows the app is free to move sideways: straight ones, and elbows nobody has adjusted. */
const spreads = (arrow: Arrow): boolean => (arrow.elbowed ? !arrow.adjusted : arrow.points.length === 2);

/** Such arrows between one pair of shapes, in a fixed order. */
function parallels(
  draft: Draft,
  arrow: Arrow,
): { a: Element; b: Element; place: number; count: number } | null {
  const a = bound(draft, arrow.startBinding);
  const b = bound(draft, arrow.endBinding);
  if (!a || !b || a.id === b.id || !spreads(arrow)) return null;
  const ids = (a.boundElements ?? [])
    .map((entry) => entry.id)
    .filter((id) => {
      const other = draft.live(id);
      if (other?.type !== 'arrow' || !spreads(other) || other.elbowed !== arrow.elbowed) return false;
      const ends = new Set(held(other));
      return ends.has(a.id) && ends.has(b.id);
    })
    .sort();
  const place = ids.indexOf(arrow.id);
  if (place < 0 || ids.length < 2) return null;
  // Measured across the pair in a fixed order, so both directions agree on which side is which.
  const [first, second] = a.id < b.id ? [a, b] : [b, a];
  return { a: first, b: second, place, count: ids.length };
}

/** The sideways shift that keeps those arrows apart. */
function parallelOffset({ a, b, place, count }: NonNullable<ReturnType<typeof parallels>>): Point {
  const [x1, y1] = centre(a);
  const [x2, y2] = centre(b);
  const length = Math.hypot(x2 - x1, y2 - y1) || 1;
  const shift = (place - (count - 1) / 2) * PARALLEL_SPACING;
  return [(-(y2 - y1) / length) * shift, ((x2 - x1) / length) * shift];
}

/** Where an arrow's label goes. Parallel arrows take turns along the line, so labels do not collide. */
function labelSpot(draft: Draft, arrow: Arrow, points: readonly Point[]): Point {
  const group = arrow.elbowed ? null : parallels(draft, arrow);
  if (!group) return labelAnchor(points, isCurved(arrow));
  const along = (group.place + 1) / (group.count + 1);
  const t = arrow.startBinding!.elementId === group.a.id ? along : 1 - along;
  const [[x1, y1], [x2, y2]] = [points[0]!, points[1]!];
  return [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t];
}

export const worldPoints = (arrow: Arrow | ElementOf<'line'>): Point[] => {
  const middle = centre(arrow);
  return arrow.points.map(([x, y]) => rotate([arrow.x + x, arrow.y + y], middle, arrow.angle));
};

/** Waypoints travel with the shapes when both ends move as one, or a loop's shape changes. */
function carried(draft: Draft, arrow: Arrow, points: Point[], a?: Element, b?: Element): Point[] {
  if (!a || !b || points.length < 3 || draft.changed(arrow.id, PATH.slice(0, 6))) return points;
  const was = [draft.before(a.id), draft.before(b.id)];
  if (!was[0] || !was[1]) return points;
  if (a.id === b.id) {
    const old = was[0];
    return points.map((point) => {
      const [x, y] = toLocal(old, point);
      return fromLocal(a, [
        old.width ? (x * a.width) / old.width : x,
        old.height ? (y * a.height) / old.height : y,
      ]);
    });
  }
  const [dx, dy] = [a.x - was[0].x, a.y - was[0].y];
  const together = [a, b].every((shape, i) => {
    const old = was[i]!;
    return (
      shape.x - old.x === dx &&
      shape.y - old.y === dy &&
      shape.width === old.width &&
      shape.height === old.height &&
      shape.angle === old.angle
    );
  });
  return together ? points.map(([x, y]) => [x + dx, y + dy]) : points;
}

/** How many loops on this shape come before this one, so that each sits further out. */
function loopsBefore(draft: Draft, arrow: Arrow, shape: Element): number {
  return (shape.boundElements ?? []).filter((entry) => {
    const other = draft.live(entry.id);
    return (
      other?.type === 'arrow' &&
      other.id < arrow.id &&
      other.startBinding?.elementId === shape.id &&
      other.endBinding?.elementId === shape.id
    );
  }).length;
}

/** A loop out of the top of a shape and back into its right side. */
function loop(draft: Draft, arrow: Arrow, shape: Element): Point[] {
  const out = LOOP_SIZE + loopsBefore(draft, arrow, shape) * PARALLEL_SPACING;
  const a = shape.width / 2;
  const b = shape.height / 2;
  const at = (x: number, y: number) => fromLocal(shape, [x, y]);
  const top = at(a / 2, -b - out);
  const right = at(a + out, -b / 2);
  return [
    outlineExit(shape, at(a / 2, 0), top, arrow.startBinding!.gap),
    top,
    at(a + out, -b - out),
    right,
    outlineExit(shape, at(0, -b / 2), right, arrow.endBinding!.gap),
  ];
}

interface Routed {
  points: Point[];
  curve?: boolean;
}

/** The path of an arrow from a shape back to itself, or null where it is treated like any other. */
function selfRoute(draft: Draft, arrow: Arrow, shape: Element, points: Point[]): Routed | null {
  const was = draft.before(arrow.id);
  const looped =
    was?.type === 'arrow' &&
    was.startBinding?.elementId === shape.id &&
    was.endBinding?.elementId === shape.id &&
    was.points.length > 2;
  // A path the user took outside the shape is theirs to keep.
  const own = points.slice(1, -1).some((point) => !insideShape(shape, point));
  if (points.length === 2 || (!looped && !own)) return { points: loop(draft, arrow, shape), curve: true };
  if (!looped) return null;
  // A loop already made has travelled with its shape; only a new size calls for a fresh one.
  const old = draft.before(shape.id);
  const resized = old && (old.width !== shape.width || old.height !== shape.height);
  return resized && points.length === 5 ? { points: loop(draft, arrow, shape) } : { points };
}

function route(draft: Draft, arrow: Arrow): Routed {
  const a = bound(draft, arrow.startBinding);
  const b = bound(draft, arrow.endBinding);
  const points = carried(draft, arrow, worldPoints(arrow), a, b);
  const last = points.length - 1;

  if (a && b && a.id === b.id) {
    const own = selfRoute(draft, arrow, a, points);
    if (own) return own;
  }

  const group = parallels(draft, arrow);
  const [ox, oy] = group ? parallelOffset(group) : [0, 0];
  // Parallel arrows are spaced from the centre line; where each was first aimed could undo that.
  const focus = (binding: Arrow['startBinding']) => (group ? 0 : binding!.focus);
  const shifted = ([x, y]: Point): Point => [x + ox, y + oy];
  const between = last > 1;
  const before = lookTowards(between ? points[1] : undefined, b, points[last]!);
  const after = lookTowards(between ? points[last - 1] : undefined, a, points[0]!);
  const aim = a ? shifted(focusPoint(a, before, focus(arrow.startBinding))) : points[0]!;
  const target = b ? shifted(focusPoint(b, after, focus(arrow.endBinding))) : points[last]!;
  const result = [...points];
  if (a) result[0] = outlineExit(a, aim, between ? points[1]! : target, arrow.startBinding!.gap);
  if (b) result[last] = outlineExit(b, target, between ? points[last - 1]! : aim, arrow.endBinding!.gap);
  return { points: result };
}

/** The geometry fields for a path given in scene coordinates (decision D13). */
export function pathGeometry(path: readonly Point[]) {
  const xs = path.map((point) => point[0]);
  const ys = path.map((point) => point[1]);
  const x = round(Math.min(...xs));
  const y = round(Math.min(...ys));
  return {
    x,
    y,
    width: round(Math.max(...xs) - x),
    height: round(Math.max(...ys) - y),
    points: path.map(([px, py]): [number, number] => [round(px - x), round(py - y)]),
    angle: 0,
  };
}

/** The centre of a shape moved by this much in this action. */
function shift(draft: Draft, shape: Element): Point {
  const before = draft.before(shape.id);
  if (!before) return [0, 0];
  const [x1, y1] = centre(before);
  const [x2, y2] = centre(shape);
  return [x2 - x1, y2 - y1];
}

/** Keeps a route the user has adjusted, moving only its ends with the shapes; null if it no longer fits. */
function keptRoute(draft: Draft, arrow: Arrow, a?: Element, b?: Element): Point[] | null {
  const points = worldPoints(arrow);
  if (points.length < 3) return null;
  if (draft.changed(arrow.id, PATH.slice(0, 6))) return points;
  const da = a ? shift(draft, a) : ([0, 0] as const);
  const db = b ? shift(draft, b) : ([0, 0] as const);
  if (a && b && da[0] === db[0] && da[1] === db[1]) return points.map(([x, y]) => [x + da[0], y + da[1]]);
  const result: [number, number][] = points.map(([x, y]) => [x, y]);
  const moveEnd = (end: number, next: number, [dx, dy]: Point) => {
    // The segment at this end stays level or upright, so its far corner follows on one axis.
    const level = Math.abs(points[end]![1] - points[next]![1]) < 0.02;
    result[end] = [points[end]![0] + dx, points[end]![1] + dy];
    if (level) result[next]![1] += dy;
    else result[next]![0] += dx;
  };
  moveEnd(0, 1, da);
  moveEnd(result.length - 1, result.length - 2, db);
  const shapes = [a, b].filter((shape): shape is Element => shape !== undefined);
  return crossesShapes(result, shapes) ? null : result;
}

function elbow(draft: Draft, arrow: Arrow): { points: Point[]; adjusted?: boolean } {
  const a = bound(draft, arrow.startBinding);
  const b = bound(draft, arrow.endBinding);
  if (arrow.adjusted) {
    const kept = keptRoute(draft, arrow, a, b);
    if (kept) return { points: simplify(kept) };
  }
  if (a && b && a.id === b.id) {
    const out = LOOP_SIZE + loopsBefore(draft, arrow, a) * PARALLEL_SPACING;
    return { points: elbowLoop(a, arrow.startBinding!.gap, out), adjusted: false };
  }
  const group = parallels(draft, arrow);
  const offset = group ? (group.place - (group.count - 1) / 2) * PARALLEL_SPACING : 0;
  const world = worldPoints(arrow);
  const side = (shape: Element | undefined, binding: Arrow['startBinding'], at: Point): ElbowEnd =>
    shape ? { shape, gap: binding!.gap, shift: offset } : { at };
  return {
    points: elbowRoute(side(a, arrow.startBinding, world[0]!), side(b, arrow.endBinding, world.at(-1)!)),
    adjusted: false,
  };
}

function layoutElbow(draft: Draft, arrow: Arrow): void {
  const { points, adjusted } = elbow(draft, arrow);
  draft.patch(arrow.id, {
    ...pathGeometry(points),
    ...(adjusted === false && arrow.adjusted ? { adjusted } : {}),
    ...(arrow.roundness ? { roundness: null } : {}),
  });
}

function layoutBound(draft: Draft, arrow: Arrow): void {
  const { points, curve } = route(draft, arrow);
  draft.patch(arrow.id, {
    ...pathGeometry(points),
    ...(curve && !arrow.roundness ? { roundness: { type: 'proportional' } } : {}),
  });
}

function layoutArrows(draft: Draft): void {
  for (const id of affectedArrows(draft)) {
    const arrow = draft.live(id);
    if (arrow?.type !== 'arrow' || arrow.points.length < 2) continue;
    if (arrow.elbowed) layoutElbow(draft, arrow);
    else if (arrow.startBinding || arrow.endBinding) layoutBound(draft, arrow);
  }
}

/** The shapes and arrows whose labels may need to move. */
function relabelled(draft: Draft): Set<string> {
  const containers = new Set<string>();
  for (const id of draft.touched()) {
    const element = draft.live(id);
    if (!element) continue;
    if (element.type === 'text') {
      if (element.containerId && draft.changed(id, [...WORDING, ...PLACE, 'textAlign', 'height'])) {
        containers.add(element.containerId);
      }
    } else if (draft.changed(id, element.type === 'arrow' ? [...PATH, 'roundness'] : PLACE)) {
      containers.add(id);
    }
  }
  return containers;
}

function placeOnArrow(draft: Draft, arrow: Arrow, label: Text, measure: Measure): void {
  const width = (part: string) => measure(part, label.fontFamily, label.fontSize);
  const [x, y] = labelSpot(draft, arrow, worldPoints(arrow));
  const lines = wrapText(label.originalText, arrowLabelRoom(arrow, label), width);
  const wide = round(Math.max(...lines.map(width)));
  const height = round(lines.length * label.fontSize * label.lineHeight);
  draft.patch(label.id, {
    text: lines.join('\n'),
    width: wide,
    height,
    x: round(x - wide / 2),
    y: round(y - height / 2),
    angle: 0,
  });
}

function placeInShape(draft: Draft, shape: Element, label: Text): void {
  const spare = Math.max(0, roomInside(shape.type, shape.width) - label.width) / 2;
  const aside = (ACROSS[label.textAlign] * 2 - 1) * spare;
  const [cx, cy] = centre(shape);
  const [x, y] = rotate([cx + aside, cy], [cx, cy], shape.angle);
  draft.patch(label.id, {
    x: round(x - label.width / 2),
    y: round(y - label.height / 2),
    angle: shape.angle,
  });
}

/** Centres labels in their shapes and on their arrows. */
function placeLabels(draft: Draft, measure: Measure): void {
  for (const id of relabelled(draft)) {
    const container = draft.live(id);
    const label = container && labelOf(draft, container);
    if (!container || !label) continue;
    if (container.type === 'arrow') placeOnArrow(draft, container, label, measure);
    else placeInShape(draft, container, label);
  }
}

/** How wide an arrow's label may grow before wrapping. */
export function arrowLabelRoom(arrow: Element, label: { fontSize: number }): number {
  const { width, height } = boundsOf(arrow);
  return Math.max(label.fontSize * 8, Math.min(400, Math.hypot(width, height) * 0.8));
}

/** Whether an element moved exactly as its frame did, so it is still where it was inside it. */
function movedWithFrame(draft: Draft, element: Element): boolean {
  const before = draft.before(element.id);
  const frame = element.frameId ? draft.live(element.frameId) : undefined;
  if (!before || !frame || before.width !== element.width || before.height !== element.height) return false;
  const [dx, dy] = shift(draft, frame);
  const [ex, ey] = shift(draft, element);
  return (dx !== 0 || dy !== 0) && Math.abs(dx - ex) < 0.02 && Math.abs(dy - ey) < 0.02;
}

function setFrame(draft: Draft, element: Element, frameId: string | null): void {
  if (element.frameId !== frameId) draft.patch(element.id, { frameId });
}

/** A frame just made or resized takes in what it surrounds, and lets go of what it no longer touches. */
function reframe(draft: Draft, frame: Element): void {
  const box = boundsOf(frame);
  for (const element of draft.elements()) {
    if (element.type === 'frame') continue;
    if (element.frameId === frame.id) {
      if (!boxesOverlap(box, boundsOf(element))) setFrame(draft, element, null);
    } else if (!element.frameId && boxContains(box, boundsOf(element))) {
      setFrame(draft, element, frame.id);
    }
  }
}

/** Gives an element that was made or moved to the topmost frame it is fully inside, if any. */
function rehome(draft: Draft, element: Element, frames: readonly Element[]): void {
  if (element.type === 'frame' || (element.type === 'text' && element.containerId)) return;
  const home = element.frameId ? draft.live(element.frameId) : undefined;
  // Copies arrive with their frame already decided.
  if (home && !draft.before(element.id)) return;
  if (movedWithFrame(draft, element)) return;
  const box = boundsOf(element);
  const holder = frames
    .filter((frame) => boxContains(boundsOf(frame), box))
    .sort((a, b) => (a.index < b.index ? 1 : -1))[0];
  setFrame(draft, element, holder?.id ?? null);
}

/** A label is wherever what it belongs to is. */
function followContainer(draft: Draft, element: Element): void {
  if (element.type === 'text' && element.containerId) {
    const container = draft.live(element.containerId);
    if (container) setFrame(draft, element, container.frameId);
  } else {
    const label = labelOf(draft, element);
    if (label) setFrame(draft, label, element.frameId);
  }
}

/**
 * What is fully inside a frame when made or dropped becomes its child (section 4.7). Making or
 * resizing a frame takes in what it now surrounds, and lets go of children left wholly outside it.
 */
function assignFrames(draft: Draft): void {
  const moved = draft.touched().filter((id) => draft.live(id) && draft.changed(id, PLACE));
  if (!moved.length) return;
  const frames = draft.frames();
  const resized = new Set(
    moved.filter((id) => draft.live(id)!.type === 'frame' && draft.changed(id, ['width', 'height'])),
  );
  for (const frame of frames) {
    if (resized.has(frame.id)) reframe(draft, frame);
  }
  if (frames.length) {
    for (const id of moved) rehome(draft, draft.live(id)!, frames);
  }
  for (const id of draft.touched()) {
    const element = draft.live(id);
    if (element) followContainer(draft, element);
  }
}
