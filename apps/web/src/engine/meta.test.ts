import { describe, expect, it } from 'vitest';
import { componentMeta, edgeMeta } from './elements/meta.ts';
import { setup } from './testing.ts';

function diagram() {
  const kit = setup();
  const box = kit.add({
    type: 'rectangle',
    x: 0,
    y: 0,
    width: 160,
    height: 80,
    customData: { sd: { kind: 'cache', tech: 'Redis' }, stepId: 'api' },
  });
  const arrow = (y: number) =>
    kit.add({
      type: 'arrow',
      x: 300,
      y,
      width: 100,
      height: 0,
      points: [
        [0, 0],
        [100, 0],
      ],
    }).id;
  const get = (id: string) => kit.engine.get(id)!;
  return { ...kit, box: box.id, arrow, get };
}

describe('what a component means', () => {
  it('is changed field by field, emptied by null, and undone', () => {
    const { engine, box, get } = diagram();
    engine.dispatch({
      type: 'setComponentMeta',
      ids: [box],
      meta: { replicas: 3, ttl: '5m', tech: null },
    });
    expect(componentMeta(get(box))).toEqual({ kind: 'cache', replicas: 3, ttl: '5m' });
    expect(get(box).customData?.stepId).toBe('api');
    engine.dispatch({ type: 'setComponentMeta', ids: [box], meta: { ttl: '' } });
    expect(componentMeta(get(box))).toEqual({ kind: 'cache', replicas: 3 });
    engine.undo();
    engine.undo();
    expect(componentMeta(get(box))).toEqual({ kind: 'cache', tech: 'Redis' });
  });

  it('refuses what is out of range, and leaves the board as it was', () => {
    const { engine, box, get } = diagram();
    for (const meta of [{ replicas: 0 }, { notes: 'x'.repeat(501) }, { role: 'boss' as never }]) {
      expect(() => engine.dispatch({ type: 'setComponentMeta', ids: [box], meta })).toThrow();
    }
    expect(componentMeta(get(box))).toEqual({ kind: 'cache', tech: 'Redis' });
  });

  it('never turns a plain shape into a component, or changes a locked one', () => {
    const { engine, box, rect, get } = diagram();
    const plain = rect(500, 0).id;
    engine.dispatch({ type: 'setLocked', ids: [box], locked: true });
    expect(engine.dispatch({ type: 'setComponentMeta', ids: [plain, box], meta: { shards: 2 } })).toEqual([]);
    expect(get(plain).customData).toBeUndefined();
  });
});

describe('what an arrow carries', () => {
  it('is drawn dashed when the sender does not wait, whichever way that is said', () => {
    const { engine, arrow, get } = diagram();
    const id = arrow(0);
    engine.dispatch({ type: 'setEdgeMeta', ids: [id], meta: { mode: 'async', protocol: 'Kafka' } });
    expect(get(id)).toMatchObject({ strokeStyle: 'dashed' });
    engine.dispatch({ type: 'setStyle', ids: [id], style: { strokeStyle: 'solid' } });
    expect(edgeMeta(get(id))).toEqual({ mode: 'sync', protocol: 'Kafka' });
    engine.dispatch({ type: 'setStyle', ids: [id], style: { strokeStyle: 'dotted' } });
    expect(edgeMeta(get(id))?.mode).toBe('sync');
    engine.undo();
    engine.undo();
    expect(edgeMeta(get(id))?.mode).toBe('async');
  });

  it('takes its mode from a line already dashed', () => {
    const { engine, arrow, get } = diagram();
    const id = arrow(0);
    engine.dispatch({ type: 'setStyle', ids: [id], style: { strokeStyle: 'dashed' } });
    engine.dispatch({ type: 'setEdgeMeta', ids: [id], meta: { qps: '5k rps' } });
    expect(edgeMeta(get(id))).toEqual({ mode: 'async', qps: '5k rps' });
  });

  it('is numbered in the order drawn, in one step', () => {
    const { engine, arrow, get } = diagram();
    const ids = [arrow(100), arrow(0), arrow(200)];
    engine.dispatch({ type: 'numberFlows' });
    expect(ids.map((id) => edgeMeta(get(id))?.seq)).toEqual([1, 2, 3]);
    engine.undo();
    expect(ids.map((id) => edgeMeta(get(id))?.seq)).toEqual([undefined, undefined, undefined]);
  });
});
