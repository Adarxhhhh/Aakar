/** Deterministic helpers shared by the engine tests. */
import { createElement, type NewElement } from './elements/create.ts';
import type { Environment } from './elements/random.ts';
import type { Element, ElementOf, ElementType } from './elements/types.ts';
import { Engine } from './engine.ts';

export function testEnvironment(): Environment {
  let ids = 0;
  let numbers = 0;
  let time = 0;
  return { now: () => ++time, randomInt: () => ++numbers, id: () => `id${++ids}` };
}

export function setup() {
  const env = testEnvironment();
  const engine = new Engine(env);
  const add = <T extends ElementType>(init: NewElement<T>): ElementOf<T> => {
    const element = createElement(init, env);
    engine.dispatch({ type: 'addElements', elements: [element as Element] });
    return engine.get(element.id) as ElementOf<T>;
  };
  const rect = (x: number, y: number, width = 100, height = 60) =>
    add({ type: 'rectangle', x, y, width, height });
  return { env, engine, add, rect };
}
