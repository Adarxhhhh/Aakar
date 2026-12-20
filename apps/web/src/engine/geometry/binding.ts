/**
 * Where a bound arrow meets its shape (section 4.5). An end aims at a point inside the shape, offset
 * sideways from the centre by `focus`, and stops `gap` short of the outline.
 */
import type { Element, ElementOf, Point } from '../elements/types.ts';
import { centre } from './bounds.ts';
import { distanceToEllipse, distanceToPath, rotate } from './math.ts';

export const BIND_GAP = 6;
/** How close to an outline, in screen pixels, an arrow end has to be to take hold of it. */
export const BIND_REACH = 10;
const MAX_FOCUS = 0.9;
/** Ends aimed nearly at the centre are aimed exactly at it, which looks tidier. */
const SNAP_FOCUS = 0.15;

export type Bindable = ElementOf<'rectangle' | 'diamond' | 'ellipse' | 'image' | 'text'>;
export type Binding = NonNullable<ElementOf<'arrow'>['startBinding']>;

export const isBindable = (element: Element): element is Bindable =>
  element.type === 'rectangle' ||
  element.type === 'diamond' ||
  element.type === 'ellipse' ||
  element.type === 'image' ||
  (element.type === 'text' && !element.containerId);

/** Into the shape's own upright axes, with its centre at the origin. */
export function toLocal(shape: Element, point: Point): Point {
  const [cx, cy] = centre(shape);
  const [x, y] = rotate(point, [cx, cy], -shape.angle);
  return [x - cx, y - cy];
}

export function fromLocal(shape: Element, [x, y]: Point): Point {
  const [cx, cy] = centre(shape);
  return rotate([cx + x, cy + y], [cx, cy], shape.angle);
}

/** How far the shape reaches from its centre in a direction. */
function support(shape: Element, [nx, ny]: Point): number {
  const a = shape.width / 2;
  const b = shape.height / 2;
  if (shape.type === 'ellipse') return Math.hypot(a * nx, b * ny);
  if (shape.type === 'diamond') return Math.max(a * Math.abs(nx), b * Math.abs(ny));
  return a * Math.abs(nx) + b * Math.abs(ny);
}

/** Across the line from `adjacent` to the centre: the direction `focus` moves along. */
function sideways([x, y]: Point): Point | null {
  const length = Math.hypot(x, y);
  return length > 1e-6 ? [y / length, -x / length] : null;
}

/** The point inside the shape that an end aims at, seen from the point before it. */
export function focusPoint(shape: Element, adjacent: Point, focus: number): Point {
  const normal = sideways(toLocal(shape, adjacent));
  if (!normal) return centre(shape);
  const offset = focus * support(shape, normal);
  return fromLocal(shape, [normal[0] * offset, normal[1] * offset]);
}

/** The focus that makes an end drawn from `adjacent` to `end` keep the same line. */
export function focusFor(shape: Element, adjacent: Point, end: Point): number {
  const a = toLocal(shape, adjacent);
  const e = toLocal(shape, end);
  const normal = sideways(a);
  const length = Math.hypot(e[0] - a[0], e[1] - a[1]);
  if (!normal || length < 1e-6) return 0;
  const u: Point = [(e[0] - a[0]) / length, (e[1] - a[1]) / length];
  const towards = -(u[0] * a[0] + u[1] * a[1]) / Math.hypot(a[0], a[1]);
  // A line heading away from the shape says nothing about where on it to aim.
  if (towards < 0.05) return 0;
  const travel = Math.hypot(a[0], a[1]) / towards;
  const offset = (a[0] + u[0] * travel) * normal[0] + (a[1] + u[1] * travel) * normal[1];
  const reach = support(shape, normal);
  const focus = reach ? Math.max(-MAX_FOCUS, Math.min(MAX_FOCUS, offset / reach)) : 0;
  return Math.abs(focus) < SNAP_FOCUS ? 0 : focus;
}

/** Where the line from `inside` towards `toward` leaves the shape, `gap` beyond its outline. */
export function outlineExit(shape: Element, inside: Point, toward: Point, gap: number): Point {
  const [x, y] = toLocal(shape, inside);
  const [tx, ty] = toLocal(shape, toward);
  const length = Math.hypot(tx - x, ty - y);
  if (length < 1e-6) return inside;
  const ux = (tx - x) / length;
  const uy = (ty - y) / length;
  const a = shape.width / 2;
  const b = shape.height / 2;
  let travel = Infinity;

  if (shape.type === 'ellipse') {
    const [ra, rb] = [a + gap || 1, b + gap || 1];
    const qa = (ux / ra) ** 2 + (uy / rb) ** 2;
    const qb = 2 * ((x * ux) / ra ** 2 + (y * uy) / rb ** 2);
    const qc = (x / ra) ** 2 + (y / rb) ** 2 - 1;
    travel = (-qb + Math.sqrt(Math.max(0, qb * qb - 4 * qa * qc))) / (2 * qa);
  } else {
    // Each side is a half-plane n·p <= k; the line leaves through the first one it reaches.
    const sides: (readonly [number, number, number])[] =
      shape.type === 'diamond'
        ? [1, -1].flatMap((sx) =>
            [1, -1].map((sy) => {
              const nx = sx / (a || 1);
              const ny = sy / (b || 1);
              return [nx, ny, 1 + gap * Math.hypot(nx, ny)] as const;
            }),
          )
        : [
            [1, 0, a + gap],
            [-1, 0, a + gap],
            [0, 1, b + gap],
            [0, -1, b + gap],
          ];
    for (const [nx, ny, k] of sides) {
      const rate = nx * ux + ny * uy;
      if (rate > 1e-9) travel = Math.min(travel, (k - nx * x - ny * y) / rate);
    }
  }
  const s = Number.isFinite(travel) ? Math.max(0, travel) : 0;
  return fromLocal(shape, [x + ux * s, y + uy * s]);
}

export function insideShape(shape: Element, point: Point): boolean {
  const [x, y] = toLocal(shape, point);
  const a = shape.width / 2;
  const b = shape.height / 2;
  if (!a || !b) return false;
  if (shape.type === 'ellipse') return (x / a) ** 2 + (y / b) ** 2 <= 1;
  if (shape.type === 'diamond') return Math.abs(x) / a + Math.abs(y) / b <= 1;
  return Math.abs(x) <= a && Math.abs(y) <= b;
}

export function outlineDistance(shape: Element, point: Point): number {
  const [x, y] = toLocal(shape, point);
  const a = shape.width / 2;
  const b = shape.height / 2;
  if (shape.type === 'ellipse') return distanceToEllipse(x, y, a, b);
  const outline: Point[] =
    shape.type === 'diamond'
      ? [
          [0, -b],
          [a, 0],
          [0, b],
          [-a, 0],
        ]
      : [
          [-a, -b],
          [a, -b],
          [a, b],
          [-a, b],
        ];
  return distanceToPath([x, y], outline, true);
}

/** A binding for an end dropped at `end`, `adjacent` being what the arrow comes from. */
export const bindingFor = (shape: Element, end: Point, adjacent: Point): Binding => ({
  elementId: shape.id,
  focus: focusFor(shape, adjacent, end),
  gap: BIND_GAP,
});

/** What an arrow's end looks towards: the point next to it, or with none between, the far shape or end. */
export const lookTowards = (next: Point | undefined, far: Element | undefined, loose: Point): Point =>
  next ?? (far ? centre(far) : loose);
