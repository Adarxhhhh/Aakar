import { describe, expect, it, vi } from 'vitest';
import { boundsOf, commonBounds, componentMeta, edgeMeta, GRID, type ElementOf } from '../engine/index.ts';
import { TEMPLATES } from '../palette/templates.ts';
import { picture, setup } from './testing.ts';

const boxes = (kit: ReturnType<typeof setup>) =>
  kit.engine.elements().filter((element) => componentMeta(element));

describe('placing components', () => {
  it('puts the first in the middle, selected and named, and the next in free space beside it', () => {
    const kit = setup();
    kit.editor.toggleSnap();
    kit.editor.placeComponent('service');
    kit.editor.placeComponent('db_sql');
    const [service, database] = boxes(kit);
    expect(service).toMatchObject({ x: 420, y: 310, width: 160, height: 80, type: 'rectangle' });
    // Below, clear of the first.
    expect(database).toMatchObject({ x: 440, y: 440, width: 120, height: 100 });
    expect(kit.engine.labelOf(service!.id)!.originalText).toBe('Service');
    expect(kit.editor.ui().selected).toBe(1);
  });

  it('never stacks one on another, and brings the view along when there is no room left', () => {
    const kit = setup();
    for (let i = 0; i < 30; i++) kit.editor.placeComponent('service');
    const placed = boxes(kit);
    for (const [i, a] of placed.entries()) {
      for (const b of placed.slice(i + 1)) {
        const apart = Math.abs(a.x - b.x) >= a.width || Math.abs(a.y - b.y) >= a.height;
        expect(apart).toBe(true);
      }
    }
    const last = placed.at(-1)!;
    const { scrollX, scrollY, zoom } = kit.editor.viewport;
    expect((last.x + scrollX) * zoom).toBeGreaterThanOrEqual(0);
    expect((last.x + last.width + scrollX) * zoom).toBeLessThanOrEqual(1000);
    expect((last.y + scrollY) * zoom).toBeGreaterThanOrEqual(0);
    expect((last.y + last.height + scrollY) * zoom).toBeLessThanOrEqual(700);
  });

  it('keeps templates and clusters off what is there, and lets a component sit inside a zone', () => {
    const kit = setup();
    kit.editor.placeComponent('region');
    kit.editor.placeComponent('service');
    const [region, service] = boxes(kit);
    expect(service!.frameId).toBe(region!.id);

    const before = kit.engine.elements().length;
    kit.editor.insertTemplate(TEMPLATES[0]!);
    const added = commonBounds(kit.engine.elements().slice(before));
    const zone = boundsOf(kit.engine.get(region!.id)!);
    const clear =
      added.x >= zone.x + zone.width ||
      added.x + added.width <= zone.x ||
      added.y >= zone.y + zone.height ||
      added.y + added.height <= zone.y;
    expect(clear).toBe(true);
  });

  it('honours the grid, and a place it is dropped on', () => {
    const kit = setup();
    kit.editor.toggleGrid();
    kit.editor.placeComponent('cache', { at: [333, 222], tech: 'Redis' });
    const [cache] = boxes(kit);
    expect([cache!.x % GRID, cache!.y % GRID]).toEqual([0, 0]);
    expect(componentMeta(cache!)).toEqual({ kind: 'cache', tech: 'Redis' });
    expect(kit.engine.labelOf(cache!.id)!.originalText).toBe('Redis');
  });

  it('is one step to undo, and does nothing for a kind there is not', () => {
    const kit = setup();
    kit.editor.placeComponent('teleporter');
    expect(kit.engine.elements()).toEqual([]);
    kit.editor.placeComponent('queue');
    kit.editor.undo();
    expect(kit.engine.elements()).toEqual([]);
  });

  it('numbers step badges as they come, and takes in what a zone surrounds', () => {
    const kit = setup();
    kit.editor.placeComponent('step_badge', { at: [100, 100] });
    kit.editor.placeComponent('step_badge', { at: [200, 100] });
    expect(boxes(kit).map((b) => kit.engine.labelOf(b.id)!.originalText)).toEqual(['1', '2']);
    kit.editor.placeComponent('service', { at: [600, 400] });
    kit.editor.placeComponent('region', { at: [600, 400] });
    const [service, region] = boxes(kit).slice(-2);
    expect(region!.type).toBe('frame');
    expect(kit.engine.get(service!.id)!.frameId).toBe(region!.id);
  });

  it('changes nothing on a board that is only being read', () => {
    const kit = setup();
    kit.editor.setReadOnly(true);
    kit.editor.placeComponent('service');
    kit.editor.insertCapacityBox('Capacity');
    expect(kit.engine.elements()).toEqual([]);
  });

  it('keeps a saved cluster as one group and one step', () => {
    const kit = setup();
    kit.editor.placeComponent('service', { at: [100, 100] });
    kit.editor.placeComponent('cache', { at: [400, 100] });
    kit.editor.selectAll();
    const copied = kit.editor.copy()!;
    const before = picture(kit.editor);
    kit.editor.insertCluster(copied.elements);
    const added = boxes(kit).slice(2);
    expect(added).toHaveLength(2);
    expect(added[0]!.groupIds).toEqual(added[1]!.groupIds);
    expect(added[0]!.groupIds).toHaveLength(1);
    kit.editor.undo();
    expect(picture(kit.editor)).toEqual(before);
  });
});

