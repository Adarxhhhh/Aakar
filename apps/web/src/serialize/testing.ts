/** Draws boards through the engine, as the editor would, for the serializer's tests. */
import {
  BIND_GAP,
  createElement,
  Engine,
  pathGeometry,
  type Element,
  type ElementType,
  type NewElement,
  type Point,
} from '../engine/index.ts';
import { testEnvironment } from '../engine/testing.ts';
import { emptyBoard, type BoardData, type BoardMeta } from '../files/board.ts';
import type { Notes } from '../files/notes.ts';

export interface Meaning {
  kind?: string;
  step?: string;
  [detail: string]: unknown;
}

const customData = ({ kind, step, ...rest }: Meaning) => ({
  ...(kind ? { sd: { kind, ...rest } } : {}),
  ...(step ? { stepId: step } : {}),
});

export function sketch() {
  const env = testEnvironment();
  const engine = new Engine(env);
  const add = <T extends ElementType>(init: NewElement<T>): string => {
    const element = createElement(init, env) as Element;
    engine.dispatch({ type: 'addElements', elements: [element] });
    return element.id;
  };
  const words = (text: string) => ({ text, originalText: text });
  const label = (containerId: string, text: string) =>
    add({
      type: 'text',
      x: 0,
      y: 0,
      containerId,
      textAlign: 'center',
      verticalAlign: 'middle',
      ...words(text),
    });

  /** A 160 by 80 box, with its words bound to it. */
  const box = (x: number, y: number, text = '', meaning: Meaning = {}, type: ElementType = 'rectangle') => {
    const id = add({ type, x, y, width: 160, height: 80, customData: customData(meaning) });
    if (text) label(id, text);
    return id;
  };
  const text = (x: number, y: number, said: string, meaning: Meaning = {}) =>
    add({
      type: 'text',
      x,
      y,
      width: said.length * 9,
      height: 25,
      customData: customData(meaning),
      ...words(said),
    });
  const frame = (x: number, y: number, width: number, height: number, name: string, meaning: Meaning = {}) =>
    add({ type: 'frame', x, y, width, height, name, customData: customData(meaning) });

  /** Each end is an element to bind to, or a point to leave loose. */
  const arrow = (
    from: string | Point,
    to: string | Point,
    {
      said,
      step,
      heads,
      dashed,
      ...meta
    }: {
      said?: string;
      step?: string;
      dashed?: boolean;
      heads?: 'both' | 'start';
      mode?: 'sync' | 'async';
      protocol?: string;
      seq?: number;
      qps?: string;
      payload?: string;
    } = {},
  ) => {
    const at = (end: string | Point): Point => {
      if (typeof end !== 'string') return end;
      const { x, y, width, height } = engine.get(end)!;
      return [x + width / 2, y + height / 2];
    };
    const binding = (end: string | Point) =>
      typeof end === 'string' ? { elementId: end, focus: 0, gap: BIND_GAP } : null;
    const sd = Object.keys(meta).length ? { sd: { mode: 'sync' as const, ...meta } } : {};
    const id = add({
      type: 'arrow',
      ...pathGeometry([at(from), at(to)]),
      startBinding: binding(from),
      endBinding: binding(to),
      strokeStyle: dashed ? 'dashed' : 'solid',
      startArrowhead: heads ? 'arrow' : null,
      endArrowhead: heads === 'start' ? null : 'arrow',
      customData: { ...sd, ...(step ? { stepId: step } : {}) } as never,
    });
    if (said) label(id, said);
    return id;
  };

  const board = (meta: Partial<BoardMeta> = {}, notes: Notes = {}): BoardData => {
    const empty = emptyBoard('Board', 1000);
    return { ...empty, meta: { ...empty.meta, ...meta }, notes, elements: engine.elements() };
  };
  return { engine, env, add, label, box, text, frame, arrow, board };
}
