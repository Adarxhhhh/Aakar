import { describe, expect, it } from 'vitest';
import { boundsOf, type ElementOf } from '../engine/index.ts';
import { handlesOf } from './handles.ts';
import { picture, setup } from './testing.ts';

const box = ({ x, y, width, height }: { x: number; y: number; width: number; height: number }) => [
  x,
  y,
  width,
  height,
];

/** Where a handle of the current selection is on screen (at 100% zoom). */
const handle = (editor: ReturnType<typeof setup>['editor'], id: string): [number, number] => {
  const found = handlesOf(editor.frame()!, editor.viewport.zoom).find((h) => h.id === id)!;
  return [found.at[0], found.at[1]];
};

describe('drawing', () => {
  it('draws each shape by dragging, selects it and returns to selection', () => {
    for (const [key, type] of [
      ['r', 'rectangle'],
      ['d', 'diamond'],
      ['o', 'ellipse'],
      ['l', 'line'],
      ['p', 'freedraw'],
    ] as const) {
      const { editor, draw } = setup();
      const element = draw(key, [100, 100], [300, 200]);
      expect(element.type).toBe(type);
      expect(box(element)).toEqual([100, 100, 200, 100]);
      expect(editor.tool).toBe('select');
      expect(editor.engine.selection).toEqual([element.id]);
    }
  });

  it('ignores a click that drew nothing', () => {
    const { engine, press, click } = setup();
    press('r');
    click(50, 50);
    expect(engine.elements()).toHaveLength(0);
    expect(engine.canUndo).toBe(false);
  });

  it('makes a dot with a tap of the pencil', () => {
    const { engine, press, click } = setup();
    press('p');
    click(50, 50);
    expect(engine.elements()).toHaveLength(1);
  });

  it('keeps the tool when asked to', () => {
    const { editor, engine, press, drag } = setup();
    press('r');
    press('q');
    drag([0, 0], [50, 50]);
    drag([100, 0], [150, 50]);
    expect(engine.elements()).toHaveLength(2);
    expect(editor.tool).toBe('rectangle');
  });

  it('makes squares with Shift and draws from the centre with Alt', () => {
    const { only, press, drag } = setup();
    press('r');
    drag([100, 100], [180, 130], { shift: true, alt: true });
    expect(box(only())).toEqual([20, 20, 160, 160]);
  });

  it('places a line point by point and closes it at the start', () => {
    const { only, press, click, pointer, editor } = setup();
    press('l');
    click(0, 0);
    click(100, 0);
    click(100, 100);
    editor.pointerMove(pointer(40, 60));
    expect(editor.draft).not.toBeNull();
    click(2, 2);
    const line = only() as ElementOf<'line'>;
    expect(line.polygon).toBe(true);
    expect(line.points).toEqual([
      [0, 0],
      [100, 0],
      [100, 100],
      [0, 0],
    ]);
    expect(editor.busy).toBe(false);
  });

  it('finishes a line with Enter, keeping points inside the box', () => {
    const { only, press, click } = setup();
    press('l');
    click(100, 100);
    click(40, 180);
    press('Enter');
    expect(box(only())).toEqual([40, 100, 60, 80]);
    expect((only() as ElementOf<'line'>).points).toEqual([
      [60, 0],
      [0, 80],
    ]);
  });

  it('gives the next shape of a tool the style last used with it', () => {
    const { editor, draw } = setup();
    draw('r', [0, 0], [50, 50]);
    editor.setStyle({ strokeColor: '#e03131', edges: 'sharp' });
    const next = draw('r', [100, 0], [150, 50]);
    expect(next).toMatchObject({ strokeColor: '#e03131', roundness: null });
    expect(draw('o', [200, 0], [250, 50]).strokeColor).toBe('#1e1e1e');
  });
});

