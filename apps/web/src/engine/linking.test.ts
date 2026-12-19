import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Action } from './elements/actions.ts';
import type { Element, ElementOf, Point } from './elements/types.ts';
import { parseElement } from './elements/validate.ts';
import { worldPoints } from './elements/settle.ts';
import type { Engine } from './engine.ts';
import { insideShape, outlineDistance } from './geometry/binding.ts';
import { flatten, labelAnchor } from './geometry/path.ts';
import { wrapText } from './geometry/text.ts';
import { setup } from './testing.ts';

type Arrow = ElementOf<'arrow'>;

const bind = (shape: Element, focus = 0) => ({ elementId: shape.id, focus, gap: 6 });
const middle = (e: Element): Point => [e.x + e.width / 2, e.y + e.height / 2];

function world() {
  const base = setup();
  const { engine, add, rect } = base;
  const arrow = (from: Element | null, to: Element | null, extra: Partial<Arrow> = {}) =>
    engine.get(
      add({
        type: 'arrow',
        x: 0,
        y: 0,
        width: 300,
        height: 0,
        points: [
          [0, 0],
          [300, 0],
        ],
        startBinding: from && bind(from),
        endBinding: to && bind(to),
        ...extra,
      }).id,
    ) as Arrow;
  const label = (container: Element, text: string) => {
    add({
      type: 'text',
      x: 0,
      y: 0,
      text,
      originalText: text,
      containerId: container.id,
      textAlign: 'center',
    });
    return engine.labelOf(container.id)!;
  };
  const get = <T extends Element>(element: T) => engine.get(element.id) as T;
  const ends = (a: Arrow) => {
    const points = worldPoints(get(a));
    return [points[0]!, points.at(-1)!] as const;
  };
  return { ...base, arrow, label, get, ends, rect };
}

