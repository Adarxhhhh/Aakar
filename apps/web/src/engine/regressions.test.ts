import { describe, expect, it } from 'vitest';
import { setup } from './testing.ts';

describe('regressions', () => {
  it('stays consistent when one action names an element twice', () => {
    const { engine, rect } = setup();
    const { id } = rect(0, 0);
    const box = { id, y: 0, width: 100, height: 60 };
    engine.dispatch({
      type: 'resizeElements',
      boxes: [
        { ...box, x: 50 },
        { ...box, x: 0, width: 300 },
      ],
    });
    const applied = { x: engine.get(id)!.x, width: engine.get(id)!.width };
    engine.undo();
    expect(engine.get(id)).toMatchObject({ x: 0, width: 100 });
    engine.redo();
    expect(engine.get(id)).toMatchObject(applied);
  });

  it('survives thousands of layer changes in the same narrow gap', () => {
    const { engine, rect } = setup();
    const [bottom, one, two] = [rect(0, 0).id, rect(0, 0).id, rect(0, 0).id];
    for (let i = 0; i < 3000; i++) {
      engine.dispatch({ type: 'reorderElements', ids: [i % 2 ? one! : two!], to: 'backward' });
    }
    const elements = engine.elements();
    expect(elements.map((element) => element.id)).toEqual([bottom, one, two]);
    expect(Math.max(...elements.map((element) => element.index.length))).toBeLessThan(60);
    // History keeps the last 500; undoing and redoing all of them must return to the same order.
    let steps = 0;
    while (engine.undo()) steps++;
    expect(steps).toBe(500);
    while (engine.redo());
    expect(engine.elements().map((element) => element.id)).toEqual([bottom, one, two]);
  });

  it('ignores a pointer position that is not a number', () => {
    const { engine, add } = setup();
    add({ type: 'text', x: 0, y: 0, width: 40, height: 25, text: 'db' });
    expect(engine.hitTest([Number.NaN, Number.NaN])).toBeUndefined();
  });
});
