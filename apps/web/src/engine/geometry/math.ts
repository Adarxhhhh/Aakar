import type { Point } from '../elements/types.ts';

export function rotate([x, y]: Point, [cx, cy]: Point, angle: number): Point {
  if (!angle) return [x, y];
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [cx + (x - cx) * cos - (y - cy) * sin, cy + (x - cx) * sin + (y - cy) * cos];
}

export function distanceToSegment([px, py]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

/** Distance to an open path, or to a closed outline when `closed` is set. */
export function distanceToPath(point: Point, path: readonly Point[], closed = false): number {
  const first = path[0];
  if (!first) return Infinity;
  let best = Math.hypot(point[0] - first[0], point[1] - first[1]);
  const segments = closed ? path.length : path.length - 1;
  for (let i = 0; i < segments; i++) {
    best = Math.min(best, distanceToSegment(point, path[i]!, path[(i + 1) % path.length]!));
  }
  return best;
}

/** Even-odd rule. */
export function pointInPolygon([x, y]: Point, polygon: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i]!;
    const [xj, yj] = polygon[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Distance from a point to an ellipse outline centred on the origin with radii a and b.
 * Three rounds of the curvature-centre iteration, accurate to well under a pixel.
 */
export function distanceToEllipse(x: number, y: number, a: number, b: number): number {
  if (a <= 0 || b <= 0) return distanceToSegment([x, y], [-a, -b], [a, b]);
  const px = Math.abs(x);
  const py = Math.abs(y);
  let tx = Math.SQRT1_2;
  let ty = Math.SQRT1_2;
  for (let i = 0; i < 3; i++) {
    const ex = ((a * a - b * b) * tx ** 3) / a;
    const ey = ((b * b - a * a) * ty ** 3) / b;
    const r = Math.hypot(a * tx - ex, b * ty - ey);
    const q = Math.hypot(px - ex, py - ey);
    // The point sits on the centre of curvature (the middle of a circle), so every direction ties.
    if (!q) break;
    tx = Math.min(1, Math.max(0, (((px - ex) * r) / q + ex) / a));
    ty = Math.min(1, Math.max(0, (((py - ey) * r) / q + ey) / b));
    const norm = Math.hypot(tx, ty) || 1;
    tx /= norm;
    ty /= norm;
  }
  return Math.hypot(px - a * tx, py - b * ty);
}