describe('selection and transforms', () => {
  it('moves by dragging the outline, as one step to undo', () => {
    const { editor, only, draw, drag } = setup();
    editor.toggleSnap();
    draw('r', [100, 100], [200, 160]);
    // Away from the handles, which sit at the corners and the middle of each side.
    drag([100, 115], [130, 135]);
    expect(box(only())).toEqual([130, 120, 100, 60]);
    editor.undo();
    expect(box(only())).toEqual([100, 100, 100, 60]);
    editor.redo();
    expect(box(only())).toEqual([130, 120, 100, 60]);
  });

  it('moves to where the pointer was let go, even if the moves before that were lost', () => {
    const { editor, pointer, draw, only } = setup();
    draw('r', [100, 100], [200, 180]);
    editor.pointerDown(pointer(150, 140));
    editor.pointerMove(pointer(210, 140));
    editor.pointerUp(pointer(450, 140));
    expect(box(only())).toEqual([400, 100, 100, 80]);
  });

  it('selects with a drag box, adds with Shift, and Alt takes anything touched', () => {
    const { engine, draw, drag, click, press } = setup();
    const a = draw('r', [100, 100], [200, 160]);
    const b = draw('r', [300, 100], [400, 160]);
    press('Escape');
    drag([50, 50], [250, 250]);
    expect(engine.selection).toEqual([a.id]);
    click(300, 130, { shift: true });
    expect(engine.selection).toEqual([a.id, b.id]);
    click(300, 130, { shift: true });
    expect(engine.selection).toEqual([a.id]);
    press('Escape');
    drag([50, 50], [320, 250], { alt: true });
    expect(engine.selection).toEqual([a.id, b.id]);
  });

  it('duplicates with Alt-drag in one step, leaving the original', () => {
    const { editor, engine, draw, drag } = setup();
    editor.toggleSnap();
    const original = draw('r', [100, 100], [200, 160]);
    drag([100, 115], [100, 315], { alt: true });
    expect(engine.elements().map(box)).toEqual([
      [100, 100, 100, 60],
      [100, 300, 100, 60],
    ]);
    expect(engine.selection).not.toContain(original.id);
    editor.undo();
    expect(engine.elements()).toHaveLength(1);
  });

  it('resizes from a corner, turning the box over past the far side', () => {
    const { editor, only, draw, drag } = setup();
    editor.toggleSnap();
    draw('r', [100, 100], [200, 160]);
    drag(handle(editor, 'se'), [300, 220]);
    expect(box(only())).toEqual([100, 100, 200, 120]);
    drag(handle(editor, 'se'), [40, 40]);
    expect(box(only())).toEqual([40, 40, 60, 60]);
  });

  it('keeps the shape with Shift and resizes about the centre with Alt', () => {
    const { editor, only, draw, drag } = setup();
    editor.toggleSnap();
    draw('r', [100, 100], [200, 150]);
    drag(handle(editor, 'se'), [300, 160], { shift: true });
    expect(box(only())).toEqual([100, 100, 200, 100]);
    drag(handle(editor, 'e'), [320, 150], { alt: true });
    expect(box(only())).toEqual([80, 100, 240, 100]);
  });

  it('keeps the far corner fixed when resizing a rotated shape', () => {
    const { editor, engine, only, draw, drag } = setup();
    editor.toggleSnap();
    const shape = draw('r', [100, 100], [200, 160]);
    engine.dispatch({ type: 'rotateElements', ids: [shape.id], angle: Math.PI / 2 });
    const anchor = handle(editor, 'nw');
    drag(handle(editor, 'se'), [handle(editor, 'se')[0] - 40, handle(editor, 'se')[1] + 30]);
    const after = handle(editor, 'nw');
    expect(after[0]).toBeCloseTo(anchor[0]);
    expect(after[1]).toBeCloseTo(anchor[1]);
    expect(only().angle).toBeCloseTo(Math.PI / 2);
  });

  it('never shrinks a shape away to nothing', () => {
    const { editor, only, draw, drag } = setup();
    editor.toggleSnap();
    draw('r', [100, 100], [200, 160]);
    drag(handle(editor, 'se'), [100, 100]);
    expect(box(only())).toEqual([100, 100, 1, 1]);
  });

  it('scales line points with the box and mirrors them when turned over', () => {
    const { editor, only, draw, drag } = setup();
    editor.toggleSnap();
    draw('l', [100, 100], [200, 200]);
    drag(handle(editor, 'se'), [300, 200]);
    expect((only() as ElementOf<'line'>).points).toEqual([
      [0, 0],
      [200, 100],
    ]);
    drag(handle(editor, 'e'), [0, 150]);
    expect((only() as ElementOf<'line'>).points).toEqual([
      [100, 0],
      [0, 100],
    ]);
  });

  it('rotates with the handle, in 15 degree steps with Shift', () => {
    const { editor, only, draw, drag } = setup();
    draw('r', [100, 100], [200, 160]);
    drag(handle(editor, 'rotate'), [260, 128], { shift: true });
    expect(only().angle).toBeCloseTo(Math.PI / 2);
  });

  it('puts everything back when a gesture is cancelled', () => {
    const { editor, only, draw, pointer } = setup();
    draw('r', [100, 100], [200, 160]);
    const before = box(only());
    editor.pointerDown(pointer(...handle(editor, 'se')));
    editor.pointerMove(pointer(400, 400));
    editor.keyDown({ key: 'Escape', code: 'Escape', shift: false, alt: false, mod: false });
    expect(box(only())).toEqual(before);
    expect(editor.busy).toBe(false);
  });

  it('nudges, deletes, duplicates, locks and reorders from the keyboard', () => {
    const { editor, engine, only, draw, press, drag } = setup();
    draw('r', [100, 100], [200, 160]);
    press('ArrowRight');
    press('ArrowDown', { shift: true });
    expect(box(only())).toEqual([101, 110, 100, 60]);

    press('d', { mod: true });
    expect(engine.elements()).toHaveLength(2);
    const [first, second] = engine.elements();
    press('BracketLeft', { mod: true, shift: true });
    expect(engine.elements().map((e) => e.id)).toEqual([second!.id, first!.id]);
    press('Delete');
    expect(engine.elements()).toHaveLength(1);

    press('a', { mod: true });
    press('l', { mod: true, shift: true });
    expect(only().locked).toBe(true);
    expect(editor.frame()).toBeNull();
    drag([101, 140], [300, 300]);
    expect(box(only())).toEqual([101, 110, 100, 60]);
    press('l', { mod: true, shift: true });
    expect(only().locked).toBe(false);
  });

  it('aligns and distributes the selection', () => {
    const { editor, engine, draw, press } = setup();
    draw('r', [0, 0], [50, 50]);
    draw('r', [60, 100], [110, 150]);
    draw('r', [300, 35], [350, 85]);
    press('a', { mod: true });
    editor.distribute('horizontal');
    expect(engine.elements().map((e) => e.x)).toEqual([0, 150, 300]);
    editor.align('bottom');
    expect(engine.elements().map((e) => boundsOf(e).y + e.height)).toEqual([150, 150, 150]);
    editor.undo();
    expect(engine.elements().map((e) => e.y)).toEqual([0, 100, 35]);
  });

  it('previews a style and records it as one step', () => {
    const { editor, only, draw } = setup();
    draw('r', [0, 0], [50, 50]);
    for (const opacity of [80, 60, 40]) editor.setStyle({ opacity }, true);
    editor.finishStyle();
    editor.undo();
    expect(only().opacity).toBe(100);
    editor.redo();
    expect(only().opacity).toBe(40);
  });

  it('refuses a colour that is not a colour', () => {
    const { editor, only, draw } = setup();
    draw('r', [0, 0], [50, 50]);
    editor.setStyle({ strokeColor: 'url(https://example.com/x)' });
    expect(only().strokeColor).toBe('#1e1e1e');
    expect(editor.styles.rectangle.strokeColor).toBe('#1e1e1e');
  });
});

