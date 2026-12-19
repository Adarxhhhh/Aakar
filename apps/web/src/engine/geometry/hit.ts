import { isLinear, type Element, type Point } from '../elements/types.ts';
import { boxesOverlap, boxContains, boundsOf, centre, corners, type Box } from './bounds.ts';
import { distanceToEllipse, distanceToPath, pointInPolygon, rotate } from './math.ts';
import { bulge, flatten, isCurved } from './path.ts';

/** Section 4.10: tolerance in scene pixels. */
export const hitTolerance = (zoom: number): number => Math.max(8, 10 / zoom);

export function hitElement(element: Element, scenePoint: Point, tolerance: number): boolean {
  // Undo the rotation, then test against the upright shape.
  const point = rotate(scenePoint, centre(element), -element.angle);
  const { x, y, width, height } = element;
  const [px, py] = point;
  const reach = tolerance + bulge(element);
  if (px < x - reach || py < y - reach || px > x + width + reach || py > y + height + reach) return false;
  const filled = element.backgroundColor !== 'transparent';

  if (isLinear(element)) {
    const path = flatten(
      element.points.map(([dx, dy]): Point => [x + dx, y + dy]),
      isCurved(element),
    );
    const closed = element.type === 'line' && element.polygon;
    if (closed && filled && pointInPolygon(point, path)) return true;
    return distanceToPath(point, path, closed) <= tolerance;
  }

  const rectangle: Point[] = [
    [x, y],
    [x + width, y],
    [x + width, y + height],
    [x, y + height],
  ];
  switch (element.type) {
    case 'text':
    case 'image':
      return true;
    case 'frame':
      // Only the border, so that clicks inside a frame reach its children.
      return distanceToPath(point, rectangle, true) <= tolerance;
    case 'rectangle':
      return (
        (filled && pointInPolygon(point, rectangle)) || distanceToPath(point, rectangle, true) <= tolerance
      );
    case 'diamond': {
      const diamond: Point[] = [
        [x + width / 2, y],
        [x + width, y + height / 2],
        [x + width / 2, y + height],
        [x, y + height / 2],
      ];
      return (filled && pointInPolygon(point, diamond)) || distanceToPath(point, diamond, true) <= tolerance;
    }
    case 'ellipse': {
      const [cx, cy] = centre(element);
      const a = width / 2;
      const b = height / 2;
      const inside = a > 0 && b > 0 && ((px - cx) / a) ** 2 + ((py - cy) / b) ** 2 <= 1;
      return (filled && inside) || distanceToEllipse(px - cx, py - cy, a, b) <= tolerance;
    }
  }
}

/** Drag-box selection: fully inside by default, or anything touched (Alt). */
export function inSelectionBox(element: Element, box: Box, mode: 'contain' | 'touch'): boolean {
  const bounds = boundsOf(element);
  if (boxContains(box, bounds)) return true;
  if (mode === 'contain' || !boxesOverlap(box, bounds)) return false;
  if (element.angle === 0 && !isLinear(element)) return true;
  // For rotated shapes and paths, the upright bounds overstate the shape, so check its edges.
  const outline: Point[] = isLinear(element)
    ? element.points.map(([dx, dy]) =>
        rotate([element.x + dx, element.y + dy], centre(element), element.angle),
      )
    : corners(element);
  const [x1, y1, x2, y2] = [box.x, box.y, box.x + box.width, box.y + box.height];
  const boxOutline: Point[] = [
    [x1, y1],
    [x2, y1],
    [x2, y2],
    [x1, y2],
  ];
  const closed = !isLinear(element);
  return (
    outline.some((p) => p[0] >= x1 && p[0] <= x2 && p[1] >= y1 && p[1] <= y2) ||
    edges(outline, closed).some((edge) => edges(boxOutline, true).some((side) => crosses(edge, side))) ||
    (closed && boxOutline.some((p) => pointInPolygon(p, outline)))
  );
}

type Segment = readonly [Point, Point];

const edges = (path: readonly Point[], closed: boolean): Segment[] =>
  path.slice(0, closed ? path.length : -1).map((p, i) => [p, path[(i + 1) % path.length]!]);

const side = ([ax, ay]: Point, [bx, by]: Point, [cx, cy]: Point) =>
  Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));

const crosses = ([a, b]: Segment, [c, d]: Segment): boolean =>
  side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
