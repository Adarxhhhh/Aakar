/** Elbow routes, frames, groups and the clipboard (sections 4.4 to 4.7). */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { copyOf, readClipboard } from './elements/clipboard.ts';
import type { ElementOf, Point } from './elements/types.ts';
import { worldPoints } from './elements/settle.ts';
import { crossesShapes, elbowRoute } from './geometry/elbow.ts';
import { setup } from './testing.ts';

type Arrow = ElementOf<'arrow'>;
type Base = ReturnType<typeof setup>;

const rightAngled = (points: readonly Point[]) =>
  points
    .slice(1)
    .every((to, i) => Math.abs(to[0] - points[i]![0]) < 0.02 || Math.abs(to[1] - points[i]![1]) < 0.02);

function joined(base: Base, from: string, to: string) {
  return base.add({
    type: 'arrow',
    x: 0,
    y: 0,
    width: 10,
    height: 0,
    points: [
      [0, 0],
      [10, 0],
    ],
    elbowed: true,
    startBinding: { elementId: from, focus: 0, gap: 6 },
    endBinding: { elementId: to, focus: 0, gap: 6 },
  });
}

const path = (base: Base, id: string) => worldPoints(base.engine.get(id) as Arrow);

describe('elbow arrows', () => {
  it('runs straight between shapes that face each other', () => {
    const base = setup();
    const a = base.rect(0, 0);
    const b = base.rect(300, 0);
    const arrow = joined(base, a.id, b.id);
    expect(path(base, arrow.id)).toEqual([
      [106, 30],
      [294, 30],
    ]);
  });

  it('turns at right angles, halfway, and routes again when a shape moves', () => {
    const base = setup();
    const a = base.rect(0, 0);
    const b = base.rect(300, 0);
    const arrow = joined(base, a.id, b.id);
    base.engine.dispatch({ type: 'moveElements', ids: [b.id], dx: 0, dy: 200 });
    const points = path(base, arrow.id);
    expect(rightAngled(points)).toBe(true);
    expect(points.length).toBeGreaterThan(2);
    expect(crossesShapes(points, [base.engine.get(a.id)!, base.engine.get(b.id)!])).toBe(false);
    base.engine.undo();
    expect(path(base, arrow.id)).toHaveLength(2);
  });

  it('never crosses the shapes it joins, wherever they are', () => {
    const at = fc.integer({ min: -400, max: 400 });
    const side = fc.integer({ min: 20, max: 160 });
    fc.assert(
      fc.property(at, at, side, side, side, side, (x, y, w1, h1, w2, h2) => {
        // Far enough apart for there to be a way between them.
        fc.pre(x > w1 + 40 || x + w2 < -40 || y > h1 + 40 || y + h2 < -40);
        const base = setup();
        const a = base.rect(0, 0, w1, h1);
        const b = base.rect(x, y, w2, h2);
        const points = elbowRoute({ shape: a, gap: 6 }, { shape: b, gap: 6 });
        expect(rightAngled(points)).toBe(true);
        expect(crossesShapes(points, [a, b])).toBe(false);
      }),
      { numRuns: 300 },
    );
  });

  it('keeps a segment placed by hand, and gives it up when it would cross a shape', () => {
    const base = setup();
    const a = base.rect(0, 0);
    const b = base.rect(300, 200);
    const arrow = joined(base, a.id, b.id);
    const before = path(base, arrow.id);
    const start = before[0]!;
    const end = before.at(-1)!;
    const placed: Point[] = [start, [250, start[1]], [250, end[1]], end];
    base.engine.dispatch({ type: 'editPath', id: arrow.id, points: placed, adjusted: true });
    base.engine.dispatch({ type: 'moveElements', ids: [b.id], dx: 0, dy: 40 });
    const after = path(base, arrow.id);
    expect(after.map(([x]) => x)).toEqual(placed.map(([x]) => x));
    expect(after.at(-1)).toEqual([end[0], end[1] + 40]);
    expect(rightAngled(after)).toBe(true);

    // The target now lies across the placed segment.
    base.engine.dispatch({ type: 'moveElements', ids: [b.id], dx: -100, dy: 0 });
    expect((base.engine.get(arrow.id) as Arrow).adjusted).toBe(false);
    expect(crossesShapes(path(base, arrow.id), [base.engine.get(a.id)!, base.engine.get(b.id)!])).toBe(false);
  });

  it('sends a request and its response a little apart, and loops on one shape', () => {
    const base = setup();
    const a = base.rect(0, 0);
    const b = base.rect(300, 0);
    const one = joined(base, a.id, b.id);
    const two = joined(base, b.id, a.id);
    expect(Math.abs(path(base, one.id)[0]![1] - path(base, two.id)[0]![1])).toBe(14);

    const self = joined(base, a.id, a.id);
    const points = path(base, self.id);
    expect(points).toHaveLength(5);
    expect(rightAngled(points)).toBe(true);
  });

  it('straightens when it stops being an elbow arrow', () => {
    const base = setup();
    const a = base.rect(0, 0);
    const b = base.rect(300, 200);
    const arrow = joined(base, a.id, b.id);
    base.engine.dispatch({ type: 'setArrowKind', ids: [arrow.id], kind: 'sharp' });
    expect(path(base, arrow.id)).toHaveLength(2);
    base.engine.dispatch({ type: 'setArrowKind', ids: [arrow.id], kind: 'elbow' });
    expect(rightAngled(path(base, arrow.id))).toBe(true);
  });
});