describe('snapping', () => {
  it('snaps a move to a nearby edge and shows a guide, unless turned off', () => {
    const { editor, engine, draw, pointer } = setup();
    draw('r', [100, 100], [200, 160]);
    draw('r', [400, 300], [460, 340]);
    editor.pointerDown(pointer(400, 320));
    editor.pointerMove(pointer(104, 320));
    expect(engine.elements()[1]!.x).toBe(100);
    expect(editor.guides.length).toBeGreaterThan(0);
    editor.pointerUp(pointer(104, 320));
    expect(editor.guides).toEqual([]);
    editor.undo();

    // Option+S types a letter of its own on a Mac, so the key's position is what counts.
    editor.keyDown({ key: 'ß', code: 'KeyS', shift: false, alt: true, mod: false });
    editor.pointerDown(pointer(400, 320));
    editor.pointerMove(pointer(104, 320));
    editor.pointerUp(pointer(104, 320));
    expect(engine.elements()[1]!.x).toBe(104);
  });

  it('snaps to the grid when the grid is on', () => {
    const { editor, only, press, drag } = setup();
    press('Quote', { mod: true });
    press('r');
    drag([13, 27], [118, 92]);
    expect(box(only())).toEqual([20, 20, 100, 80]);
    press('r');
    drag([20, 60], [47, 71]);
    expect(box(editor.engine.elements().at(-1)!)).toEqual([20, 60, 20, 20]);
    expect(editor.grid).toBe(true);
  });
});

