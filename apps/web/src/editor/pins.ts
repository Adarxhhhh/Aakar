/**
 * Pins (section 9.5): a numbered round mark at the top right of each element a suggestion is about. They
 * are drawn over the board and are never part of it, so nothing here touches the scene or its history.
 */
import { boundsOf, type Element, type Point } from '../engine/index.ts';
import { toScreen, type Viewport } from '../render/viewport.ts';

/** One suggestion: its number, and the elements it is about. */
export interface Pin {
  id: string;
  number: number;
  elements: readonly string[];
}

export interface PinMark {
  id: string;
  number: number;
  /** The element's top right corner, in scene units. */
  at: Point;
  /** How far to the right, in screen pixels, where pins share an element. */
  shift: number;
  /** The element has been deleted since: the pin stays where it was, and is greyed. */
  dim: boolean;
}

export const PIN_RADIUS = 10;
const PIN_STEP = 2 * PIN_RADIUS + 2;

/**
 * Where each pin goes. `memory` holds where an element's corner last was, so that a pin outlives its element
 * for as long as the page is open; one for an element never seen is not drawn.
 */
export function pinMarks(
  pins: readonly Pin[],
  find: (id: string) => Element | undefined,
  memory: Map<string, Point>,
): PinMark[] {
  const used = new Map<string, number>();
  return pins.flatMap(({ id, number, elements }) =>
    elements.flatMap((elementId): PinMark[] => {
      const element = find(elementId);
      const present = element !== undefined && !element.isDeleted;
      if (present) {
        const box = boundsOf(element);
        memory.set(elementId, [box.x + box.width, box.y]);
      }
      const at = memory.get(elementId);
      if (!at) return [];
      const count = used.get(elementId) ?? 0;
      used.set(elementId, count + 1);
      return [{ id, number, at, shift: count * PIN_STEP, dim: !present }];
    }),
  );
}

/** The pin under a screen point, the one drawn last where they overlap. */
export function pinAt(marks: readonly PinMark[], viewport: Viewport, [x, y]: Point): PinMark | undefined {
  return marks.findLast(({ at, shift }) => {
    const [px, py] = toScreen(viewport, at);
    return Math.hypot(x - (px + shift), y - py) <= PIN_RADIUS + 1;
  });
}
