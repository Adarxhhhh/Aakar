import { describe, expect, it, vi } from 'vitest';
import { componentMeta, edgeMeta, GRID } from '../engine/index.ts';
import { picture, setup } from './testing.ts';

const boxes = (kit: ReturnType<typeof setup>) =>
  kit.engine.elements().filter((element) => componentMeta(element));

describe('placing components', () => {
  it('puts them in the middle, each a little further on, selected and named', () => {
    const kit = setup();
    kit.editor.toggleSnap();
    kit.editor.placeComponent('service');
    kit.editor.placeComponent('db_sql');
    const [service, database] = boxes(kit);
    expect(service).toMatchObject({ x: 420, y: 310, width: 160, height: 80, type: 'rectangle' });
    expect(database).toMatchObject({ x: 464, y: 324, width: 120, height: 100 });
    expect(kit.engine.labelOf(service!.id)!.originalText).toBe('Service');
    expect(kit.editor.ui().selected).toBe(1);
    kit.editor.pan(-100, 0);
    kit.editor.placeComponent('service');
    expect(boxes(kit).at(-1)).toMatchObject({ x: 520, y: 310 });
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
