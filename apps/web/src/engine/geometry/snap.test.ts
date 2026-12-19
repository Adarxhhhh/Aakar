import { describe, expect, it } from 'vitest';
import { snapBox, snapToGrid } from './snap.ts';

const box = (x: number, y: number, width = 100, height = 50) => ({ x, y, width, height });

describe('snapping', () => {
  it('rounds to 20 px grid cells', () => {
    expect([9, 11, -31].map(snapToGrid)).toEqual([0, 20, -40]);
  });

  it('aligns edges and centres within reach, on each axis alone', () => {
    const other = box(0, 0);
    expect(snapBox(box(5, 200), [other], 8)).toMatchObject({ dx: -5, dy: 0 });
    expect(snapBox(box(103, 200), [other], 8)).toMatchObject({ dx: -3, dy: 0 });
    expect(snapBox(box(30, 200, 40), [other], 8)).toMatchObject({ dx: 0, dy: 0 });
    expect(snapBox(box(27, 200, 40), [other], 8)).toMatchObject({ dx: 3 });
    expect(snapBox(box(20, 200), [other], 8)).toEqual({ dx: 0, dy: 0, guides: [] });
  });

  it('draws the shared line across both boxes', () => {
    expect(snapBox(box(2, 200), [box(0, 0)], 8).guides).toContainEqual({
      kind: 'align',
      from: [0, 0],
      to: [0, 250],
    });
  });

  it('matches the gap between two others, after them, before them and between them', () => {
    const row = [box(0, 0), box(140, 0)];
    expect(snapBox(box(283, 0), row, 8).dx).toBe(-3);
    expect(snapBox(box(-143, 0), row, 8).dx).toBe(3);
    const wide = [box(0, 0), box(300, 0)];
    expect(snapBox(box(153, 0), wide, 8).dx).toBe(-3);
    const gaps = snapBox(box(283, 0), row, 8).guides.filter((guide) => guide.kind === 'gap');
    expect(gaps).toEqual([
      { kind: 'gap', from: [100, 25], to: [140, 25] },
      { kind: 'gap', from: [240, 25], to: [280, 25] },
    ]);
  });

  it('ignores boxes in other rows when spacing', () => {
    expect(snapBox(box(283, 500), [box(0, 0), box(140, 0)], 1).dx).toBe(0);
  });
});
