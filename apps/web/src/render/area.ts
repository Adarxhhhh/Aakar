/** How much of the board an exported picture shows. */
import { boundsOf, bulge, FRAME_NAME, type Box, type Element } from '../engine/index.ts';

/** Room around the drawing for stroke width, wobble and arrowheads. */
export const PADDING = 24;

const overlap = (a: Box, b: Box): Box | null => {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const width = Math.min(a.x + a.width, b.x + b.width) - x;
  const height = Math.min(a.y + a.height, b.y + b.height) - y;
  return width >= 0 && height >= 0 ? { x, y, width, height } : null;
};

/** What of an element can be seen: a child of a frame only as far as the frame reaches. */
function seen(element: Element, frames: ReadonlyMap<string, Element>): Box | null {
  const box = boundsOf(element);
  const spill = bulge(element);
  const own = {
    x: box.x - spill,
    y: box.y - spill,
    width: box.width + spill * 2,
    height: box.height + spill * 2,
  };
  if (element.type === 'frame') {
    return { ...own, y: own.y - FRAME_NAME.room, height: own.height + FRAME_NAME.room };
  }
  const holder = element.frameId ? frames.get(element.frameId) : undefined;
  return holder ? overlap(own, holder) : own;
}

export function exportBox(elements: readonly Element[], padding: number = PADDING): Box {
  const frames = new Map(
    elements.flatMap((element) => (element.type === 'frame' ? [[element.id, element]] : [])),
  );
  const boxes = elements.flatMap((element) => seen(element, frames) ?? []);
  const left = boxes.reduce((least, box) => Math.min(least, box.x), Infinity);
  const top = boxes.reduce((least, box) => Math.min(least, box.y), Infinity);
  const right = boxes.reduce((most, box) => Math.max(most, box.x + box.width), -Infinity);
  const bottom = boxes.reduce((most, box) => Math.max(most, box.y + box.height), -Infinity);
  if (!boxes.length) return { x: 0, y: 0, width: padding * 2, height: padding * 2 };
  return {
    x: left - padding,
    y: top - padding,
    width: right - left + padding * 2,
    height: bottom - top + padding * 2,
  };
}
