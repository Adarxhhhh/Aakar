/**
 * What a component or a numbered arrow shows besides its outline: an icon, chips for its technology,
 * replicas, shards and role, and a flow number. Worked out here once, for the canvas and SVG alike, in the
 * element's own coordinates.
 */
import { componentMeta, edgeMeta, flatten, isCurved, type Element, type Point } from '../engine/index.ts';
import { componentOf, type Shape as ComponentShape } from '../palette/catalogue.ts';
import { ICONS } from '../palette/icons.ts';

export const ICON_SIZE = 16;
export const CHIP_HEIGHT = 16;
export const CHIP_FONT = 11;
export const BADGE_RADIUS = 10;
/** The longest technology name a chip carries before it is cut short with an ellipsis. */
export const TECH_CHIP_LETTERS = 14;
/** How far each copy of a replicated component stands behind the one before. */
export const STACK = 6;
/** How far along its line a flow number sits, and at most how far in scene units. */
const BADGE_ALONG = 0.25;
const BADGE_REACH = 32;

export const componentShape = (element: Element): ComponentShape | undefined =>
  componentOf(componentMeta(element)?.kind)?.shape;

/** How tall the rim of a cylinder's lid is, from its middle. */
export const lidOf = (height: number): number => Math.min(12, height * 0.15);

export function iconOf(element: Element): { d: string; x: number; y: number } | null {
  const kind = componentMeta(element)?.kind;
  const shape = componentShape(element);
  if (!kind || (shape !== 'box' && shape !== 'cylinder')) return null;
  const d = ICONS[kind];
  if (!d) return null;
  // A cylinder has its icon on the lid, clear of the label, which fills most of the body.
  if (shape === 'cylinder') {
    const y = Math.max(0, lidOf(element.height) - ICON_SIZE / 2);
    return { d, x: (element.width - ICON_SIZE) / 2, y };
  }
  return { d, x: 6, y: 6 };
}

/** How many copies show behind a component: one for two replicas, two for any more. */
export function stackOf(element: Element): number {
  const replicas = componentShape(element) ? (componentMeta(element)?.replicas ?? 1) : 1;
  return Math.min(2, Math.max(0, replicas - 1));
}

export interface Chip {
  text: string;
  x: number;
  y: number;
  width: number;
}

const chipWidth = (text: string) => Math.ceil(text.length * CHIP_FONT * 0.56) + 10;

/** A technology's name is kept to what fits on a chip. */
const shortened = (text: string) =>
  text.length > TECH_CHIP_LETTERS ? `${text.slice(0, TECH_CHIP_LETTERS - 1)}…` : text;

function chipWords(element: Element): string[] {
  const meta = componentMeta(element);
  if (!meta || !componentShape(element)) return [];
  const { tech, replicas = 1, shards = 1, role } = meta;
  return [
    ...(tech ? [shortened(tech)] : []),
    ...(replicas > 1 ? [`x${replicas}`] : []),
    ...(shards > 1 ? [`${shards} shards`] : []),
    ...(role ? [role] : []),
  ];
}

/** A row of chips astride the bottom edge. */
export function chipsOf(element: Element): Chip[] {
  const words = chipWords(element);
  if (!words.length) return [];
  const widths = words.map(chipWidth);
  const total = widths.reduce((sum, width) => sum + width + 4, -4);
  let x = (element.width - total) / 2;
  return words.map((text, i) => {
    const chip = { text, x, y: element.height - CHIP_HEIGHT / 2, width: widths[i]! };
    x += chip.width + 4;
    return chip;
  });
}

/** The point a given distance along a path. */
function along(points: readonly Point[], distance: number): Point {
  let left = distance;
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b] = [points[i]!, points[i + 1]!];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (left <= length && length > 0) {
      const t = left / length;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    left -= length;
  }
  return points.at(-1)!;
}

export function badgeOf(element: Element): { at: Point; text: string } | null {
  if (element.type !== 'arrow' || element.points.length < 2) return null;
  const seq = edgeMeta(element)?.seq;
  if (seq === undefined) return null;
  const path = flatten(element.points, isCurved(element));
  const total = path
    .slice(1)
    .reduce((sum, b, i) => sum + Math.hypot(b[0] - path[i]![0], b[1] - path[i]![1]), 0);
  return { at: along(path, Math.min(BADGE_REACH, total * BADGE_ALONG)), text: String(seq) };
}

/** Room decorations may take outside the element's box, beyond what a plain shape needs. */
export function decorationSpill(element: Element): number {
  const chips = chipsOf(element);
  const wide = chips.length ? Math.max(0, -chips[0]!.x) : 0;
  return Math.max(wide, stackOf(element) * STACK, badgeOf(element) ? BADGE_RADIUS : 0);
}
