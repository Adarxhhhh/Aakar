/** Resize and rotation handles around the selection, and the geometry of dragging them. */
import {
  commonBounds,
  isLinear,
  rotate,
  type Box,
  type Element,
  type ElementBox,
  type Point,
} from '../engine/index.ts';

export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rotate';
/** Far enough out to leave room for the connector dot under it. */
export const ROTATE_OFFSET = 38;
/** Screen pixels between a text and its selection box, so no handle covers a letter. */
export const TEXT_PADDING = 6;

/** The box the handles sit on. One element keeps its own rotation; several share an upright box. */
export interface Frame {
  box: Box;
  angle: number;
  /** One text element, which is widened from its sides and scaled from its corners. */
  text?: boolean;
  /** Includes a frame, which stays upright, so there is no rotation handle. */
  upright?: boolean;
}

export function frameOf(elements: readonly Element[]): Frame | null {
  const [first] = elements;
  if (!first) return null;
  const upright = elements.some((element) => element.type === 'frame') ? { upright: true } : {};
  if (elements.length > 1) return { box: commonBounds(elements), angle: 0, ...upright };
  const { x, y, width, height, angle, type } = first;
  return { box: { x, y, width, height }, angle, ...upright, ...(type === 'text' ? { text: true } : {}) };
}

/** Which way each handle pulls: -1 is left or top, 1 is right or bottom. */
export const direction = (handle: Handle): Point => [
  pull(handle.includes('w'), handle.includes('e') && handle !== 'rotate'),
  pull(handle.startsWith('n'), handle.startsWith('s')),
];

function pull(back: boolean, forward: boolean): number {
  if (back) return -1;
  return forward ? 1 : 0;
}

const middle = ({ x, y, width, height }: Box): Point => [x + width / 2, y + height / 2];

/** The box as drawn, which for a text stands a little clear of it. */
function drawnBox({ box, text }: Frame, zoom: number): Box {
  const pad = text ? TEXT_PADDING / zoom : 0;
  return { x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2 };
}

export function framePoints(frame: Frame, zoom: number): Point[] {
  const { angle } = frame;
  const box = drawnBox(frame, zoom);
  const { x, y, width, height } = box;
  return (
    [
      [x, y],
      [x + width, y],
      [x + width, y + height],
      [x, y + height],
    ] as const
  ).map((point) => rotate(point, middle(box), angle));
}

/** Whether a side or corner handle is worth showing on a box this size. */
function shows(id: Handle, frame: Frame, box: Box, zoom: number): boolean {
  const [hx, hy] = direction(id);
  if (frame.text) return hx !== 0;
  const flatX = box.width * zoom < 1;
  const flatY = box.height * zoom < 1;
  // A flat line can only be stretched along itself.
  if ((flatX && hx) || (flatY && hy)) return false;
  // Tiny selections keep just their corners, so the handles do not cover one another.
  if (!hx && box.width * zoom < 40 && !flatY) return false;
  return hy !== 0 || box.height * zoom >= 40 || flatX;
}

export function handlesOf(frame: Frame, zoom: number): { id: Handle; at: Point }[] {
  const { angle } = frame;
  const box = drawnBox(frame, zoom);
  const [cx, cy] = middle(box);
  const ids: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
  const handles = ids
    .filter((id) => shows(id, frame, box, zoom))
    .map((id) => {
      const [hx, hy] = direction(id);
      return { id, at: [cx + (hx * box.width) / 2, cy + (hy * box.height) / 2] as Point };
    });
  if (!frame.upright) handles.push({ id: 'rotate', at: [cx, box.y - ROTATE_OFFSET / zoom] });
  return handles.map(({ id, at }) => ({ id, at: rotate(at, [cx, cy], angle) }));
}

export function hitHandle(frame: Frame, point: Point, zoom: number): Handle | undefined {
  const reach = 8 / zoom;
  return handlesOf(frame, zoom).find(({ at }) => Math.hypot(at[0] - point[0], at[1] - point[1]) <= reach)?.id;
}

export interface Resized {
  box: Box;
  flipX: boolean;
  flipY: boolean;
}

/** Takes a pointer that grabbed a padded handle back to the edge it stands for. */
export function unpadded(frame: Frame, handle: Handle, [x, y]: Point, zoom: number): Point {
  if (!frame.text) return [x, y];
  const [hx, hy] = direction(handle);
  const pad = TEXT_PADDING / zoom;
  const [dx, dy] = rotate([hx * pad, hy * pad], [0, 0], frame.angle);
  return [x - dx, y - dy];
}

