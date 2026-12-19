import type { Element, Point } from '../elements/types.ts';
import { rotate } from './math.ts';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const centre = (box: Box): Point => [box.x + box.width / 2, box.y + box.height / 2];

/** The four corners after rotating about the centre. */
export function corners(element: Box & { angle: number }): Point[] {
  const { x, y, width, height, angle } = element;
  const points: Point[] = [
    [x, y],
    [x + width, y],
    [x + width, y + height],
    [x, y + height],
  ];
  return points.map((point) => rotate(point, centre(element), angle));
}

export function boxOfPoints(points: readonly Point[]): Box {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return points.length
    ? { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
    : { x: 0, y: 0, width: 0, height: 0 };
}

/** The upright box around an element as it appears on screen. */
export const boundsOf = (element: Element): Box =>
  element.angle ? boxOfPoints(corners(element)) : pick(element);

const pick = ({ x, y, width, height }: Box): Box => ({ x, y, width, height });

export function commonBounds(elements: readonly Element[]): Box {
  return boxOfPoints(
    elements.flatMap((element): Point[] => {
      const box = boundsOf(element);
      return [
        [box.x, box.y],
        [box.x + box.width, box.y + box.height],
      ];
    }),
  );
}

export const boxContains = (outer: Box, inner: Box): boolean =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height;

export const boxesOverlap = (a: Box, b: Box): boolean =>
  a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;

/** Maps each element's box from one selection box to another, for group resizing. */
export function scaleBoxes(elements: readonly Element[], from: Box, to: Box) {
  const sx = from.width ? to.width / from.width : 1;
  const sy = from.height ? to.height / from.height : 1;
  return elements.map(({ id, x, y, width, height }) => ({
    id,
    x: to.x + (x - from.x) * sx,
    y: to.y + (y - from.y) * sy,
    width: Math.abs(width * sx),
    height: Math.abs(height * sy),
  }));
}
