/** The tools of milestone M2b, driven as a user would (sections 4.2 to 4.7 and 4.12). */
import { describe, expect, it } from 'vitest';
import { readClipboard, worldPoints, type ElementOf } from '../engine/index.ts';
import { picture, setup } from './testing.ts';

type Arrow = ElementOf<'arrow'>;
type Frame = ElementOf<'frame'>;

function boxes() {
  const base = setup();
  const { editor, engine, draw, press } = base;
  editor.toggleSnap();
  const a = draw('r', [100, 100], [200, 160]);
  const b = draw('r', [500, 300], [600, 360]);
  press('Escape');
  const of = (type: string) => engine.elements().filter((element) => element.type === type);
  const arrow = () => of('arrow')[0] as Arrow;
  const handle = (id: string, i = 0) =>
    editor.handles().filter((h) => h.id === id)[i]!.at as [number, number];
  return { ...base, a, b, of, arrow, handle };
}

describe('quick connect', () => {
  it('offers dots when the pointer is near the selected shape, and joins what they are dragged to', () => {
    const { editor, pointer, click, drag, handle, arrow, a, b } = boxes();
    click(100, 130);
    expect(editor.handles().filter((h) => h.id === 'connect')).toHaveLength(4);
    editor.pointerMove(pointer(800, 600));
    expect(editor.handles().filter((h) => h.id === 'connect')).toHaveLength(0);
    editor.pointerMove(pointer(150, 130));
    drag(handle('connect', 1), [550, 330]);
    expect(arrow()).toMatchObject({ startBinding: { elementId: a.id }, endBinding: { elementId: b.id } });
    expect(editor.ui().connect).toBeNull();
    expect(editor.engine.selection).toEqual([arrow().id]);
  });

  it('asks what to add when let go on empty canvas, and undoes the lot in one step', () => {
    const { editor, engine, click, drag, handle, arrow, of, a } = boxes();
    click(100, 130);
    const before = picture(editor);
    drag(handle('connect', 1), [400, 130]);
    expect(editor.ui().connect).toEqual({ x: 400, y: 130 });
    editor.chooseComponent({ kind: 'cache', name: 'Cache' });
    const added = of('rectangle').at(-1)!;
    expect(added).toMatchObject({ x: 330, y: 95, customData: { sd: { kind: 'cache' } } });
    expect(engine.labelOf(added.id)!.originalText).toBe('Cache');
    expect(arrow()).toMatchObject({ startBinding: { elementId: a.id }, endBinding: { elementId: added.id } });
    expect(worldPoints(arrow()).at(-1)![0]).toBe(324);
    expect(engine.selection).toEqual([added.id]);
    editor.undo();
    expect(picture(editor)).toEqual(before);
  });

  it('keeps the arrow loose when the menu is dismissed', () => {
    const { editor, click, drag, press, handle, arrow, of } = boxes();
    click(100, 130);
    drag(handle('connect', 1), [400, 130]);
    press('Escape');
    expect(editor.ui().connect).toBeNull();
    expect(arrow().endBinding).toBeNull();
    editor.undo();
    expect(of('arrow')).toHaveLength(0);
  });
});

describe('elbow arrows', () => {
  it('draws one when chosen, and lets its middle segment be dragged', () => {
    const { editor, press, drag, handle, arrow } = boxes();
    press('a');
    editor.setStyle({ curve: 'elbow' });
    drag([200, 130], [500, 330]);
    expect(arrow().elbowed).toBe(true);
    expect(arrow().startBinding).not.toBeNull();
    const middle = () => worldPoints(arrow());
    expect(middle().length).toBeGreaterThan(2);
    expect(editor.ui().panel!.style.curve).toBe('elbow');

    const segment = editor.handles().filter((h) => h.id === 'segment');
    expect(segment.length).toBeGreaterThan(0);
    const before = middle();
    const upright = segment.find((h) => {
      const i = before.findIndex((p, n) => n && Math.abs((p[1] + before[n - 1]![1]) / 2 - h.at[1]) < 0.1);
      return i > 0 && Math.abs(before[i]![0] - before[i - 1]![0]) < 0.1;
    })!;
    drag(upright.at as [number, number], [upright.at[0] + 60, upright.at[1]]);
    expect(arrow().adjusted).toBe(true);
    expect(middle().some(([x]) => Math.abs(x - (upright.at[0] + 60)) < 0.1)).toBe(true);
    expect(handle('point', 0)).toEqual(before[0]);
    editor.undo();
    expect(middle()).toEqual(before);
  });
});

