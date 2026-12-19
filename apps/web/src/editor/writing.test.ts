import { describe, expect, it } from 'vitest';
import { worldPoints, type ElementOf } from '../engine/index.ts';
import { picture, setup } from './testing.ts';

type Arrow = ElementOf<'arrow'>;
type Text = ElementOf<'text'>;

/** Two boxes, 100 × 60, with a gap of 300 between them. */
function pair() {
  const base = setup();
  const { editor, engine, draw, press } = base;
  editor.toggleSnap();
  const a = draw('r', [100, 100], [200, 160]);
  const b = draw('r', [500, 100], [600, 160]);
  press('Escape');
  const arrows = () => engine.elements().filter((e): e is Arrow => e.type === 'arrow');
  const texts = () => engine.elements().filter((e): e is Text => e.type === 'text');
  const ends = (i = 0) => {
    const points = worldPoints(engine.get(arrows()[i]!.id) as Arrow);
    return [points[0]!, points.at(-1)!];
  };
  /** Types into whatever the text field is showing, then presses Escape. */
  const write = (value: string) => {
    editor.typeText(value);
    press('Escape');
  };
  return { ...base, a, b, arrows, texts, ends, write };
}

describe('drawing arrows', () => {
  it('binds both ends to the shapes they are dragged between, and follows them', () => {
    const { a, b, press, drag, arrows, ends, engine } = pair();
    press('a');
    drag([195, 130], [505, 130]);
    expect(arrows()[0]).toMatchObject({
      startBinding: { elementId: a.id, gap: 6 },
      endBinding: { elementId: b.id, gap: 6 },
      endArrowhead: 'arrow',
    });
    expect(ends()).toEqual([
      [206, 130],
      [494, 130],
    ]);
    press('Escape');
    drag([500, 145], [500, 445]);
    expect(ends()[1]![1]).toBeGreaterThan(300);
    engine.undo();
    expect(ends()[1]).toEqual([494, 130]);
  });

  it('highlights the shape in reach, and leaves ends free with Ctrl or Cmd', () => {
    const { editor, a, b, press, drag, pointer, arrows } = pair();
    press('a');
    editor.pointerDown(pointer(208, 130));
    editor.pointerMove(pointer(495, 130));
    expect(editor.binding.map((shape) => shape.id)).toEqual([a.id, b.id]);
    editor.pointerMove(pointer(495, 130, { mod: true }));
    expect(editor.binding).toEqual([]);
    editor.pointerUp(pointer(495, 130, { mod: true }));
    expect(arrows()[0]).toMatchObject({ startBinding: null, endBinding: null });
    expect(editor.binding).toEqual([]);
    press('a');
    drag([250, 300], [400, 300]);
    expect(arrows()[1]).toMatchObject({ startBinding: null, endBinding: null });
  });

  it('places a path click by click and finishes on reaching a shape', () => {
    const { b, press, click, arrows, editor } = pair();
    press('a');
    click(150, 160);
    click(150, 300);
    click(550, 300);
    expect(editor.busy).toBe(true);
    click(550, 158);
    expect(editor.busy).toBe(false);
    expect(arrows()[0]!.points).toHaveLength(4);
    expect(arrows()[0]!.endBinding).toMatchObject({ elementId: b.id });
    expect(editor.tool).toBe('select');
  });

  it('snaps to 15 degrees with Shift', () => {
    const { press, drag, arrows } = pair();
    press('a');
    drag([250, 300], [350, 305], { shift: true });
    expect(arrows()[0]!.height).toBe(0);
  });

  it('makes a loop from a shape back to itself, but not from a tiny slip', () => {
    const { a, press, drag, arrows } = pair();
    press('a');
    drag([120, 100], [200, 140]);
    expect(arrows()[0]).toMatchObject({ startBinding: { elementId: a.id }, endBinding: { elementId: a.id } });
    expect(arrows()[0]!.points.length).toBeGreaterThan(3);
    press('a');
    drag([150, 100], [156, 100]);
    expect(arrows()[1]).toMatchObject({ startBinding: null, endBinding: null });
  });
});

