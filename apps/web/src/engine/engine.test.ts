import { describe, expect, it } from 'vitest';
import { createElement } from './elements/create.ts';
import { Engine } from './engine.ts';
import { HISTORY_LIMIT } from './history/history.ts';
import { setup } from './testing.ts';

const order = (engine: Engine) => engine.elements().map((element) => element.id);

describe('records', () => {
  it('are frozen and replaced, never edited', () => {
    const { engine, rect } = setup();
    const before = rect(0, 0);
    expect(() => Object.assign(before, { x: 5 })).toThrow(TypeError);
    engine.dispatch({ type: 'moveElements', ids: [before.id], dx: 5, dy: 0 });
    const after = engine.get(before.id)!;
    expect(before.x).toBe(0);
    expect(after).toMatchObject({ x: 5, version: before.version + 1 });
    expect(after.versionNonce).not.toBe(before.versionNonce);
    expect(after.updated).toBeGreaterThan(before.updated);
  });

  it('do not share objects with the caller', () => {
    const { engine, rect } = setup();
    const roundness = { type: 'adaptive' as const, value: 4 };
    const { id } = rect(0, 0);
    engine.dispatch({ type: 'setStyle', ids: [id], style: { roundness } });
    roundness.value = 99;
    expect(engine.get(id)!.roundness).toEqual({ type: 'adaptive', value: 4 });
  });
});

describe('history', () => {
  it('undoes and redoes an add', () => {
    const { engine, rect } = setup();
    const { id } = rect(0, 0);
    expect(engine.undo()).toBe(true);
    expect(engine.elements()).toEqual([]);
    expect(engine.get(id)!.isDeleted).toBe(true);
    expect(engine.redo()).toBe(true);
    expect(order(engine)).toEqual([id]);
  });

  it('keeps one entry per gesture and restores the selection', () => {
    const { engine, rect } = setup();
    const { id } = rect(0, 0);
    engine.select([id]);
    engine.begin('drag');
    for (let i = 0; i < 50; i++) engine.dispatch({ type: 'moveElements', ids: [id], dx: 1, dy: 2 });
    expect(engine.undo()).toBe(false);
    engine.commit();
    engine.select([]);
    engine.undo();
    expect(engine.get(id)).toMatchObject({ x: 0, y: 0 });
    expect(engine.selection).toEqual([id]);
    engine.redo();
    expect(engine.get(id)).toMatchObject({ x: 50, y: 100 });
  });

  it('rolls back a cancelled gesture without leaving an entry', () => {
    const { engine, rect } = setup();
    const { id } = rect(0, 0);
    engine.begin('drag');
    engine.dispatch({ type: 'moveElements', ids: [id], dx: 40, dy: 0 });
    engine.rollback();
    expect(engine.get(id)!.x).toBe(0);
    engine.undo();
    expect(engine.elements()).toEqual([]);
  });

  it('records nothing for a change that changes nothing', () => {
    const { engine, rect } = setup();
    const { id, version } = rect(0, 0);
    expect(engine.dispatch({ type: 'moveElements', ids: [id], dx: 0, dy: 0 })).toEqual([]);
    expect(engine.get(id)!.version).toBe(version);
    engine.undo();
    expect(engine.canUndo).toBe(false);
  });

  it('keeps at most 500 entries and drops redo after a new change', () => {
    const { engine, rect } = setup();
    const { id } = rect(0, 0);
    for (let i = 0; i < HISTORY_LIMIT + 20; i++) {
      engine.dispatch({ type: 'moveElements', ids: [id], dx: 1, dy: 0 });
    }
    let steps = 0;
    while (engine.undo()) steps++;
    expect(steps).toBe(HISTORY_LIMIT);
    expect(engine.get(id)!.x).toBe(20);
    engine.dispatch({ type: 'moveElements', ids: [id], dx: 1, dy: 0 });
    expect(engine.canRedo).toBe(false);
  });
});

