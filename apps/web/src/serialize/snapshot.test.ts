import { describe, expect, it } from 'vitest';
import { frameworkOf } from '../interview/frameworks.ts';
import { buildSceneGraph } from './graph.ts';
import { MAX_EDGE, planImages } from './snapshot.ts';
import { sketch } from './testing.ts';

const framework = frameworkOf('standard-v1');
const plan = (s: ReturnType<typeof sketch>, maxEdge?: number) => {
  const elements = s.engine.elements();
  return planImages(elements, buildSceneGraph({ elements, notes: {}, framework }), framework, maxEdge);
};

describe('planning the pictures', () => {
  it('has none for an empty board', () => {
    expect(plan(sketch())).toEqual([]);
  });

  it('shows the whole drawing with room round it, no longer than the limit', () => {
    const s = sketch();
    s.arrow(s.box(0, 0, 'a'), s.box(2000, 600, 'b'));
    const [image, more] = plan(s);
    expect(more).toBeUndefined();
    expect(image).toMatchObject({
      id: 'img1',
      label: 'Whole board',
      box: { x: -48, y: -48, width: 2256, height: 776 },
    });
    expect(image!.width).toBe(MAX_EDGE);
    expect(image!.height).toBe(Math.floor(776 * (MAX_EDGE / 2256)));
    expect(plan(s, 400)[0]!.width).toBe(400);
  });

  it('enlarges a small drawing no more than twice', () => {
    const s = sketch();
    s.box(0, 0, 'a');
    expect(plan(s)[0]).toMatchObject({ scale: 2, width: 512, height: 352 });
  });

  it('cuts a very long drawing in two halves that overlap by a tenth', () => {
    for (const tall of [false, true]) {
      const s = sketch();
      s.box(0, 0, 'a');
      s.box(tall ? 0 : 3000, tall ? 3000 : 0, 'b');
      const [first, second] = plan(s);
      const [at, size] = tall ? (['y', 'height'] as const) : (['x', 'width'] as const);
      expect([first!.label, second!.label]).toEqual(
        tall
          ? ['Whole board, top half', 'Whole board, bottom half']
          : ['Whole board, left half', 'Whole board, right half'],
      );
      const whole = 3000 + (tall ? 80 : 160) + 96;
      expect(second!.box[at] + second!.box[size] - first!.box[at]).toBeCloseTo(whole);
      expect(first!.box[at] + first!.box[size] - second!.box[at]).toBeCloseTo(first!.box[size] * 0.1);
    }
  });

  it('adds one for each deep dive, and writes each id where it belongs', () => {
    const s = sketch();
    const a = s.box(0, 0, 'API');
    const b = s.box(400, 0, 'Cache');
    s.arrow(a, b, { said: 'get' });
    s.frame(0, 300, 500, 300, 'Deep dive: ids', { step: 'deep_dives' });
    s.box(100, 400, 'Counter');
    const [whole, dive] = plan(s);
    expect(dive).toMatchObject({ id: 'img2', label: 'Deep dive: ids', stepIds: ['deep_dives'] });
    expect(whole!.stepIds).toEqual(['high_level_design', 'deep_dives']);
    expect(whole!.badges.map((badge) => badge.text)).toEqual(['n1', 'n2', 'n3', 'e1']);
    expect(dive!.badges.map((badge) => badge.text)).toEqual(['n3']);

    const [first, , , edge] = whole!.badges;
    const { box, scale } = whole!;
    expect(first).toEqual({ text: 'n1', at: 'corner', x: (160 - box.x) * scale, y: (0 - box.y) * scale });
    // Above the arrow's label, so that both can be read.
    const label = s.engine
      .elements()
      .find((element) => element.type === 'text' && element.originalText === 'get')!;
    expect(edge!.y).toBeLessThan((label.y - box.y) * scale);
  });
});