describe('bound arrows', () => {
  it('stop just short of both shapes and record themselves on them', () => {
    const { rect, arrow, ends, get } = world();
    const a = rect(0, 0, 100, 60);
    const b = rect(300, 0, 100, 60);
    const link = arrow(a, b);
    expect(ends(link)).toEqual([
      [106, 30],
      [294, 30],
    ]);
    expect(get(a).boundElements).toEqual([{ id: link.id, type: 'arrow' }]);
    expect(get(b).boundElements).toEqual([{ id: link.id, type: 'arrow' }]);
  });

  it('follow a shape that is moved, resized or rotated', () => {
    const { engine, rect, arrow, ends, get } = world();
    const a = rect(0, 0, 100, 60);
    const b = rect(300, 0, 100, 60);
    const link = arrow(a, b);
    engine.dispatch({ type: 'moveElements', ids: [b.id], dx: 0, dy: 300 });
    const [start, end] = ends(link);
    expect(outlineDistance(get(a), start)).toBeGreaterThan(4);
    expect(outlineDistance(get(b), end)).toBeGreaterThan(4);
    expect(outlineDistance(get(b), end)).toBeLessThan(10);
    expect(end[1]).toBeGreaterThan(280);

    engine.dispatch({ type: 'resizeElements', boxes: [{ id: a.id, x: 0, y: 0, width: 200, height: 60 }] });
    expect(ends(link)[0]).not.toEqual(start);
    const before = ends(link)[1];
    engine.dispatch({ type: 'rotateElements', ids: [b.id], angle: 1 });
    expect(ends(link)[1]).not.toEqual(before);
    expect(outlineDistance(get(b), ends(link)[1])).toBeLessThan(10);
  });

  it('let go when their shape is deleted, and take hold again on undo', () => {
    const { engine, rect, arrow, get } = world();
    const a = rect(0, 0);
    const b = rect(300, 0);
    const link = arrow(a, b);
    engine.dispatch({ type: 'deleteElements', ids: [a.id] });
    expect(get(link)).toMatchObject({
      startBinding: null,
      endBinding: { elementId: b.id },
      isDeleted: false,
    });
    engine.undo();
    expect(get(link).startBinding).toMatchObject({ elementId: a.id });
    engine.redo();
    expect(get(link).startBinding).toBeNull();
  });

  it('are forgotten by their shapes when deleted', () => {
    const { engine, rect, arrow, get } = world();
    const a = rect(0, 0);
    const link = arrow(a, rect(300, 0));
    engine.dispatch({ type: 'deleteElements', ids: [link.id] });
    expect(get(a).boundElements).toBeNull();
  });

  it('let go when moved on their own, and stay when moved with a shape', () => {
    const { engine, rect, arrow, get } = world();
    const a = rect(0, 0);
    const b = rect(300, 0);
    const link = arrow(a, b);
    engine.dispatch({ type: 'moveElements', ids: [link.id, a.id], dx: 0, dy: 50 });
    expect(get(link)).toMatchObject({ startBinding: { elementId: a.id }, endBinding: { elementId: b.id } });
    engine.dispatch({ type: 'moveElements', ids: [link.id], dx: 0, dy: 50 });
    expect(get(link)).toMatchObject({ startBinding: null, endBinding: null });
    expect(get(a).boundElements).toBeNull();
  });

  it('carry their waypoints when both shapes move together', () => {
    const { engine, rect, arrow, get } = world();
    const a = rect(0, 0);
    const b = rect(300, 0);
    const link = arrow(a, b, {
      height: 100,
      points: [
        [0, 0],
        [150, 100],
        [300, 0],
      ],
    });
    const waypoint = worldPoints(get(link))[1]!;
    engine.dispatch({ type: 'moveElements', ids: [a.id, b.id], dx: 20, dy: 30 });
    expect(worldPoints(get(link))[1]).toEqual([waypoint[0] + 20, waypoint[1] + 30]);
    engine.dispatch({ type: 'moveElements', ids: [a.id], dx: -50, dy: 0 });
    expect(worldPoints(get(link))[1]).toEqual([waypoint[0] + 20, waypoint[1] + 30]);
  });

  it('spread apart when they join the same pair, and close up again', () => {
    const { engine, rect, arrow, ends } = world();
    const a = rect(0, 0, 100, 60);
    const b = rect(300, 0, 100, 60);
    const request = arrow(a, b);
    const response = arrow(b, a);
    expect(Math.abs(ends(request)[0][1] - ends(response)[1][1])).toBeCloseTo(14);
    engine.dispatch({ type: 'deleteElements', ids: [response.id] });
    expect(ends(request)[0][1]).toBe(30);
  });

  it('stay apart however they were aimed, with their labels clear of each other', () => {
    const { rect, arrow, label, ends, get } = world();
    const a = rect(0, 0, 100, 60);
    // Long enough for both labels to fit side by side.
    const b = rect(500, 0, 100, 60);
    const request = arrow(a, b);
    const response = arrow(b, a, { startBinding: bind(b, 0.4), endBinding: bind(a, -0.4) });
    expect(Math.abs(ends(request)[0][1] - ends(response)[1][1])).toBeCloseTo(14);
    expect(Math.abs(ends(request)[1][1] - ends(response)[0][1])).toBeCloseTo(14);
    const [first, second] = [label(request, 'POST /pay'), label(response, '200 OK')].map(get);
    const gap = Math.abs(first!.x + first!.width / 2 - (second!.x + second!.width / 2));
    expect(gap).toBeGreaterThan((first!.width + second!.width) / 2);
  });

  it('draw a loop when both ends are on one shape, which follows the shape', () => {
    const { engine, rect, arrow, get, ends } = world();
    const a = rect(100, 100, 100, 60);
    const link = arrow(a, a);
    const loop = worldPoints(get(link));
    expect(loop.length).toBeGreaterThan(3);
    expect(loop.some((point) => !insideShape(get(a), point))).toBe(true);
    expect(Math.min(...loop.map((point) => point[1]))).toBeLessThan(100);
    expect(get(link).roundness).not.toBeNull();
    engine.dispatch({ type: 'moveElements', ids: [a.id], dx: 40, dy: 0 });
    expect(ends(link)[0]).toEqual([loop[0]![0] + 40, loop[0]![1]]);
    expect(worldPoints(get(link))[1]![0]).toBeCloseTo(loop[1]![0] + 40);
  });

  it('refuse to bind to what is not there', () => {
    const { engine, rect, arrow, get } = world();
    const a = rect(0, 0);
    const ghost = { ...a, id: 'nothing' };
    const link = arrow(a, ghost);
    expect(get(link)).toMatchObject({ endBinding: null, startBinding: { elementId: a.id } });
    expect(engine.elements()).toHaveLength(2);
  });

  it('mirror with their shapes', () => {
    const { engine, rect, arrow, get, ends } = world();
    const a = rect(0, 0, 100, 100);
    const b = rect(300, 0, 100, 100);
    const link = arrow(a, b, { startBinding: bind(a, 0.5), endBinding: bind(b, 0.5) });
    const [start] = ends(link);
    engine.dispatch({ type: 'flipElements', ids: [a.id, b.id, link.id], axis: 'horizontal' });
    expect(ends(link)[0][0]).toBeCloseTo(400 - start[0]);
    expect(ends(link)[0][1]).toBeCloseTo(start[1]);
    expect(get(link).endBinding).toMatchObject({ elementId: b.id, focus: -0.5 });
  });
});