describe('actions', () => {
  it('deletes and drops the element from the selection', () => {
    const { engine, rect } = setup();
    const { id } = rect(0, 0);
    engine.select([id]);
    engine.dispatch({ type: 'deleteElements', ids: [id] });
    expect(engine.selection).toEqual([]);
    expect(engine.hitTest([0, 30])).toBeUndefined();
    engine.undo();
    expect(engine.hitTest([0, 30])?.id).toBe(id);
  });

  it('leaves locked elements alone until they are unlocked', () => {
    const { engine, rect } = setup();
    const { id } = rect(0, 0);
    engine.dispatch({ type: 'setLocked', ids: [id], locked: true });
    engine.dispatch({ type: 'moveElements', ids: [id], dx: 9, dy: 9 });
    engine.dispatch({ type: 'deleteElements', ids: [id] });
    expect(engine.get(id)).toMatchObject({ x: 0, isDeleted: false });
    expect(engine.hitTest([0, 30])).toBeUndefined();
    expect(engine.hitTest([0, 30], 1, true)?.id).toBe(id);
    engine.dispatch({ type: 'setLocked', ids: [id], locked: false });
    engine.dispatch({ type: 'moveElements', ids: [id], dx: 9, dy: 9 });
    expect(engine.get(id)!.x).toBe(9);
  });

  it('reorders forward, backward, to front and to back', () => {
    const { engine, rect } = setup();
    const [a, b, c] = [rect(0, 0).id, rect(0, 0).id, rect(0, 0).id];
    const move = (id: string, to: 'front' | 'back' | 'forward' | 'backward') =>
      engine.dispatch({ type: 'reorderElements', ids: [id], to });
    move(a!, 'forward');
    expect(order(engine)).toEqual([b, a, c]);
    move(a!, 'front');
    expect(order(engine)).toEqual([b, c, a]);
    move(a!, 'front');
    move(a!, 'backward');
    expect(order(engine)).toEqual([b, a, c]);
    move(c!, 'back');
    expect(order(engine)).toEqual([c, b, a]);
    expect(engine.hitTest([0, 30])?.id).toBe(a);
  });

  it('rotates a pair about its shared centre', () => {
    const { engine, rect } = setup();
    const ids = [rect(0, 0, 10, 10).id, rect(90, 0, 10, 10).id];
    engine.dispatch({ type: 'rotateElements', ids, angle: Math.PI });
    expect(engine.get(ids[0]!)!.x).toBeCloseTo(90);
    expect(engine.get(ids[1]!)!.x).toBeCloseTo(0);
    expect(engine.get(ids[0]!)!.angle).toBeCloseTo(Math.PI);
  });

  it('resizes paths and text with their boxes', () => {
    const { engine, add } = setup();
    const line = add({
      type: 'line',
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      points: [
        [0, 0],
        [10, 10],
      ],
    });
    const text = add({ type: 'text', x: 0, y: 0, width: 40, height: 25, text: 'db' });
    engine.dispatch({
      type: 'resizeElements',
      boxes: [
        { id: line.id, x: 0, y: 0, width: 20, height: 30 },
        { id: text.id, x: 0, y: 0, width: 80, height: 50 },
      ],
    });
    expect(engine.get(line.id)).toMatchObject({
      points: [
        [0, 0],
        [20, 30],
      ],
    });
    expect(engine.get(text.id)).toMatchObject({ fontSize: 40 });
  });

  it('flips a path inside its box', () => {
    const { engine, add } = setup();
    const line = add({
      type: 'line',
      x: 5,
      y: 0,
      width: 10,
      height: 4,
      points: [
        [0, 0],
        [10, 4],
      ],
    });
    engine.dispatch({ type: 'flipElements', ids: [line.id], axis: 'horizontal' });
    expect(engine.get(line.id)).toMatchObject({
      x: 5,
      points: [
        [10, 0],
        [0, 4],
      ],
    });
  });

  it('duplicates on top, keeping links among the copies only', () => {
    const { engine, add, rect } = setup();
    const outside = rect(500, 500);
    const box = rect(0, 0);
    const label = add({ type: 'text', x: 0, y: 0, text: 'api', originalText: 'api', containerId: box.id });
    const arrow = add({
      type: 'arrow',
      x: 0,
      y: 0,
      startBinding: { elementId: box.id, focus: 0, gap: 6 },
      endBinding: { elementId: outside.id, focus: 0, gap: 6 },
    });
    engine.dispatch({ type: 'group', ids: [box.id, label.id], groupId: 'g1' });
    engine.dispatch({ type: 'duplicateElements', ids: [box.id, label.id, arrow.id], offset: [10, 10] });

    // The label copy comes along but is never selected by itself.
    const [boxCopy, arrowCopy] = engine.selection.map((id) => engine.get(id)!);
    const labelCopy = engine.labelOf(boxCopy!.id)!;
    expect(order(engine).slice(-3)).toEqual([boxCopy!.id, labelCopy.id, arrowCopy!.id]);
    expect(boxCopy).toMatchObject({ x: 10, y: 10 });
    expect(labelCopy).toMatchObject({ containerId: boxCopy!.id, originalText: 'api' });
    expect(boxCopy!.groupIds).not.toEqual(['g1']);
    expect(arrowCopy).toMatchObject({ startBinding: { elementId: boxCopy!.id }, endBinding: null });
  });

  it('nests groups and removes the outermost first', () => {
    const { engine, rect } = setup();
    const [a, b, c] = [rect(0, 0).id, rect(0, 0).id, rect(0, 0).id];
    engine.dispatch({ type: 'group', ids: [a!, b!], groupId: 'inner' });
    engine.dispatch({ type: 'group', ids: [a!, b!, c!], groupId: 'outer' });
    engine.dispatch({ type: 'ungroup', ids: [a!] });
    expect(engine.get(a!)!.groupIds).toEqual(['inner']);
    expect(engine.get(c!)!.groupIds).toEqual([]);
  });
});

describe('loading and events', () => {
  it('reloads what it saved and repairs broken z-order', () => {
    const { engine, rect, env } = setup();
    rect(0, 0);
    rect(1, 1);
    const saved = JSON.parse(JSON.stringify(engine.elements())) as { index: string }[];
    const fresh = new Engine(env);
    fresh.load(saved);
    expect(fresh.elements()).toEqual(engine.elements());
    fresh.load(saved.map((element) => ({ ...element, index: '!!' })));
    expect(order(fresh)).toEqual(order(engine));
    expect(() =>
      fresh.dispatch({
        type: 'addElements',
        elements: [createElement({ type: 'ellipse', x: 0, y: 0 }, env)],
      }),
    ).not.toThrow();
  });

  it('tells subscribers which elements changed, until they leave', () => {
    const { engine, rect } = setup();
    const seen: string[][] = [];
    const stop = engine.subscribe(({ changed }) => seen.push([...changed]));
    const { id } = rect(0, 0);
    stop();
    rect(1, 1);
    expect(seen).toEqual([[id]]);
  });
});