/** The same proportions as before, at the scale of whichever side was dragged further. */
function evenly(box: Box, [hx, hy]: Point, [width, height]: Point): [number, number] {
  const scale = Math.max(hx ? Math.abs(width / box.width) : 0, hy ? Math.abs(height / box.height) : 0);
  return [box.width * scale * (width < 0 ? -1 : 1), box.height * scale * (height < 0 ? -1 : 1)];
}

/** The centre on one axis, `size` long, growing from the anchor the way the handle was dragged. */
function centreAlong(anchor: number, way: number, dragged: number, size: number): number {
  if (!way) return anchor;
  const towards = dragged < 0 ? -way : way;
  return anchor + (towards * size) / 2;
}

/**
 * The new box, in the frame's own unrotated axes, when a handle is dragged to `point`.
 * Dragging past the opposite side turns the box over.
 */
export function resizeBox(
  { box, angle }: Frame,
  handle: Handle,
  point: Point,
  options: { aspect: boolean; centred: boolean },
): Resized {
  const [cx, cy] = middle(box);
  const [px, py] = rotate(point, [cx, cy], -angle);
  const [hx, hy] = direction(handle);
  // The side that stays put: the one opposite the handle, or the centre.
  const anchorX = options.centred || !hx ? cx : cx - (hx * box.width) / 2;
  const anchorY = options.centred || !hy ? cy : cy - (hy * box.height) / 2;
  const span = options.centred ? 2 : 1;
  let width = hx ? (px - anchorX) * hx * span : box.width;
  let height = hy ? (py - anchorY) * hy * span : box.height;

  if (options.aspect && box.width && box.height) [width, height] = evenly(box, [hx, hy], [width, height]);

  // Never collapse to nothing, where the shape could no longer be seen or grabbed.
  const w = box.width ? Math.max(1, Math.abs(width)) : 0;
  const h = box.height ? Math.max(1, Math.abs(height)) : 0;
  // From the anchor the box grows towards the handle, or both ways when centred or on the other axis.
  const centreX = centreAlong(anchorX, options.centred ? 0 : hx, width, w);
  const centreY = centreAlong(anchorY, options.centred ? 0 : hy, height, h);
  // The anchor must stay put on screen, and rotation is about the centre, so move the new centre.
  const [wx, wy] = rotate([centreX, centreY], [cx, cy], angle);
  return { box: { x: wx - w / 2, y: wy - h / 2, width: w, height: h }, flipX: width < 0, flipY: height < 0 };
}

/** Where one of several elements goes: the same place in the new box as it had in the old. */
function placedIn(element: Element, from: Box, to: Resized, width: number, height: number): Point {
  const [ex, ey] = middle(element);
  let rx = from.width ? (ex - from.x) / from.width : 0.5;
  let ry = from.height ? (ey - from.y) / from.height : 0.5;
  if (to.flipX) rx = 1 - rx;
  if (to.flipY) ry = 1 - ry;
  return [to.box.x + rx * to.box.width - width / 2, to.box.y + ry * to.box.height - height / 2];
}

/** A line's points scaled to its new size, and mirrored if it was turned over. */
function scaledPoints(
  element: Element & { points: readonly Point[] },
  { flipX, flipY }: Resized,
  width: number,
  height: number,
): [number, number][] {
  const kx = element.width ? width / element.width : 1;
  const ky = element.height ? height / element.height : 1;
  return element.points.map(([px, py]) => [
    flipX ? width - px * kx : px * kx,
    flipY ? height - py * ky : py * ky,
  ]);
}

/** New boxes for the selected elements when their frame becomes `to`. */
export function resizeElementsTo(originals: readonly Element[], frame: Frame, to: Resized): ElementBox[] {
  const from = frame.box;
  const single = originals.length === 1;
  const sx = from.width ? to.box.width / from.width : 1;
  const sy = from.height ? to.box.height / from.height : 1;
  return originals.map((element) => {
    const width = single ? to.box.width : element.width * sx;
    const height = single ? to.box.height : element.height * sy;
    const [x, y] = single ? [to.box.x, to.box.y] : placedIn(element, from, to, width, height);
    const result: ElementBox = { id: element.id, x, y, width, height };
    if (isLinear(element)) result.points = scaledPoints(element, to, width, height);
    if (!single && element.angle && to.flipX !== to.flipY) result.angle = -element.angle;
    return result;
  });
}

/** Rotated elements in a group can only be scaled evenly without skewing them. */
export const mustKeepAspect = (elements: readonly Element[]): boolean =>
  elements.length > 1 && elements.some((element) => element.angle !== 0);