describe('labels', () => {
  it('sit in the middle of their shape and follow it', () => {
    const { engine, rect, label, get } = world();
    const box = rect(0, 0, 200, 100);
    const name = label(box, 'api');
    expect(middle(name)).toEqual(middle(box));
    engine.dispatch({ type: 'moveElements', ids: [box.id], dx: 10, dy: 20 });
    expect(middle(get(name))).toEqual([110, 70]);
    engine.dispatch({ type: 'rotateElements', ids: [box.id], angle: 1 });
    expect(get(name).angle).toBe(1);
  });

  it('wrap to the shape, which grows to hold them with 8px to spare', () => {
    const { engine, rect, label, get } = world();
    const box = rect(0, 0, 100, 40);
    const name = label(box, 'payment service with retries');
    expect(get(name).text).toContain('\n');
    expect(get(box).height).toBeGreaterThanOrEqual(get(name).height + 16);
    expect(get(box).width).toBe(100);
    engine.dispatch({ type: 'editText', id: name.id, text: 'a'.repeat(30) });
    expect(get(box).width).toBeGreaterThanOrEqual(get(name).width + 16);
    engine.undo();
    engine.undo();
    expect(get(box)).toMatchObject({ width: 100, height: 40, boundElements: null });
  });

  it('keep round and diamond shapes big enough too', () => {
    const { add, label, get } = world();
    for (const [type, share] of [
      ['ellipse', Math.SQRT1_2],
      ['diamond', 0.5],
    ] as const) {
      const shape = add({ type, x: 0, y: 0, width: 40, height: 40 });
      const name = label(shape, 'cache');
      expect(get(shape).width * share).toBeGreaterThanOrEqual(get(name).width + 16 - 1);
      expect(get(shape).height * share).toBeGreaterThanOrEqual(get(name).height + 16 - 1);
    }
  });

  it('sit on the middle of their arrow and move with it', () => {
    const { engine, rect, arrow, label, get } = world();
    const a = rect(0, 0);
    const b = rect(400, 0);
    const link = arrow(a, b);
    const name = label(link, 'gRPC');
    expect(middle(get(name))).toEqual(labelAnchor(worldPoints(get(link)), false));
    engine.dispatch({ type: 'moveElements', ids: [b.id], dx: 0, dy: 200 });
    expect(middle(get(name))[1]).toBeGreaterThan(90);
  });

  it('are what a click on them really means', () => {
    const { engine, rect, label } = world();
    const box = rect(0, 0, 200, 100);
    const name = label(box, 'api');
    expect(engine.hitTest([100, 50])?.id).toBe(box.id);
    engine.select([name.id, box.id]);
    expect(engine.selection).toEqual([box.id]);
    expect(engine.inBox({ x: -10, y: -10, width: 500, height: 500 }).map((e) => e.id)).toEqual([box.id]);
  });

  it('go, come back, lock and recolour with their owner', () => {
    const { engine, rect, label, get } = world();
    const box = rect(0, 0, 200, 100);
    const name = label(box, 'api');
    engine.dispatch({
      type: 'setStyle',
      ids: [box.id],
      style: { strokeColor: '#e03131', fillStyle: 'solid' },
    });
    expect(get(name)).toMatchObject({ strokeColor: '#e03131', fillStyle: 'hachure' });
    engine.dispatch({ type: 'setTextStyle', ids: [box.id], style: { fontSize: 36 } });
    expect(get(name).fontSize).toBe(36);
    engine.dispatch({ type: 'deleteElements', ids: [box.id] });
    expect(engine.elements()).toHaveLength(0);
    engine.undo();
    expect(engine.elements()).toHaveLength(2);
  });

  it('keep free text growing from the side it is aligned to', () => {
    const { engine, add } = world();
    const right = add({ type: 'text', x: 100, y: 0, textAlign: 'right' });
    engine.dispatch({ type: 'editText', id: right.id, text: 'load balancer' });
    const grown = engine.get(right.id)!;
    expect(grown.x + grown.width).toBeCloseTo(100);
  });
});

describe('wrapping', () => {
  it('breaks at spaces, then inside words too long for a line', () => {
    const width = (s: string) => s.length;
    expect(wrapText('to the data store', 8, width)).toEqual(['to the', 'data', 'store']);
    expect(wrapText('abcdefgh ij', 3, width)).toEqual(['abc', 'def', 'gh', 'ij']);
    expect(wrapText('a\n\nb', 10, width)).toEqual(['a', '', 'b']);
  });

  it('never loses a character or exceeds the width', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), fc.integer({ min: 2, max: 30 }), (text, max) => {
        const lines = wrapText(text, max, (s) => [...s].length);
        const bare = (s: string) => s.replace(/[ \n]/g, '');
        expect(bare(lines.join(''))).toBe(bare(text));
        for (const line of lines) expect([...line].length).toBeLessThanOrEqual(max);
      }),
    );
  });
});