describe('the viewport', () => {
  it('pans with the wheel, the hand tool, Space and the middle button', () => {
    const { editor, drag, press } = setup();
    editor.wheel({ x: 0, y: 0, dx: 10, dy: 20, shift: false, mod: false });
    expect([editor.viewport.scrollX, editor.viewport.scrollY]).toEqual([-10, -20]);
    editor.wheel({ x: 0, y: 0, dx: 0, dy: 15, shift: true, mod: false });
    expect(editor.viewport.scrollX).toBe(-25);
    drag([0, 0], [100, 50], { button: 1 });
    expect([editor.viewport.scrollX, editor.viewport.scrollY]).toEqual([75, 30]);
    press(' ', { code: 'Space' });
    drag([0, 0], [-75, -30]);
    editor.keyUp({ code: 'Space' });
    expect([editor.viewport.scrollX, editor.viewport.scrollY]).toEqual([0, 0]);
    expect(editor.engine.elements()).toHaveLength(0);
  });

  it('zooms about the cursor and stays between 10% and 3000%', () => {
    const { editor } = setup();
    editor.wheel({ x: 200, y: 100, dx: 0, dy: -25, shift: false, mod: true });
    const { zoom, scrollX, scrollY } = editor.viewport;
    expect(zoom).toBeGreaterThan(1.2);
    expect(200 / zoom - scrollX).toBeCloseTo(200);
    expect(100 / zoom - scrollY).toBeCloseTo(100);
    for (let i = 0; i < 100; i++) editor.zoomBy(2);
    expect(editor.viewport.zoom).toBe(30);
    for (let i = 0; i < 100; i++) editor.zoomBy(0.5);
    expect(editor.viewport.zoom).toBe(0.1);
  });

  it('eases a zoom over 120 ms, or jumps when motion is reduced', () => {
    const { editor } = setup();
    editor.zoomBy(2, undefined, true);
    expect(editor.viewport.zoom).toBe(1);
    expect(editor.tick(0)).toBe(true);
    expect(editor.tick(60)).toBe(true);
    expect(editor.viewport.zoom).toBeGreaterThan(1);
    expect(editor.tick(120)).toBe(false);
    expect(editor.viewport.zoom).toBe(2);
    editor.setReducedMotion(true);
    editor.resetZoom();
    expect(editor.viewport.zoom).toBe(1);
  });

  it('says when everything is off screen and can bring it back', () => {
    const { editor, draw } = setup();
    editor.setReducedMotion(true);
    draw('r', [0, 0], [100, 100]);
    editor.pan(5000, 0);
    expect(editor.ui().offscreen).toBe(true);
    editor.zoomToFit();
    expect(editor.ui().offscreen).toBe(false);
  });
});

/** The M1 acceptance line: 100 operations undo and redo deterministically. */
describe('a hundred operations', () => {
  const run = () => {
    const { editor, drag, press, draw } = setup();
    const snapshots = [picture(editor)];
    const step = (work: () => void) => {
      work();
      snapshots.push(picture(editor));
    };
    for (let i = 0; i < 20; i++) {
      const x = 40 + (i % 5) * 180;
      const y = 60 + Math.floor(i / 5) * 140;
      step(() => draw(['r', 'd', 'o', 'l', 'p'][i % 5]!, [x, y], [x + 90, y + 60]));
      step(() => press('ArrowRight', { shift: true }));
      step(() => drag(handle(editor, 'se'), [x + 130, y + 90]));
      step(() => drag(handle(editor, 'rotate'), [x + 200, y]));
      // A tool remembers its last style, so alternate to make every step a change.
      const colour = Math.floor(i / 5) % 2 ? '#b2f2bb' : '#ffc9c9';
      step(() => editor.setStyle({ backgroundColor: colour }));
    }
    return { editor, snapshots };
  };

  it('undo and redo through every state exactly, the same on every run', () => {
    const { editor, snapshots } = run();
    expect(snapshots).toHaveLength(101);
    for (let i = 99; i >= 0; i--) {
      editor.undo();
      expect(picture(editor)).toEqual(snapshots[i]);
    }
    expect(editor.engine.canUndo).toBe(false);
    for (let i = 1; i <= 100; i++) {
      editor.redo();
      expect(picture(editor)).toEqual(snapshots[i]);
    }
    expect(run().snapshots.at(-1)).toEqual(snapshots.at(-1));
  });
});