describe('editing an arrow by its points', () => {
  const one = () => {
    const base = pair();
    base.press('a');
    base.drag([200, 130], [500, 130]);
    return base;
  };

  it('offers handles at the points and middle instead of a box', () => {
    const { editor } = one();
    expect(editor.frame()).toBeNull();
    expect(editor.handles().map((handle) => handle.id)).toEqual(['point', 'point', 'mid']);
  });

  it('drags an end off one shape and onto another, as one step', () => {
    const { a, b, drag, arrows, engine, editor } = one();
    const before = picture(editor);
    drag([494, 130], [350, 400]);
    expect(arrows()[0]).toMatchObject({ startBinding: { elementId: a.id }, endBinding: null });
    drag([350, 400], [550, 158]);
    expect(arrows()[0]!.endBinding).toMatchObject({ elementId: b.id });
    engine.undo();
    engine.undo();
    expect(picture(editor)).toEqual(before);
  });

  it('pulls a new point out of the middle, and drops it again onto a neighbour', () => {
    const { drag, arrows, ends } = one();
    drag([350, 130], [350, 250]);
    expect(arrows()[0]!.points).toHaveLength(3);
    expect(ends()[0]![1]).toBeGreaterThan(130);
    const [x, y] = ends()[0]!;
    drag([350, 250], [x + 2, y]);
    expect(arrows()[0]!.points).toHaveLength(2);
  });

  it('adds a point by double-clicking away from the middle', () => {
    const { editor, pointer, arrows } = one();
    editor.doubleClick(pointer(250, 130));
    expect(arrows()[0]!.points).toHaveLength(3);
    expect(editor.busy).toBe(false);
  });

  it('puts the arrow back when a drag is cancelled', () => {
    const { editor, pointer, press } = one();
    const before = picture(editor);
    editor.pointerDown(pointer(494, 130));
    editor.pointerMove(pointer(350, 400));
    press('Escape');
    expect(picture(editor)).toEqual(before);
  });

  it('switches to a curve and changes heads from the panel', () => {
    const { editor, arrows } = one();
    expect(editor.ui().panel).toMatchObject({ arrow: true, fill: false, text: false });
    editor.setStyle({ curve: 'round', startArrowhead: 'crowfoot_many', endArrowhead: null });
    expect(arrows()[0]).toMatchObject({
      roundness: { type: 'proportional' },
      startArrowhead: 'crowfoot_many',
      endArrowhead: null,
    });
    expect(editor.ui().panel!.style).toMatchObject({ curve: 'round', startArrowhead: 'crowfoot_many' });
  });
});

