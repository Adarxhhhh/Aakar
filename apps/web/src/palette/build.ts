/** Makes the elements a component is drawn with. They join the board through an ordinary action. */
import {
  createElement,
  type Element,
  type ElementStyle,
  type Environment,
  type Point,
  type TextStyle,
} from '../engine/index.ts';
import { componentOf, SIZES, type ComponentDef } from './catalogue.ts';

/** The colour of a new sticky note. */
export const NOTE_YELLOW = '#ffec99';

export interface Looks {
  /** What shapes are drawn with just now. */
  shape: ElementStyle;
  text: ElementStyle;
  font: Required<TextStyle>;
}

export interface Placing {
  env: Environment;
  looks: Looks;
  /** Where the middle of the component goes. */
  centre: Point;
  tech?: string;
  /** Words other than the component's own. */
  label?: string;
}

const LINE = 1.25;

/** Words on their own, roughly centred; the engine measures them properly when they join. */
export function looseText(
  words: string,
  [x, y]: Point,
  { env, looks }: Pick<Placing, 'env' | 'looks'>,
  extra: object,
): Element {
  const lines = words.split('\n');
  const { fontSize, fontFamily } = looks.font;
  const width = Math.max(...lines.map((line) => line.length)) * fontSize * 0.45;
  const height = lines.length * fontSize * LINE;
  return createElement(
    {
      ...looks.text,
      type: 'text',
      x: x - width / 2,
      y: y - height / 2,
      width,
      height,
      fontSize,
      fontFamily,
      text: words,
      originalText: words,
      ...extra,
    },
    env,
  );
}

const roundnessOf = (def: ComponentDef) => (def.shape === 'box' ? { type: 'adaptive' as const } : null);

/**
 * The elements of one component, the shape first and then its label. Empty for a kind that is not in
 * the library.
 */
export function buildComponent(kind: string, placing: Placing): Element[] {
  const def = componentOf(kind);
  if (!def) return [];
  const { env, looks, centre, tech, label } = placing;
  const [x, y] = centre;
  const sd = { kind, ...(tech ? { tech } : {}) };
  const words = label ?? tech ?? def.text;

  if (def.shape === 'text') {
    return [looseText(words, centre, placing, { customData: { sd } })];
  }
  const [width, height] = SIZES[def.shape];
  const box = { x: x - width / 2, y: y - height / 2, width, height, customData: { sd } };
  if (def.shape === 'zone') {
    return [createElement({ ...looks.shape, ...box, type: 'frame', name: label ?? def.name }, env)];
  }
  const shape = createElement(
    {
      ...looks.shape,
      ...box,
      type: def.shape === 'badge' ? 'ellipse' : 'rectangle',
      roundness: roundnessOf(def),
      ...(def.shape === 'note' ? { backgroundColor: NOTE_YELLOW, fillStyle: 'solid' as const } : {}),
    },
    env,
  );
  const text = looseText(words, centre, placing, {
    textAlign: 'center',
    verticalAlign: 'middle',
    containerId: shape.id,
  });
  return [shape, text];
}
