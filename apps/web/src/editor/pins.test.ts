/** Pins over the board, and a sticky note made from feedback (section 9.5). */
import { describe, expect, it } from 'vitest';
import { componentMeta } from '../engine/index.ts';
import { PIN_RADIUS } from './pins.ts';
import { setup } from './testing.ts';

function two() {
  const all = setup();
  all.editor.placeComponent('service', { at: [100, 200] });
  const a = all.engine.selection[0]!;
  all.editor.placeComponent('cache', { at: [600, 200] });
  const b = all.engine.selection[0]!;
  all.editor.zoomBy(1 / all.editor.viewport.zoom);
  return { ...all, a, b };
}

describe('pins', () => {
  it('sit at the top right of what they are about, side by side where they share an element', () => {
    const { editor, a, b } = two();
    editor.showPins([
      { id: 's1', number: 1, elements: [a] },
      { id: 's2', number: 2, elements: [a, b] },
    ]);
    const marks = editor.pinMarks();
    expect(marks.map((mark) => [mark.number, mark.shift, mark.dim])).toEqual([
      [1, 0, false],
      [2, 22, false],
      [2, 0, false],
    ]);
    const element = editor.engine.get(a)!;
    expect(marks[0]!.at).toEqual([element.x + element.width, element.y]);
  });

  it('are clicked, and a click on one does not reach the board under it', () => {
    const { editor, a } = two();
    const opened: string[] = [];
    editor.showPins([{ id: 's1', number: 1, elements: [a] }], (id) => opened.push(id));
    const [mark] = editor.pinMarks();
    const [x, y] = [mark!.at[0] - editor.viewport.scrollX, mark!.at[1] - editor.viewport.scrollY];
    expect(editor.pressPin({ x: x + PIN_RADIUS - 2, y })).toBe(true);
    expect(opened).toEqual(['s1']);
    expect(editor.pressPin({ x: x + 200, y: y + 200 })).toBe(false);
    editor.showPins(null);
    expect(editor.pressPin({ x, y })).toBe(false);
    expect(editor.pinMarks()).toEqual([]);
  });

  it('stay, dimmed, where an element was after it is deleted, and are never part of the board', () => {
    const { editor, engine, a } = two();
    const before = JSON.stringify(engine.elements());
    editor.showPins([{ id: 's1', number: 1, elements: [a] }]);
    expect(JSON.stringify(engine.elements())).toBe(before);
    expect(editor.pinMarks()[0]!.dim).toBe(false);
    engine.dispatch({ type: 'deleteElements', ids: [a] });
    const [mark] = editor.pinMarks();
    expect(mark).toMatchObject({ number: 1, dim: true });
  });

  it('are not drawn for an element that was never there', () => {
    const { editor } = two();
    editor.showPins([{ id: 's1', number: 1, elements: ['missing'] }]);
    expect(editor.pinMarks()).toEqual([]);
  });
});

describe('a sticky note from feedback', () => {
  it('goes beside its targets, carries the words and where they came from, and is one undo', () => {
    const { editor, engine, a } = two();
    const before = engine.elements().length;
    const target = engine.get(a)!;
    expect(editor.addNote('Add a cache\n\nPut it in front.', [a], 'From feedback api.s1')).toBe(true);
    const added = engine.elements().slice(before);
    const note = added.find((element) => element.type === 'rectangle')!;
    expect(componentMeta(note)).toMatchObject({ kind: 'sticky_note', notes: 'From feedback api.s1' });
    expect(added.find((element) => element.type === 'text')).toMatchObject({
      originalText: 'Add a cache\n\nPut it in front.',
    });
    // To the right of the target, touching nothing.
    expect(note.x).toBeGreaterThan(target.x + target.width);
    for (const other of engine.elements().slice(0, before)) {
      const apart =
        note.x >= other.x + other.width ||
        other.x >= note.x + note.width ||
        note.y >= other.y + other.height ||
        other.y >= note.y + note.height;
      expect(apart).toBe(true);
    }
    editor.undo();
    expect(engine.elements().filter((element) => !element.isDeleted)).toHaveLength(before);
  });

  it('is refused on a board that cannot be changed', () => {
    const { editor, engine, a } = two();
    editor.setReadOnly(true);
    const before = engine.elements().length;
    expect(editor.addNote('x', [a], 'y')).toBe(false);
    expect(engine.elements()).toHaveLength(before);
  });
});