describe('writing', () => {
  it('labels a shape on double-click, as one step to undo', () => {
    const { editor, engine, a, pointer, texts, write } = pair();
    editor.doubleClick(pointer(150, 130));
    expect(editor.textEdit()).toMatchObject({ value: '', wrap: true });
    editor.typeText('Ser');
    write('Service');
    expect(texts()[0]).toMatchObject({ containerId: a.id, originalText: 'Service', textAlign: 'center' });
    expect(engine.selection).toEqual([a.id]);
    expect(editor.ui().count).toBe(2);
    engine.undo();
    expect(texts()).toHaveLength(0);
    expect(engine.get(a.id)!.boundElements).toBeNull();
  });

  it('starts a label with Enter, or by typing a capital at a selected shape', () => {
    const { editor, press, click, texts, write } = pair();
    click(100, 115);
    press('Enter');
    write('one');
    click(500, 115);
    // R alone is the rectangle tool; with Shift it is the start of a word.
    expect(press('R', { shift: true, code: 'KeyR' })).toBe(true);
    expect(editor.textEdit()!.value).toBe('R');
    write('Redis');
    expect(texts().map((t) => t.originalText)).toEqual(['one', 'Redis']);
    press('r');
    expect(editor.tool).toBe('rectangle');
  });

  it('edits an existing label, and removes it when emptied', () => {
    const { editor, engine, a, pointer, texts, write } = pair();
    editor.doubleClick(pointer(150, 130));
    write('api');
    editor.doubleClick(pointer(150, 130));
    expect(editor.textEdit()).toMatchObject({ value: 'api', replace: true });
    write('  ');
    expect(texts()).toHaveLength(0);
    expect(engine.get(a.id)!.boundElements).toBeNull();
    engine.undo();
    expect(texts()[0]!.originalText).toBe('api');
  });

  it('leaves no trace of text that was never typed', () => {
    const { editor, engine, pointer, press } = pair();
    const before = picture(editor);
    editor.doubleClick(pointer(150, 130));
    press('Escape');
    editor.doubleClick(pointer(300, 400));
    press('Escape');
    expect(picture(editor)).toEqual(before);
    engine.undo();
    // The step undone is the second rectangle, not an empty text.
    expect(engine.elements()).toHaveLength(1);
  });

  it('writes free text by clicking, and wrapped text by dragging', () => {
    const { editor, engine, press, click, drag, texts, write } = pair();
    press('t');
    click(300, 400);
    write('hello world');
    expect(texts()[0]).toMatchObject({ x: 300, autoResize: true, containerId: null });
    expect(engine.selection).toEqual([texts()[0]!.id]);
    press('t');
    drag([100, 400], [160, 420]);
    write('hello world');
    expect(texts()[1]).toMatchObject({ x: 100, width: 60, autoResize: false, text: 'hello\nworld' });
    expect(editor.tool).toBe('select');
  });

  it('keeps what was typed when something else is done', () => {
    const { editor, engine, pointer, texts } = pair();
    editor.doubleClick(pointer(150, 130));
    editor.typeText('api');
    expect(editor.busy).toBe(true);
    editor.pointerDown(pointer(300, 300));
    editor.pointerUp(pointer(300, 300));
    expect(editor.textEdit()).toBeNull();
    expect(texts()[0]!.originalText).toBe('api');
    expect(engine.canUndo).toBe(true);
  });

  it('labels an arrow from its middle', () => {
    const { editor, pointer, press, drag, arrows, texts, write } = pair();
    press('a');
    drag([200, 130], [500, 130]);
    editor.doubleClick(pointer(350, 130));
    write('gRPC');
    expect(texts()[0]!.containerId).toBe(arrows()[0]!.id);
    const label = texts()[0]!;
    expect(label.x + label.width / 2).toBe(350);
  });

  it('sizes, aligns and changes the face of text from the panel', () => {
    const { editor, click, press, texts, write } = pair();
    click(100, 115);
    press('Enter');
    write('api');
    expect(editor.ui().panel).toMatchObject({ text: true });
    editor.setStyle({ fontSize: 36, fontFamily: 3 });
    expect(texts()[0]).toMatchObject({ fontSize: 36, fontFamily: 3 });
    // The next text gets the same face.
    press('t');
    click(300, 400);
    write('next');
    expect(texts()[1]).toMatchObject({ fontSize: 36, fontFamily: 3, textAlign: 'left' });
  });

  it('keeps the opposite corner still when a text is scaled', () => {
    const { editor, press, click, drag, texts, write } = pair();
    press('t');
    click(300, 400);
    write('scale me');
    const { x, y, width, height } = texts()[0]!;
    const [hx, hy] = editor.handles().find((h) => h.id === 'nw')!.at;
    drag([hx, hy], [hx - width, hy - height]);
    const after = texts()[0]!;
    expect(after.fontSize).toBeGreaterThan(30);
    expect(after.x + after.width).toBeCloseTo(x + width, 0);
    expect(after.y + after.height).toBeCloseTo(y + height, 0);
  });

  it('widens one text from its side and scales it from a corner', () => {
    const { editor, press, click, drag, texts, write } = pair();
    press('t');
    click(300, 400);
    write('one two three four');
    const handle = (id: string) => editor.handles().find((h) => h.id === id)!.at as [number, number];
    expect(editor.handles().map((h) => h.id)).toEqual(['nw', 'ne', 'e', 'se', 'sw', 'w', 'rotate']);
    const [ex, ey] = handle('e');
    drag([ex, ey], [ex - 100, ey]);
    expect(texts()[0]).toMatchObject({ autoResize: false, fontSize: 20, width: 80 });
    expect(texts()[0]!.text).toContain('\n');
    const [sx, sy] = handle('se');
    drag([sx, sy], [sx + 80, sy + 10]);
    expect(texts()[0]!.fontSize).toBeGreaterThan(30);
  });
});
