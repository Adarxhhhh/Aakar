/**
 * Object and grid snapping (section 4.11). Pure: the caller passes the boxes to snap against and
 * the distance, which is 8 screen px converted to scene units.
 */
import type { Box } from './bounds.ts';

export const GRID = 20;

/** A line to draw: a shared edge or centre, or one of several equal gaps. */
export interface Guide {
  kind: 'align' | 'gap';
  from: readonly [number, number];
  to: readonly [number, number];
}

export interface Snap {
  dx: number;
  dy: number;
  guides: Guide[];
}

export const snapToGrid = (value: number): number => Math.round(value / GRID) * GRID;

type Axis = 'x' | 'y';
const SIZE = { x: 'width', y: 'height' } as const;
const OTHER = { x: 'y', y: 'x' } as const;
const CLOSE = 0.01;

const lines = (box: Box, axis: Axis): number[] => {
  const size = box[SIZE[axis]];
  return size ? [box[axis], box[axis] + size / 2, box[axis] + size] : [box[axis]];
};

/** The smallest shift that puts one of `values` on an edge or centre of another box. */
function alignOffset(values: readonly number[], others: readonly Box[], axis: Axis, within: number) {
  let best: number | undefined;
  for (const other of others) {
    for (const line of lines(other, axis)) {
      for (const value of values) {
        const offset = line - value;
        if (Math.abs(offset) <= within && (best === undefined || Math.abs(offset) < Math.abs(best))) {
          best = offset;
        }
      }
    }
  }
  return best;
}

/** Boxes in the same row or column as `box`, in order along the axis. */
function neighbours(box: Box, others: readonly Box[], axis: Axis): Box[] {
  const cross = OTHER[axis];
  return others
    .filter((o) => o[cross] < box[cross] + box[SIZE[cross]] && box[cross] < o[cross] + o[SIZE[cross]])
    .sort((a, b) => a[axis] - b[axis]);
}

/** Positions along the axis where `box` would leave a gap equal to one already there. */
function gapPositions(box: Box, row: readonly Box[], axis: Axis): number[] {
  const size = SIZE[axis];
  const end = (b: Box) => b[axis] + b[size];
  const found: number[] = [];
  for (let i = 0; i + 1 < row.length; i++) {
    const a = row[i]!;
    const b = row[i + 1]!;
    const gap = b[axis] - end(a);
    if (gap <= 0) continue;
    found.push(end(b) + gap, a[axis] - gap - box[size]);
    if (gap > box[size]) found.push((end(a) + b[axis] - box[size]) / 2);
  }
  return found;
}

/** The gaps equal to one that touches `box`, once three or more boxes are evenly spaced. */
function gapGuides(box: Box, row: readonly Box[], axis: Axis): Guide[] {
  const size = SIZE[axis];
  const all = [...row, box].sort((a, b) => a[axis] - b[axis]);
  const gaps = all.slice(1).map((next, i) => {
    const before = all[i]!;
    return { before, next, length: next[axis] - before[axis] - before[size] };
  });
  const own = gaps.filter((g) => g.length > 0 && (g.before === box || g.next === box));
  const equal = gaps.filter((g) => own.some((o) => Math.abs(o.length - g.length) < CLOSE));
  if (equal.length < 2) return [];
  const cross = OTHER[axis];
  const level = box[cross] + box[SIZE[cross]] / 2;
  return equal.map(({ before, next }) => {
    const start = before[axis] + before[size];
    return axis === 'x'
      ? { kind: 'gap', from: [start, level], to: [next.x, level] }
      : { kind: 'gap', from: [level, start], to: [level, next.y] };
  });
}

function alignGuides(box: Box, others: readonly Box[], axis: Axis): Guide[] {
  const cross = OTHER[axis];
  const guides: Guide[] = [];
  for (const value of lines(box, axis)) {
    const sharing = others.filter((o) => lines(o, axis).some((line) => Math.abs(line - value) < CLOSE));
    if (!sharing.length) continue;
    const all = [...sharing, box];
    const low = Math.min(...all.map((b) => b[cross]));
    const high = Math.max(...all.map((b) => b[cross] + b[SIZE[cross]]));
    guides.push(
      axis === 'x'
        ? { kind: 'align', from: [value, low], to: [value, high] }
        : { kind: 'align', from: [low, value], to: [high, value] },
    );
  }
  return guides;
}

/** Snaps a box being moved. A box of no size snaps a single point, as when drawing or resizing. */
export function snapBox(box: Box, others: readonly Box[], within: number, spacing = true): Snap {
  const offset = (axis: Axis): number => {
    let best = alignOffset(lines(box, axis), others, axis, within);
    if (spacing) {
      for (const position of gapPositions(box, neighbours(box, others, axis), axis)) {
        const shift = position - box[axis];
        if (Math.abs(shift) <= within && (best === undefined || Math.abs(shift) < Math.abs(best))) {
          best = shift;
        }
      }
    }
    return best ?? 0;
  };
  const dx = offset('x');
  const dy = offset('y');
  const snapped = { ...box, x: box.x + dx, y: box.y + dy };
  const guides = (['x', 'y'] as const).flatMap((axis) => [
    ...alignGuides(snapped, others, axis),
    ...(spacing ? gapGuides(snapped, neighbours(snapped, others, axis), axis) : []),
  ]);
  return { dx, dy, guides };
}
