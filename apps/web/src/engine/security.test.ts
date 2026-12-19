/** Hostile input: whatever arrives later from files or the clipboard goes through these checks. */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Action } from './elements/actions.ts';
import { createElement } from './elements/create.ts';
import { LIMITS } from './elements/schema.ts';
import { parseElement } from './elements/validate.ts';
import { Engine } from './engine.ts';
import { EngineError } from './errors.ts';
import { setup, testEnvironment } from './testing.ts';

const env = testEnvironment();
const valid = createElement({ type: 'rectangle', x: 0, y: 0, width: 10, height: 10 }, env);

describe('parsing untrusted elements', () => {
  it.each([
    ['script link', { link: 'javascript:alert(1)' }],
    ['data link', { link: 'data:text/html,<script>1</script>' }],
    ['disguised link', { link: ' JavaScript:alert(1)' }],
    ['markup colour', { strokeColor: '"/><script>alert(1)</script>' }],
    ['css colour', { backgroundColor: 'url(https://example.com/x)' }],
    ['not a number', { x: Number.NaN }],
    ['infinity', { width: Infinity }],
    ['far away', { y: LIMITS.coordinate * 2 }],
    ['negative size', { height: -1 }],
    ['id with markup', { id: '<img src=x>' }],
    ['huge id', { id: 'a'.repeat(65) }],
    ['unknown field', { onload: 'alert(1)' }],
    ['unknown type', { type: 'iframe' }],
    ['inherited type name', { type: 'constructor' }],
    ['unknown metadata', { customData: { sd: { kind: 'cache', evil: true } } }],
  ])('refuses a %s', (_name, patch) => {
    expect(() => parseElement({ ...valid, ...patch })).toThrow(EngineError);
  });

  it.each(['https://example.com/a', 'mailto:someone@example.com'])('accepts the link %s', (link) => {
    expect(parseElement({ ...valid, link }).link).toBe(link);
  });

  it('caps text and point counts', () => {
    const text = createElement({ type: 'text', x: 0, y: 0 }, env);
    const long = 'a'.repeat(LIMITS.text + 1);
    expect(() => parseElement({ ...text, originalText: long })).toThrow(EngineError);
    // The wrapped copy has room for the line breaks, and no more.
    expect(() => parseElement({ ...text, text: long.repeat(2) })).toThrow(EngineError);
    const line = createElement({ type: 'line', x: 0, y: 0 }, env);
    const points = Array.from({ length: LIMITS.points + 1 }, () => [0, 0]);
    expect(() => parseElement({ ...line, points })).toThrow(EngineError);
  });

  it('does not let __proto__ in JSON reach any prototype', () => {
    const hostile = JSON.parse(JSON.stringify(valid).replace('{', '{"__proto__":{"polluted":1},'));
    let parsed: object = {};
    try {
      parsed = parseElement(hostile);
    } catch (error) {
      expect(error).toBeInstanceOf(EngineError);
    }
    expect('polluted' in parsed).toBe(false);
    expect('polluted' in {}).toBe(false);
  });

  it('refuses too many elements and repeated ids', () => {
    const engine = new Engine(env);
    expect(() => engine.load(Array.from({ length: LIMITS.elements + 1 }, () => valid))).toThrow(EngineError);
    expect(() => engine.load([valid, valid])).toThrow(EngineError);
  });
});

describe('dispatching hostile values', () => {
  const state = (engine: Engine) => JSON.stringify([engine.elements(), engine.canRedo]);

  it('changes nothing when any part of an action is refused', () => {
    const { engine, rect } = setup();
    const near = rect(0, 0).id;
    const edge = rect(LIMITS.coordinate - 1, 0).id;
    const before = state(engine);
    // The first element could move; the second would leave the allowed area.
    expect(() => engine.dispatch({ type: 'moveElements', ids: [near, edge], dx: 100, dy: 0 })).toThrow(
      EngineError,
    );
    expect(state(engine)).toBe(before);
  });

  it('does not let a style change reach other fields', () => {
    const { engine, rect } = setup();
    const { id } = rect(0, 0);
    for (const style of [{ id: 'other' }, { type: 'text' }, { onclick: 'x' }, { constructor: 1 }]) {
      expect(() => engine.dispatch({ type: 'setStyle', ids: [id], style: style as object })).toThrow(
        EngineError,
      );
    }
    expect(engine.get(id)).toMatchObject({ id, type: 'rectangle' });
  });

  it('only ever fails with an EngineError, and then leaves the board unchanged', () => {
    const number = fc.oneof(fc.double(), fc.constantFrom(Number.NaN, Infinity, -Infinity, 1e300, -1e300));
    const word = fc.oneof(fc.string(), fc.constantFrom('__proto__', 'constructor', 'toString', 'id1', 'id2'));
    const ids = fc.array(word, { maxLength: 4 });
    const action: fc.Arbitrary<Action> = fc.oneof(
      fc.record({ type: fc.constant('moveElements' as const), ids, dx: number, dy: number }),
      fc.record({ type: fc.constant('rotateElements' as const), ids, angle: number }),
      fc.record({ type: fc.constant('duplicateElements' as const), ids, offset: fc.tuple(number, number) }),
      fc.record({ type: fc.constant('group' as const), ids, groupId: word }),
      fc.record({
        type: fc.constant('setStyle' as const),
        ids,
        style: fc.dictionary(word, fc.anything()) as fc.Arbitrary<object>,
      }),
      fc.record({
        type: fc.constant('resizeElements' as const),
        boxes: fc.array(fc.record({ id: word, x: number, y: number, width: number, height: number }), {
          maxLength: 3,
        }),
      }),
    );
    fc.assert(
      fc.property(fc.array(action, { maxLength: 8 }), (actions) => {
        const { engine, rect } = setup();
        rect(0, 0);
        rect(50, 50);
        for (const next of actions) {
          const before = state(engine);
          try {
            engine.dispatch(next);
          } catch (error) {
            expect(error).toBeInstanceOf(EngineError);
            expect(state(engine)).toBe(before);
          }
          for (const element of engine.elements()) parseElement(element);
        }
      }),
      { numRuns: 500 },
    );
  });
});
