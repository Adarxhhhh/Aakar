/** Which shapes arrow ends take hold of, and the handles for editing an arrow's points (section 4.5). */
import {
  BIND_REACH,
  bindingFor,
  isCurved,
  lookTowards,
  outlineDistance,
  segmentMiddle,
  worldPoints,
  type Binding,
  type Element,
  type ElementOf,
  type Engine,
  type Point,
} from '../engine/index.ts';

type Target = NonNullable<ReturnType<Engine['bindingTarget']>>;
type Arrow = ElementOf<'arrow'>;

/** Midpoint handles appear only on segments long enough to tell them from the ends. */
const ROOM_FOR_MIDDLE = 40;
const ROOM_FOR_SEGMENT = 24;
/** How far an elbow route runs straight out of an end before the part that was moved turns off. */
const LEAD = 16;
/** Ends on one shape closer together than this are a slip, not a loop. */
const SMALLEST_LOOP = 16;

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export const isLoop = (arrow: Arrow): boolean =>
  arrow.startBinding !== null && arrow.startBinding.elementId === arrow.endBinding?.elementId;

/** The bindings for a newly drawn path. */
export function bindPath(engine: Engine, points: readonly Point[], zoom: number) {
  const last = points.length - 1;
  let start: Target | undefined = engine.bindingTarget(points[0]!, zoom);
  let end: Target | undefined = engine.bindingTarget(points[last]!, zoom);
  // Both ends on one shape make a loop only when drawn from its outline and back to it.
  if (start && end && start.shape.id === end.shape.id) {
    const meant =
      start.onOutline &&
      end.onOutline &&
      (last > 1 || distance(points[0]!, points[last]!) > SMALLEST_LOOP / zoom);
    if (!meant) start = end = undefined;
  }
  const between = last > 1;
  const beforeStart = lookTowards(between ? points[1] : undefined, end?.shape, points[last]!);
  const beforeEnd = lookTowards(between ? points[last - 1] : undefined, start?.shape, points[0]!);
  return {
    startBinding: start ? bindingFor(start.shape, points[0]!, beforeStart) : null,
    endBinding: end ? bindingFor(end.shape, points[last]!, beforeEnd) : null,
    shapes: [start?.shape, end?.shape].filter((shape): shape is Element => shape !== undefined),
  };
}

/** The binding for one end being dragged, the other end staying as it is. */
export function bindEnd(
  engine: Engine,
  points: readonly Point[],
  index: number,
  other: Binding | null,
  zoom: number,
): { binding: Binding | null; shape: Element | undefined } {
  const last = points.length - 1;
  const point = points[index]!;
  const far = points[index ? 0 : last]!;
  let hit = engine.bindingTarget(point, zoom);
  if (hit && other?.elementId === hit.shape.id) {
    const reach = BIND_REACH / zoom + other.gap;
    if (!hit.onOutline || outlineDistance(hit.shape, far) > reach) hit = undefined;
  }
  if (!hit) return { binding: null, shape: undefined };
  const opposite = other ? engine.get(other.elementId) : undefined;
  const inner = index ? last - 1 : 1;
  const adjacent = lookTowards(last > 1 ? points[inner] : undefined, opposite, far);
  return { binding: bindingFor(hit.shape, point, adjacent), shape: hit.shape };
}

export interface PointHandle {
  /** `mid` adds a point; `segment` slides one side of an elbow route. */
  id: 'point' | 'mid' | 'segment';
  /** The point, or for the others the segment it is on. */
  index: number;
  at: Point;
}

export function pointHandles(arrow: Arrow, zoom: number): PointHandle[] {
  const points = worldPoints(arrow);
  // A loop's shape is worked out for it; only its ends can be taken elsewhere.
  const loop = isLoop(arrow);
  const ends = loop || arrow.elbowed;
  const handles: PointHandle[] = points.flatMap((at, index) =>
    ends && index && index < points.length - 1 ? [] : [{ id: 'point' as const, index, at }],
  );
  if (loop) return handles;
  if (arrow.elbowed) {
    for (let index = 0; index + 1 < points.length; index++) {
      if (distance(points[index]!, points[index + 1]!) * zoom < ROOM_FOR_SEGMENT) continue;
      handles.push({ id: 'segment', index, at: segmentMiddle(points, false, index) });
    }
    return handles;
  }
  for (let index = 0; index + 1 < points.length; index++) {
    if (distance(points[index]!, points[index + 1]!) * zoom < ROOM_FOR_MIDDLE) continue;
    handles.push({ id: 'mid', index, at: segmentMiddle(points, isCurved(arrow), index) });
  }
  return handles;
}

export function hitPointHandle(handles: readonly PointHandle[], point: Point, zoom: number) {
  const reach = 8 / zoom;
  return handles.find((handle) => distance(handle.at, point) <= reach);
}

/** An elbow route with one of its segments slid sideways, keeping both ends where they are. */
export function slideSegment(points: readonly Point[], index: number, to: Point): Point[] {
  const path = points.map(([x, y]): [number, number] => [x, y]);
  const level = Math.abs(path[index]![1] - path[index + 1]![1]) < 0.02;
  const lead = (end: Point, toward: Point): [number, number] => {
    const length = distance(end, toward) || 1;
    const t = Math.min(LEAD, length / 2) / length;
    return [end[0] + (toward[0] - end[0]) * t, end[1] + (toward[1] - end[1]) * t];
  };
  let at = index;
  // The first and last segments cannot leave their ends, so a short piece stays behind.
  if (at + 2 === path.length) {
    const stub = lead(path[at + 1]!, path[at]!);
    path.splice(at + 1, 0, stub, [...stub]);
  }
  if (at === 0) {
    const stub = lead(path[0]!, path[1]!);
    path.splice(1, 0, [...stub], stub);
    at = 2;
  }
  const axis = level ? 1 : 0;
  path[at]![axis] = to[axis];
  path[at + 1]![axis] = to[axis];
  return path;
}
