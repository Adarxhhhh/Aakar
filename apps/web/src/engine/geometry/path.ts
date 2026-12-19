/** Straight and curved paths through an arrow's or line's points. */
import type { Element, Point } from '../elements/types.ts';
import { distanceToSegment } from './math.ts';

export type Bezier = readonly [Point, Point, Point, Point];

const STEPS = 16;

export const isCurved = (element: Element): boolean =>
  (element.type === 'arrow' || element.type === 'line') &&
  element.roundness !== null &&
  element.points.length > 2;

/** How far a curve may bow outside the box around its points. */
export const bulge = (element: Element): number =>
  isCurved(element) ? Math.max(element.width, element.height) * 0.15 : 0;

/** A smooth curve through every point (Catmull-Rom), as one cubic Bézier for each segment. */
export function curveSegments(points: readonly Point[]): Bezier[] {
  return points.slice(1).map((to, i) => {
    const from = points[i]!;
    const before = points[i - 1] ?? from;
    const after = points[i + 2] ?? to;
    return [
      from,
      [from[0] + (to[0] - before[0]) / 6, from[1] + (to[1] - before[1]) / 6],
      [to[0] - (after[0] - from[0]) / 6, to[1] - (after[1] - from[1]) / 6],
      to,
    ];
  });
}

export function bezierPoint([a, b, c, d]: Bezier, t: number): Point {
  const u = 1 - t;
  const at = (i: 0 | 1) => u * u * u * a[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i] + t * t * t * d[i];
  return [at(0), at(1)];
}

/** The path as straight pieces, close enough to the curve to test against. */
export function flatten(points: readonly Point[], curved: boolean): readonly Point[] {
  if (!curved) return points;
  return curveSegments(points).flatMap((segment, i) =>
    Array.from({ length: i ? STEPS : STEPS + 1 }, (_, step) =>
      bezierPoint(segment, (i ? step + 1 : step) / STEPS),
    ),
  );
}

/** The point halfway along one segment of the path. */
export function segmentMiddle(points: readonly Point[], curved: boolean, segment: number): Point {
  if (curved) return bezierPoint(curveSegments(points)[segment]!, 0.5);
  const [a, b] = [points[segment]!, points[segment + 1]!];
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

/** Where a label sits: the middle of the middle segment, or the middle point between two. */
export function labelAnchor(points: readonly Point[], curved: boolean): Point {
  const segments = points.length - 1;
  if (segments < 1) return points[0]!;
  return segments % 2 ? segmentMiddle(points, curved, (segments - 1) / 2) : points[segments / 2]!;
}

/** The segment nearest a point, and how far along the whole path (0 to 1) that is. */
export function locate(points: readonly Point[], curved: boolean, at: Point) {
  const path = flatten(points, curved);
  let total = 0;
  let along = 0;
  let best = Infinity;
  let segment = 0;
  for (let i = 0; i + 1 < path.length; i++) {
    const [a, b] = [path[i]!, path[i + 1]!];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const distance = distanceToSegment(at, a, b);
    if (distance < best) {
      best = distance;
      const t = length ? ((at[0] - a[0]) * (b[0] - a[0]) + (at[1] - a[1]) * (b[1] - a[1])) / length ** 2 : 0;
      along = total + Math.max(0, Math.min(1, t)) * length;
      segment = curved ? Math.floor(i / STEPS) : i;
    }
    total += length;
  }
  return { segment, fraction: total ? along / total : 0 };
}

/** The unit direction the path is heading as it arrives at one of its ends. */
export function endDirection(points: readonly Point[], curved: boolean, end: 'start' | 'end'): Point {
  const path = flatten(points, curved);
  const ordered = end === 'end' ? [...path].reverse() : path;
  const tip = ordered[0]!;
  const previous = ordered.find((point) => Math.hypot(tip[0] - point[0], tip[1] - point[1]) > 0.5);
  if (!previous) return [end === 'end' ? 1 : -1, 0];
  const length = Math.hypot(tip[0] - previous[0], tip[1] - previous[1]);
  return [(tip[0] - previous[0]) / length, (tip[1] - previous[1]) / length];
}