describe('frames', () => {
  const frame = (base: Base, x: number, y: number, width = 400, height = 300) =>
    base.add({ type: 'frame', x, y, width, height, name: 'Region' });
  const home = (base: Base, id: string) => base.engine.get(id)!.frameId;

  it('takes in what it is drawn around and what is dropped inside it', () => {
    const base = setup();
    const inside = base.rect(50, 50);
    const across = base.rect(350, 50);
    const f = frame(base, 0, 0);
    expect(home(base, inside.id)).toBe(f.id);
    expect(home(base, across.id)).toBeNull();
    base.engine.dispatch({ type: 'moveElements', ids: [across.id], dx: -100, dy: 0 });
    expect(home(base, across.id)).toBe(f.id);
    base.engine.dispatch({ type: 'moveElements', ids: [across.id], dx: 500, dy: 0 });
    expect(home(base, across.id)).toBeNull();
  });

  it('carries its children and their labels when moved, as one step', () => {
    const base = setup();
    const f = frame(base, 0, 0);
    const child = base.rect(50, 50);
    const label = base.add({
      type: 'text',
      x: 0,
      y: 0,
      originalText: 'db',
      text: 'db',
      containerId: child.id,
    });
    expect(home(base, label.id)).toBe(f.id);
    const before = base.engine.elements();
    base.engine.dispatch({ type: 'moveElements', ids: [f.id], dx: 1000, dy: 20 });
    expect(base.engine.get(child.id)).toMatchObject({ x: 1050, y: 70, frameId: f.id });
    expect(base.engine.get(label.id)!.x).toBeGreaterThan(1000);
    base.engine.undo();
    expect(base.engine.elements().map(({ x, y }) => [x, y])).toEqual(before.map(({ x, y }) => [x, y]));
  });

  it('hides what sticks out of it from clicks, and lets go of what a resize leaves wholly outside', () => {
    const base = setup();
    const f = frame(base, 0, 0);
    const child = base.rect(250, 50);
    const box = { id: f.id, x: 0, y: 0, width: 300, height: 300 };
    base.engine.dispatch({ type: 'resizeElements', boxes: [box] });
    expect(home(base, child.id)).toBe(f.id);
    expect(base.engine.hitTest([350, 80])).toBeUndefined();
    expect(base.engine.hitTest([250, 80])?.id).toBe(child.id);
    base.engine.dispatch({ type: 'resizeElements', boxes: [{ ...box, width: 100 }] });
    expect(home(base, child.id)).toBeNull();
  });

  it('is taken hold of by its name or border, and leaves its contents when deleted', () => {
    const base = setup();
    const f = frame(base, 0, 0);
    const child = base.rect(50, 50);
    expect(base.engine.hitTest([10, -10])?.id).toBe(f.id);
    expect(base.engine.hitTest([0, 150])?.id).toBe(f.id);
    base.engine.dispatch({ type: 'deleteElements', ids: [f.id] });
    expect(base.engine.get(child.id)).toMatchObject({ isDeleted: false, frameId: null });
  });

  it('is not rotated, and is copied with what it holds', () => {
    const base = setup();
    const f = frame(base, 0, 0);
    base.rect(50, 50);
    base.engine.dispatch({ type: 'rotateElements', ids: [f.id], angle: 1 });
    expect(base.engine.get(f.id)!.angle).toBe(0);
    base.engine.dispatch({ type: 'duplicateElements', ids: [f.id], offset: [500, 0] });
    const copies = base.engine.selection.map((id) => base.engine.get(id)!);
    const copy = copies.find((element) => element.type === 'frame')!;
    expect(copies.find((element) => element.type === 'rectangle')!.frameId).toBe(copy.id);
  });
});

