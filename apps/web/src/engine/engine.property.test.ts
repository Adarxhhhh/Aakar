import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Action } from './elements/actions.ts';
import type { Element } from './elements/types.ts';
import { parseElement } from './elements/validate.ts';
import type { Engine } from './engine.ts';
import { hitElement } from './geometry/hit.ts';
import { setup } from './testing.ts';

/** What the user sees: bookkeeping fields change on every write, including undo. */
const visible = (engine: Engine) =>
  engine.elements().map((element: Element) => {
    const copy: Record<string, unknown> = { ...element };
    for (const key of ['version', 'versionNonce', 'updated']) delete copy[key];
    return copy;
  });

const target = fc.nat(7);
const offset = fc.integer({ min: -500, max: 500 });
const step = fc.oneof(
  fc.record({ kind: fc.constant('move'), a: target, b: target, x: offset, y: offset }),
  fc.record({
    kind: fc.constantFrom('delete', 'group', 'ungroup', 'duplicate', 'lock', 'unlock', 'style'),
    a: target,
    b: target,
    x: offset,
    y: offset,
  }),
  fc.record({
    kind: fc.constantFrom('front', 'back', 'forward', 'backward'),
    a: target,
    b: target,
    x: offset,
    y: offset,
  }),
  fc.record({
    kind: fc.constantFrom('rotate', 'flip', 'resize'),
    a: target,
    b: target,
    x: offset,
    y: offset,
  }),
);

type Step = { kind: string; a: number; b: number; x: number; y: number };

function toAction(engine: Engine, { kind, a, b, x, y }: Step, n: number): Action | null {
  const all = engine.elements();
  if (!all.length) return null;
  const ids = [all[a % all.length]!.id, all[b % all.length]!.id];
  switch (kind) {
    case 'move':
      return { type: 'moveElements', ids, dx: x, dy: y };
    case 'delete':
      return { type: 'deleteElements', ids: [ids[0]!] };
    case 'duplicate':
      return { type: 'duplicateElements', ids, offset: [x, y] };
    case 'group':
      return { type: 'group', ids, groupId: `group${n}` };
    case 'ungroup':
      return { type: 'ungroup', ids };
    case 'lock':
    case 'unlock':
      return { type: 'setLocked', ids, locked: kind === 'lock' };
    case 'style':
      return { type: 'setStyle', ids, style: { opacity: Math.abs(x) % 101 } };
    case 'rotate':
      return { type: 'rotateElements', ids, angle: x / 100 };
    case 'flip':
      return { type: 'flipElements', ids, axis: y > 0 ? 'horizontal' : 'vertical' };
    case 'resize':
      return {
        type: 'resizeElements',
        boxes: [{ id: ids[0]!, x, y, width: Math.abs(x), height: Math.abs(y) }],
      };
    default:
      return { type: 'reorderElements', ids, to: kind as 'front' };
  }
}

describe('any sequence of actions', () => {
  it('can be fully undone and redone, keeping the scene valid', () => {
    fc.assert(
      fc.property(fc.array(step, { minLength: 1, maxLength: 120 }), (steps) => {
        const { engine, rect, add } = setup();
        engine.begin('start');
        rect(0, 0);
        rect(200, 0);
        add({
          type: 'line',
          x: 0,
          y: 100,
          width: 50,
          height: 20,
          points: [
            [0, 0],
            [50, 20],
          ],
        });
        add({ type: 'text', x: 9, y: 9, width: 30, height: 25, text: 'db' });
        engine.commit();
        const start = visible(engine);

        let entries = 0;
        steps.forEach((s, n) => {
          const action = toAction(engine, s, n);
          if (action && engine.dispatch(action).length) entries++;
          const live = engine.elements();
          expect(new Set(live.map((element) => element.index)).size).toBe(live.length);
          for (const element of live) parseElement(element);
        });
        const end = visible(engine);

        for (let i = 0; i < entries; i++) expect(engine.undo()).toBe(true);
        expect(visible(engine)).toEqual(start);
        while (engine.redo());
        expect(visible(engine)).toEqual(end);
      }),
      { numRuns: 300 },
    );
  });

  it('moving and then moving back restores positions', () => {
    fc.assert(
      fc.property(offset, offset, (dx, dy) => {
        const { engine, rect } = setup();
        const { id } = rect(10, 20);
        engine.dispatch({ type: 'moveElements', ids: [id], dx, dy });
        engine.dispatch({ type: 'moveElements', ids: [id], dx: -dx, dy: -dy });
        expect(engine.get(id)).toMatchObject({ x: 10, y: 20 });
      }),
    );
  });

  it('finds the same element with the grid as by checking every one', () => {
    const place = fc.record({
      x: offset,
      y: offset,
      w: fc.nat(900),
      h: fc.nat(900),
      angle: fc.double({ min: 0, max: 6, noNaN: true }),
    });
    fc.assert(
      fc.property(fc.array(place, { maxLength: 30 }), offset, offset, (places, px, py) => {
        const { engine, add } = setup();
        for (const p of places) {
          add({
            type: 'rectangle',
            x: p.x,
            y: p.y,
            width: p.w,
            height: p.h,
            angle: p.angle,
            backgroundColor: '#ffffff',
          });
        }
        const every = engine.inBox({ x: -3000, y: -3000, width: 6000, height: 6000 }, 'touch');
        expect(every).toHaveLength(places.length);
        const topmost = [...engine.elements()].reverse().find((element) => hitElement(element, [px, py], 10));
        expect(engine.hitTest([px, py])?.id).toBe(topmost?.id);
      }),
      { numRuns: 200 },
    );
  });
});