/** Every reference must be matched from the other side, whatever has happened. */
function consistent(engine: Engine): void {
  const live = engine.elements();
  const byId = new Map(live.map((element) => [element.id, element]));
  for (const element of live) {
    parseElement(element);
    for (const bound of element.boundElements ?? []) {
      const other = byId.get(bound.id);
      if (bound.type === 'text') expect(other).toMatchObject({ containerId: element.id });
      else {
        const arrow = other as Arrow;
        expect([arrow.startBinding?.elementId, arrow.endBinding?.elementId]).toContain(element.id);
      }
    }
    const targets =
      element.type === 'arrow'
        ? [element.startBinding?.elementId, element.endBinding?.elementId]
        : element.type === 'text'
          ? [element.containerId]
          : [];
    for (const target of targets) {
      if (target) expect(byId.get(target)?.boundElements?.map((bound) => bound.id)).toContain(element.id);
    }
    if (element.type === 'arrow') {
      for (const point of flatten(worldPoints(element), false)) {
        expect(Number.isFinite(point[0] + point[1])).toBe(true);
      }
    }
  }
}

const pick = fc.nat(9);
const offset = fc.integer({ min: -400, max: 400 });
const step = fc.record({
  kind: fc.constantFrom(
    'move',
    'delete',
    'duplicate',
    'rotate',
    'flip',
    'resize',
    'bind',
    'label',
    'write',
    'align',
  ),
  a: pick,
  b: pick,
  c: pick,
  x: offset,
  y: offset,
});

describe('any sequence of linked changes', () => {
  it('keeps references matched and undoes back to the start', () => {
    fc.assert(
      fc.property(fc.array(step, { minLength: 1, maxLength: 40 }), (steps) => {
        const { engine, rect, arrow, label, env } = world();
        engine.begin('start');
        const a = rect(0, 0);
        const b = rect(300, 40);
        label(a, 'web');
        label(arrow(a, b), 'HTTP');
        arrow(a, a);
        engine.commit();
        const visible = () =>
          engine.elements().map((e) => ({ ...e, version: 0, versionNonce: 0, updated: 0 }));
        const start = visible();

        let entries = 0;
        for (const s of steps) {
          const all = engine.elements().filter((e) => !engine.containerOf(e));
          if (!all.length) break;
          const [first, second, third] = [s.a, s.b, s.c].map((i) => all[i % all.length]!);
          const ids = [first!.id, second!.id];
          const shapes = all.filter((e) => e.type === 'rectangle');
          const actions: Record<string, () => Action | null> = {
            move: () => ({ type: 'moveElements', ids, dx: s.x, dy: s.y }),
            delete: () => ({ type: 'deleteElements', ids: [first!.id] }),
            duplicate: () => ({ type: 'duplicateElements', ids, offset: [s.x, s.y] }),
            rotate: () => ({ type: 'rotateElements', ids, angle: s.x / 100 }),
            flip: () => ({ type: 'flipElements', ids, axis: s.y > 0 ? 'horizontal' : 'vertical' }),
            resize: () => ({
              type: 'resizeElements',
              boxes: [{ id: first!.id, x: s.x, y: s.y, width: Math.abs(s.x), height: Math.abs(s.y) }],
            }),
            align: () => ({ type: 'alignElements', ids: all.map((e) => e.id), to: 'left' }),
            write: () => {
              const text = engine.labelOf(first!.id);
              return text ? { type: 'editText', id: text.id, text: 'x '.repeat(Math.abs(s.x) % 50) } : null;
            },
            bind: () =>
              third!.type === 'arrow' && shapes.length
                ? {
                    type: 'editPath',
                    id: third!.id,
                    points: [
                      [s.x, s.y],
                      [s.y, s.x],
                    ],
                    startBinding: bind(shapes[s.a % shapes.length]!),
                    endBinding: s.y > 0 ? bind(shapes[s.b % shapes.length]!) : null,
                  }
                : null,
            label: () =>
              !engine.labelOf(first!.id) && first!.type !== 'text'
                ? {
                    type: 'addElements',
                    elements: [
                      {
                        ...engine.elements().find((e) => e.type === 'text')!,
                        id: env.id(),
                        containerId: first!.id,
                      },
                    ],
                  }
                : null,
          };
          if (s.kind === 'label' && !engine.elements().some((e) => e.type === 'text')) continue;
          const action = actions[s.kind]!();
          if (action && engine.dispatch(action).length) entries++;
          consistent(engine);
        }
        const end = visible();
        for (let i = 0; i < entries; i++) expect(engine.undo()).toBe(true);
        expect(visible()).toEqual(start);
        while (engine.redo());
        expect(visible()).toEqual(end);
      }),
      { numRuns: 200 },
    );
  });
});