describe('clipboard', () => {
  it('brings elements back with new ids, still linked to one another', () => {
    const base = setup();
    const a = base.rect(0, 0);
    const b = base.rect(300, 0);
    const arrow = joined(base, a.id, b.id);
    base.add({ type: 'text', x: 0, y: 0, originalText: 'api', text: 'api', containerId: a.id });
    const copied = copyOf(base.engine, [a.id, b.id, arrow.id])!;
    expect(copied.words).toBe('api');
    const read = readClipboard(copied.json)!;
    base.engine.dispatch({ type: 'pasteElements', elements: read.elements, offset: [0, 400] });
    const pasted = base.engine.selection.map((id) => base.engine.get(id)!);
    const line = pasted.find((element) => element.type === 'arrow') as Arrow;
    expect(line.id).not.toBe(arrow.id);
    expect(pasted.map((element) => element.id)).toContain(line.startBinding!.elementId);
    expect(base.engine.elements()).toHaveLength(8);
    base.engine.undo();
    expect(base.engine.elements()).toHaveLength(4);
  });

  it('does not leave a pasted copy inside a frame that did not come with it', () => {
    const base = setup();
    base.add({ type: 'frame', x: 0, y: 0, width: 400, height: 300, name: 'Zone' });
    const child = base.rect(50, 50);
    const read = readClipboard(copyOf(base.engine, [child.id])!.json)!;
    base.engine.dispatch({ type: 'pasteElements', elements: read.elements, offset: [900, 0] });
    expect(base.engine.get(base.engine.selection[0]!)!.frameId).toBeNull();
  });

  it('refuses anything that is not wholly its own', () => {
    const base = setup();
    const a = base.rect(0, 0);
    const good = JSON.parse(copyOf(base.engine, [a.id])!.json);
    const variants = [
      'not json',
      JSON.stringify([good.elements]),
      JSON.stringify({ ...good, type: 'other' }),
      JSON.stringify({ ...good, extra: 1 }),
      JSON.stringify({ ...good, elements: [] }),
      JSON.stringify({ ...good, elements: [good.elements[0], good.elements[0]] }),
      JSON.stringify({ ...good, elements: [{ ...good.elements[0], link: 'javascript:alert(1)' }] }),
      JSON.stringify({ ...good, elements: [{ ...good.elements[0], strokeColor: 'url(x)' }] }),
      JSON.stringify({ ...good, elements: [{ ...good.elements[0], onclick: 'x' }] }),
    ];
    expect(readClipboard(JSON.stringify(good))).not.toBeNull();
    for (const bad of variants) expect(readClipboard(bad)).toBeNull();
  });

  it('takes only web and mail links', () => {
    const base = setup();
    const a = base.rect(0, 0);
    expect(() =>
      base.engine.dispatch({ type: 'setLink', ids: [a.id], link: 'javascript:alert(1)' }),
    ).toThrow();
    base.engine.dispatch({ type: 'setLink', ids: [a.id], link: 'https://example.com/' });
    expect(base.engine.get(a.id)!.link).toBe('https://example.com/');
  });
});

describe('pictures', () => {
  const file = { id: 'a'.repeat(40), mimeType: 'image/png', data: new Uint8Array([1]), width: 2, height: 2 };

  it('stores only pictures within the limits', () => {
    const { engine } = setup();
    engine.addFile(file);
    expect(engine.file(file.id)).toBeDefined();
    for (const bad of [
      { ...file, mimeType: 'image/svg+xml' },
      { ...file, width: 4000 },
      { ...file, data: new Uint8Array(4 * 1024 * 1024 + 1) },
      { ...file, id: '../x' },
    ]) {
      expect(() => engine.addFile(bad)).toThrow();
    }
  });

  it('mirrors a picture when it is flipped', () => {
    const base = setup();
    const image = base.add({ type: 'image', x: 0, y: 0, width: 10, height: 10, fileId: file.id });
    base.engine.dispatch({ type: 'flipElements', ids: [image.id], axis: 'horizontal' });
    expect(base.engine.get(image.id)).toMatchObject({ scale: [-1, 1] });
  });
});
