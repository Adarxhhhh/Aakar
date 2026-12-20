/** What the Outline view asks of the editor, and the tree it shows. */
import { describe, expect, it } from 'vitest';
import { componentMeta, edgeMeta } from '../engine/index.ts';
import { frameworkOf } from '../interview/frameworks.ts';
import { buildSceneGraph } from '../serialize/graph.ts';
import { outlineOf, visibleRows } from '../serialize/outline.ts';
import { setup } from './testing.ts';

const graphOf = (editor: ReturnType<typeof setup>['editor']) =>
  buildSceneGraph({ elements: editor.engine.elements(), notes: {}, framework: frameworkOf('standard-v1') });

function two() {
  const all = setup();
  const { editor, engine } = all;
  editor.placeComponent('service', { at: [100, 100] });
  const a = engine.selection[0]!;
  editor.placeComponent('cache', { at: [600, 100] });
  const b = engine.selection[0]!;
  return { ...all, a, b };
}

describe('connecting without a pointer', () => {
  it('draws a bound arrow with its words, undone in one step', () => {
    const { editor, engine, a, b } = two();
    const before = engine.elements().length;
    const id = editor.connect(a, b, { label: 'look up', mode: 'async' })!;
    const arrow = engine.get(id)!;
    expect(arrow).toMatchObject({
      type: 'arrow',
      strokeStyle: 'dashed',
      startBinding: { elementId: a },
      endBinding: { elementId: b },
    });
    expect(edgeMeta(arrow)).toEqual({ mode: 'async' });
    expect(engine.selection).toEqual([id]);
    expect(graphOf(editor).graph.edges).toMatchObject([
      { from: 'n1', to: 'n2', label: 'look up', mode: 'async', bindingSource: 'bound' },
    ]);
    editor.undo();
    expect(engine.elements()).toHaveLength(before);
  });

  it('joins nothing to itself, to what is gone, or on a board only being looked at', () => {
    const { editor, a, b } = two();
    expect(editor.connect(a, a)).toBeNull();
    expect(editor.connect(a, 'gone')).toBeNull();
    editor.setReadOnly(true);
    expect(editor.connect(a, b)).toBeNull();
  });
});

describe('renaming without a pointer', () => {
  it('changes a component, an arrow and a frame, and keeps what they are', () => {
    const { editor, engine, a, b } = two();
    editor.rename(a, 'Link service');
    expect(engine.labelOf(a)!.originalText).toBe('Link service');
    expect(componentMeta(engine.get(a)!)!.kind).toBe('service');

    const arrow = editor.connect(a, b)!;
    editor.rename(arrow, 'get');
    expect(engine.labelOf(arrow)!.originalText).toBe('get');
    editor.rename(arrow, '  ');
    expect(engine.labelOf(arrow)).toBeUndefined();

    const frame = editor.newDeepDive('Ids', 'deep_dives')!;
    editor.rename(frame, 'Short codes');
    editor.rename(frame, '');
    expect(engine.get(frame)).toMatchObject({ name: 'Short codes' });
  });

  it('shows what is chosen, scrolling it into view', () => {
    const { editor, engine, a } = two();
    editor.pan(5000, 5000);
    editor.show(a);
    expect(engine.selection).toEqual([a]);
    expect(editor.ui().offscreen).toBe(false);
  });
});

describe('the outline', () => {
  it('lists zones with what they hold, then connections and remarks', () => {
    const { editor, a, b } = two();
    editor.connect(a, b, { label: 'get' });
    editor.placeComponent('sticky_note', { at: [900, 500] });
    const items = outlineOf(graphOf(editor));
    expect(items.map((item) => [item.type, item.ref ?? item.key])).toEqual([
      ['node', 'n1'],
      ['node', 'n2'],
      ['group', 'connections'],
      ['group', 'annotations'],
    ]);
    expect(items[2]!.children).toMatchObject([{ ref: 'e1', from: 'Service', to: 'Cache', name: 'get' }]);

    const open = visibleRows(items, new Set());
    expect(open.map((row) => row.level)).toEqual([1, 1, 1, 2, 1, 2]);
    expect(visibleRows(items, new Set(['connections', 'annotations']))).toHaveLength(4);
  });
});
