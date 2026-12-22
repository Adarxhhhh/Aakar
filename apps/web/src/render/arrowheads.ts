/** The twelve arrowheads of section 4.1, including crow's feet for database relationships. */
import type { Drawable, Options } from 'roughjs/bin/core';
import type { RoughGenerator } from 'roughjs/bin/generator';
import type { ElementOf, Point } from '../engine/index.ts';

export type Arrowhead = NonNullable<ElementOf<'arrow'>['endArrowhead']>;

/** The canvas colour, so an open head hides the line running into it. */
export const CANVAS = '#f8f4ea';

/**
 * `tip` is the end of the arrow and `[dx, dy]` the unit direction it points. `size` is how long the
 * head may be.
 */
export function arrowhead(
  generator: RoughGenerator,
  kind: Arrowhead,
  tip: Point,
  [dx, dy]: Point,
  size: number,
  base: Options,
  canvas: string = CANVAS,
): Drawable[] {
  const at = (back: number, across = 0): [number, number] => [
    tip[0] - dx * back - dy * across,
    tip[1] - dy * back + dx * across,
  ];
  const line: Options = { ...base, fill: undefined, strokeLineDash: undefined, disableMultiStroke: true };
  const stroke = (from: [number, number], to: [number, number]) => generator.line(...from, ...to, line);
  const paint = (filled: boolean): Options => ({
    ...line,
    fill: filled ? base.stroke : canvas,
    fillStyle: 'solid',
  });
  const half = size / 2;
  const triangle = (filled: boolean) =>
    generator.polygon([at(0), at(size, half), at(size, -half)], paint(filled));
  const diamond = (filled: boolean) =>
    generator.polygon([at(0), at(half, half * 0.8), at(size, 0), at(half, -half * 0.8)], paint(filled));
  const circle = (diameter: number, filled: boolean) =>
    generator.circle(...at(diameter / 2), diameter, paint(filled));
  const bar = (back: number) => stroke(at(back, half), at(back, -half));
  const foot = () => [stroke(at(size), at(0, half)), stroke(at(size), at(0, -half))];

  switch (kind) {
    case 'arrow':
      return [stroke(at(size, half), at(0)), stroke(at(size, -half), at(0))];
    case 'bar':
      return [bar(0)];
    case 'dot':
      return [circle(size * 0.55, true)];
    case 'circle':
      return [circle(size * 0.85, true)];
    case 'circle_outline':
      return [circle(size * 0.85, false)];
    case 'triangle':
      return [triangle(true)];
    case 'triangle_outline':
      return [triangle(false)];
    case 'diamond':
      return [diamond(true)];
    case 'diamond_outline':
      return [diamond(false)];
    case 'crowfoot_one':
      return [bar(half)];
    case 'crowfoot_many':
      return foot();
    case 'crowfoot_one_or_many':
      return [...foot(), bar(size)];
  }
}