describe('frames', () => {
  it('draws a named frame around shapes, and renames it', () => {
    const { editor, engine, press, drag, pointer, of, a } = boxes();
    press('f');
    drag([50, 50], [300, 250]);
    const frame = () => of('frame')[0] as Frame;
    expect(frame().name).toBe('Frame 1');
    expect(engine.get(a.id)!.frameId).toBe(frame().id);
    editor.doubleClick(pointer(60, 40));
    expect(editor.textEdit()).toMatchObject({ value: 'Frame 1', singleLine: true });
    editor.typeText('VPC');
    press('Escape');
    expect(frame().name).toBe('VPC');
    editor.undo();
    expect(frame().name).toBe('Frame 1');
  });

  it('keeps the old name rather than none', () => {
    const { editor, press, drag, of } = boxes();
    press('f');
    drag([50, 50], [300, 250]);
    press('Enter');
    editor.typeText('  ');
    press('Escape');
    expect((of('frame')[0] as Frame).name).toBe('Frame 1');
  });
});

describe('groups', () => {
  it('selects, moves and erases a group as one', () => {
    const { editor, engine, press, click, drag, a, b } = boxes();
    press('a', { mod: true });
    press('g', { mod: true });
    press('Escape');
    click(100, 130);
    expect(engine.selection).toEqual([a.id, b.id]);
    drag([100, 130], [100, 150]);
    expect(engine.get(b.id)!.y).toBe(320);
    press('g', { mod: true, shift: true });
    press('Escape');
    click(100, 150);
    expect(engine.selection).toEqual([a.id]);
    editor.undo();
    editor.undo();
    expect(engine.get(b.id)!.y).toBe(300);
  });
});

describe('eraser and laser', () => {
  it('marks what it passes over, deletes on release, and one undo brings it all back', () => {
    const { editor, engine, press, pointer } = boxes();
    const before = picture(editor);
    press('e');
    editor.pointerDown(pointer(100, 80));
    editor.pointerMove(pointer(100, 200));
    expect(editor.erasing.size).toBe(1);
    editor.pointerMove(pointer(500, 330));
    expect(engine.elements()).toHaveLength(2);
    editor.pointerUp(pointer(500, 330));
    expect(engine.elements()).toHaveLength(0);
    editor.undo();
    expect(picture(editor)).toEqual(before);
  });

  it('leaves no mark on the board, and fades', () => {
    const { editor, press, drag } = boxes();
    const before = picture(editor);
    press('k');
    drag([10, 10], [200, 200]);
    expect(editor.laserTrail().length).toBeGreaterThan(1);
    expect(picture(editor)).toEqual(before);
    // The test clock moves on a millisecond each time it is read.
    for (let i = 0; i < 1000; i++) editor.laserTrail();
    expect(editor.laserTrail()).toHaveLength(0);
  });
});

describe('clipboard and styles', () => {
  it('pastes copies around the pointer and selects them', () => {
    const { editor, engine, pointer, click, of } = boxes();
    click(100, 130);
    const copied = editor.copy()!;
    editor.pointerMove(pointer(800, 500));
    editor.paste(readClipboard(copied.json)!.elements);
    expect(of('rectangle')).toHaveLength(3);
    expect(engine.get(engine.selection[0]!)).toMatchObject({ x: 750, y: 470 });
    editor.pasteText('hello\r\nworld');
    expect(of('text')[0]).toMatchObject({ originalText: 'hello\nworld' });
  });

  it('cuts, and copies one shape’s look onto another', () => {
    const { editor, engine, click, press, a, b } = boxes();
    click(100, 130);
    editor.setStyle({ strokeColor: '#e03131', edges: 'sharp' });
    press('c', { mod: true, alt: true });
    press('Escape');
    click(500, 330);
    press('v', { mod: true, alt: true });
    expect(engine.get(b.id)).toMatchObject({ strokeColor: '#e03131', roundness: null });
    editor.cut();
    expect(engine.get(b.id)!.isDeleted).toBe(true);
    expect(engine.get(a.id)!.isDeleted).toBe(false);
  });

  it('selects what is right-clicked for the menu, and sets its link', () => {
    const { editor, engine, pointer, a } = boxes();
    editor.openContext(pointer(150, 130, { button: 2 }));
    expect(engine.selection).toEqual([a.id]);
    expect(editor.setLink('javascript:alert(1)')).toBe(false);
    expect(editor.setLink('https://example.com/')).toBe(true);
    expect(editor.ui().link).toMatchObject({ url: 'https://example.com/', x: 100, y: 160 });
  });
});

