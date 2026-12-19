/** Which shapes arrow ends take hold of, and the handles for editing an arrow's points (section 4.5). */
import {
  BIND_REACH,
  bindingFor,
  centre,
  isCurved,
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
  const beforeStart = last > 1 ? points[1]! : end ? centre(end.shape) : points[last]!;
  const beforeEnd = last > 1 ? points[last - 1]! : start ? centre(start.shape) : points[0]!;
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
  const adjacent = last > 1 ? points[index ? last - 1 : 1]! : opposite ? centre(opposite) : far;
  return { binding: bindingFor(hit.shape, point, adjacent), shape: hit.shape };
}

export interface PointHandle {
  id: 'point' | 'mid';
  /** The point, or for a midpoint the segment it is on. */
  index: number;
  at: Point;
}

export function pointHandles(arrow: Arrow, zoom: number): PointHandle[] {
  const points = worldPoints(arrow);
  // A loop's shape is worked out for it; only its ends can be taken elsewhere.
  const loop = isLoop(arrow);
  const handles: PointHandle[] = points.flatMap((at, index) =>
    loop && index && index < points.length - 1 ? [] : [{ id: 'point' as const, index, at }],
  );
  if (loop) return handles;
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