describe('the inspector', () => {
  const joined = () => {
    const kit = setup();
    kit.draw('r', [100, 100], [200, 180]);
    kit.draw('r', [400, 100], [500, 180]);
    const arrow = kit.draw('a', [200, 140], [400, 140]);
    kit.editor.setTool('select');
    kit.engine.select([arrow.id]);
    return { ...kit, arrow: arrow.id };
  };

  it('describes one selected component or arrow, and nothing else', () => {
    const kit = setup();
    kit.draw('r', [100, 100], [200, 180]);
    expect(kit.editor.ui().inspect).toBeNull();
    kit.editor.placeComponent('service');
    expect(kit.editor.ui().inspect).toMatchObject({ kind: 'component', meta: { kind: 'service' } });
    kit.editor.selectAll();
    expect(kit.editor.ui().inspect).toBeNull();
  });

  it('writes, changes and removes an arrow label', () => {
    const kit = joined();
    kit.editor.setArrowLabel(kit.arrow, ' POST /tweets ');
    expect(kit.engine.labelOf(kit.arrow)!.originalText).toBe('POST /tweets');
    expect(kit.editor.ui().inspect).toMatchObject({ kind: 'arrow', label: 'POST /tweets' });
    kit.editor.setArrowLabel(kit.arrow, 'GET /tweets');
    expect(kit.engine.labelOf(kit.arrow)!.originalText).toBe('GET /tweets');
    kit.editor.setArrowLabel(kit.arrow, '');
    expect(kit.engine.labelOf(kit.arrow)).toBeUndefined();
    expect(kit.engine.selection).toEqual([kit.arrow]);
  });

  it('gives an arrow the next flow number and takes it away', () => {
    const kit = joined();
    const other = kit.draw('a', [200, 400], [400, 400]).id;
    kit.editor.numberFlow(kit.arrow, true);
    kit.editor.numberFlow(other, true);
    expect(edgeMeta(kit.engine.get(other)!)?.seq).toBe(2);
    kit.editor.numberFlow(kit.arrow, false);
    expect(edgeMeta(kit.engine.get(kit.arrow)!)).toEqual({ mode: 'sync' });
  });
});

describe('finding a component by key', () => {
  it('goes to the search on "/", even with a shape selected', () => {
    const kit = setup();
    const find = vi.fn();
    kit.editor.onFindComponent(find);
    kit.editor.placeComponent('service');
    expect(kit.press('/', { code: 'Slash' })).toBe(true);
    expect(find).toHaveBeenCalledOnce();
    expect(kit.editor.editingId).toBeNull();
  });
});

describe('adding a joined component by key', () => {
  const arrows = (kit: ReturnType<typeof setup>) =>
    kit.engine.elements().filter((element) => element.type === 'arrow') as ElementOf<'arrow'>[];
  const extend = (kit: ReturnType<typeof setup>, key: string) => kit.press(key, { code: key, mod: true });
  const started = () => {
    const kit = setup();
    kit.editor.toggleSnap();
    kit.editor.placeComponent('service');
    return { ...kit, first: boxes(kit)[0]! };
  };

  it('asks what to add on that side, joins it on and selects it', () => {
    const kit = started();
    expect(extend(kit, 'ArrowRight')).toBe(true);
    expect(kit.editor.ui().connect).not.toBeNull();
    kit.editor.chooseComponent('cache');
    const added = boxes(kit)[1]!;
    expect(added.x).toBeGreaterThanOrEqual(kit.first.x + kit.first.width);
    expect(added.y + added.height / 2).toBe(kit.first.y + kit.first.height / 2);
    expect(arrows(kit)[0]).toMatchObject({
      startBinding: { elementId: kit.first.id },
      endBinding: { elementId: added.id },
    });
    expect(kit.engine.selection).toEqual([added.id]);
    // One step, arrow and all.
    kit.editor.undo();
    expect(kit.engine.elements()).toHaveLength(2);
  });

  it.each([
    ['ArrowLeft', -1, 0],
    ['ArrowUp', 0, -1],
    ['ArrowDown', 0, 1],
  ])('follows %s', (key, across, down) => {
    const kit = started();
    extend(kit, key);
    kit.editor.chooseComponent('queue');
    const added = boxes(kit)[1]!;
    expect(Math.sign(added.x - kit.first.x)).toBe(across);
    expect(Math.sign(added.y - kit.first.y)).toBe(down);
  });

  it('goes beside what is already on that side', () => {
    const kit = started();
    extend(kit, 'ArrowRight');
    kit.editor.chooseComponent('cache');
    kit.engine.select([kit.first.id]);
    extend(kit, 'ArrowRight');
    kit.editor.chooseComponent('queue');
    const [, cache, queue] = boxes(kit);
    expect(queue!.x + queue!.width / 2).toBe(cache!.x + cache!.width / 2);
    expect(queue!.y).toBeGreaterThanOrEqual(cache!.y + cache!.height);
  });

  it('takes the arrow back when nothing is chosen', () => {
    const kit = started();
    const before = picture(kit.editor);
    extend(kit, 'ArrowRight');
    kit.press('Escape');
    expect(picture(kit.editor)).toEqual(before);
    expect(kit.engine.selection).toEqual([kit.first.id]);
    expect(kit.editor.ui().connect).toBeNull();
    // The step before it is still the one that placed the component.
    kit.editor.undo();
    expect(kit.engine.elements()).toEqual([]);
  });

  it('leaves the key alone without one shape to start from', () => {
    const kit = setup();
    expect(extend(kit, 'ArrowLeft')).toBe(false);
    kit.editor.placeComponent('service');
    kit.editor.placeComponent('cache');
    kit.editor.selectAll();
    expect(extend(kit, 'ArrowLeft')).toBe(false);
    kit.editor.placeComponent('region');
    expect(extend(kit, 'ArrowLeft')).toBe(false);
    expect(arrows(kit)).toEqual([]);
  });
});