describe('pictures', () => {
  it('places one no larger than most of the view, keeping its shape', () => {
    const { editor, of } = boxes();
    const file = {
      id: 'b'.repeat(64),
      mimeType: 'image/png',
      data: new Uint8Array([1]),
      width: 2000,
      height: 1000,
    };
    editor.insertImage(file as Parameters<typeof editor.insertImage>[0]);
    expect(of('image')[0]).toMatchObject({ width: 600, height: 300, x: 200, y: 200 });
  });
});

/** Acceptance item 1 (section 15.4). */
describe('shortcuts, undo and redo', () => {
  it('chooses every tool by each of its keys', () => {
    const { editor, press } = setup();
    let picked = 0;
    editor.onPickImage(() => picked++);
    const tools = {
      select: 'v1',
      hand: 'h',
      rectangle: 'r2',
      diamond: 'd3',
      ellipse: 'o4',
      arrow: 'a5',
      line: 'l6',
      freedraw: 'p7',
      text: 't8',
      eraser: 'e0',
      frame: 'f',
      laser: 'k',
    };
    for (const [tool, keys] of Object.entries(tools)) {
      for (const key of keys) {
        press('Escape');
        press(key);
        expect(editor.tool).toBe(tool);
      }
    }
    press('9');
    expect(picked).toBe(1);
    press('q');
    expect(editor.keepTool).toBe(true);
  });

  it('takes back and repeats a whole session of drawing, binding, framing, grouping and editing', () => {
    const { editor, engine, draw, press, click, drag } = setup();
    const history = [picture(editor)];
    const step = (act: () => unknown) => {
      act();
      history.push(picture(editor));
    };
    const bracket = (code: 'BracketLeft' | 'BracketRight', shift = false) =>
      press(code === 'BracketLeft' ? '[' : ']', { code, mod: true, shift });

    editor.toggleSnap();
    step(() => draw('r', [100, 100], [200, 160]));
    step(() => draw('o', [400, 100], [500, 160]));
    press('a');
    step(() => drag([200, 130], [400, 130]));
    press('f');
    step(() => drag([50, 50], [600, 250]));
    press('Escape');
    press('a', { mod: true });
    step(() => press('g', { mod: true }));
    step(() => press('g', { mod: true, shift: true }));
    press('Escape');
    click(100, 130);
    step(() => press('d', { mod: true }));
    step(() => press('ArrowDown', { shift: true }));
    step(() => press('ArrowRight'));
    step(() => bracket('BracketLeft', true));
    step(() => bracket('BracketRight'));
    step(() => bracket('BracketRight', true));
    step(() => bracket('BracketLeft'));
    step(() => press('Delete'));
    press('a', { mod: true });
    step(() => press('h', { shift: true }));
    step(() => press('v', { shift: true }));
    step(() => press('l', { mod: true, shift: true }));
    expect(engine.elements().some((element) => element.locked)).toBe(true);

    const last = history.length - 1;
    for (let i = last - 1; i >= 0; i--) {
      press('z', { mod: true });
      expect(picture(editor)).toEqual(history[i]);
    }
    for (let i = 1; i <= last; i++) {
      if (i % 2) press('y', { mod: true });
      else press('z', { mod: true, shift: true });
      expect(picture(editor)).toEqual(history[i]);
    }
  });
});
