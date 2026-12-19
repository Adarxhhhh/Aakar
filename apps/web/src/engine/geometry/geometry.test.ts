import { describe, expect, it } from 'vitest';
import { createElement } from '../elements/create.ts';
import { testEnvironment } from '../testing.ts';
import { boundsOf, scaleBoxes } from './bounds.ts';
import { SpatialGrid } from './grid.ts';
import { hitElement, hitTolerance, inSelectionBox } from './hit.ts';
import { distanceToEllipse, distanceToSegment } from './math.ts';

const env = testEnvironment();
const box = { x: 0, y: 0, width: 100, height: 100 };

describe('distances', () => {
  it('measures to a segment, including its ends and a single point', () => {
    expect(distanceToSegment([5, 3], [0, 0], [10, 0])).toBe(3);
    expect(distanceToSegment([13, 4], [0, 0], [10, 0])).toBe(5);
    expect(distanceToSegment([3, 4], [0, 0], [0, 0])).toBe(5);
  });

  it('matches a brute-force ellipse distance to within half a pixel', () => {
    for (const [a, b] of [
      [100, 100],
      [200, 20],
      [15, 90],
      [400, 5],
    ] as const) {
      const outline = Array.from({ length: 20_000 }, (_, i) => {
        const t = (i / 20_000) * Math.PI * 2;
        return [a * Math.cos(t), b * Math.sin(t)] as const;
      });
      for (const [x, y] of [
        [0, 0],
        [a, 0],
        [a * 1.3, b * 0.7],
        [-a / 2, b * 2],
        [7, -3],
      ] as const) {
        const exact = Math.min(...outline.map(([px, py]) => Math.hypot(px - x, py - y)));
        expect(Math.abs(distanceToEllipse(x, y, a, b) - exact)).toBeLessThan(0.5);
      }
    }
  });
});

describe('hit testing', () => {
  it('uses the section 4.10 tolerance', () => {
    expect(hitTolerance(1)).toBe(10);
    expect(hitTolerance(10)).toBe(8);
    expect(hitTolerance(0.1)).toBe(100);
  });

  it.each(['rectangle', 'diamond', 'ellipse'] as const)('%s: outline only until it is filled', (type) => {
    const shape = createElement({ type, ...box }, env);
    const filled = createElement({ type, ...box, backgroundColor: '#ffc9c9' }, env);
    expect(hitElement(shape, [50, 50], 8)).toBe(false);
    expect(hitElement(filled, [50, 50], 8)).toBe(true);
    expect(hitElement(shape, [50, 2], 8)).toBe(true);
    expect(hitElement(shape, [50, 130], 8)).toBe(false);
  });

  it('follows the shape, not its box', () => {
    const corner = [3, 3] as const;
    const fill = { ...box, backgroundColor: '#ffc9c9' };
    expect(hitElement(createElement({ type: 'rectangle', ...fill }, env), corner, 4)).toBe(true);
    expect(hitElement(createElement({ type: 'diamond', ...fill }, env), corner, 4)).toBe(false);
    expect(hitElement(createElement({ type: 'ellipse', ...fill }, env), corner, 4)).toBe(false);
  });

  it('respects rotation', () => {
    const bar = createElement({ type: 'rectangle', x: 0, y: 45, width: 100, height: 10 }, env);
    const turned = { ...bar, angle: Math.PI / 2 };
    expect(hitElement(bar, [5, 45], 2)).toBe(true);
    expect(hitElement(turned, [5, 45], 2)).toBe(false);
    expect(hitElement(turned, [45, 5], 2)).toBe(true);
    expect(boundsOf(turned).height).toBeCloseTo(100);
  });

  it('hits lines along their path, and a closed filled line inside', () => {
    const points: [number, number][] = [
      [0, 0],
      [100, 0],
      [100, 100],
    ];
    const line = createElement({ type: 'line', ...box, points }, env);
    expect(hitElement(line, [50, 1], 4)).toBe(true);
    expect(hitElement(line, [50, 50], 4)).toBe(false);
    const closed = { ...line, polygon: true, backgroundColor: '#ffc9c9' };
    expect(hitElement(closed, [70, 30], 4)).toBe(true);
    expect(hitElement(closed, [30, 70], 4)).toBe(false);
  });

  it('hits frames on the border only', () => {
    const frame = createElement({ type: 'frame', ...box }, env);
    expect(hitElement(frame, [50, 50], 8)).toBe(false);
    expect(hitElement(frame, [0, 50], 8)).toBe(true);
  });
});

describe('selection box', () => {
  const rect = createElement({ type: 'rectangle', ...box }, env);
  it('needs full containment unless touching is asked for', () => {
    const partial = { x: 50, y: 50, width: 100, height: 100 };
    expect(inSelectionBox(rect, partial, 'contain')).toBe(false);
    expect(inSelectionBox(rect, partial, 'touch')).toBe(true);
    expect(inSelectionBox(rect, { x: -1, y: -1, width: 102, height: 102 }, 'contain')).toBe(true);
  });

  it('does not count the empty corner of a diagonal line as touching', () => {
    const line = createElement(
      {
        type: 'line',
        ...box,
        points: [
          [0, 0],
          [100, 100],
        ],
      },
      env,
    );
    expect(inSelectionBox(line, { x: 70, y: 0, width: 30, height: 30 }, 'touch')).toBe(false);
    expect(inSelectionBox(line, { x: 40, y: 40, width: 20, height: 20 }, 'touch')).toBe(true);
  });
});

describe('grid and scaling', () => {
  it('finds, moves and removes entries, huge ones included', () => {
    const grid = new SpatialGrid();
    grid.set('small', { x: 10, y: 10, width: 5, height: 5 });
    grid.set('huge', { x: -1e7, y: -1e7, width: 2e7, height: 2e7 });
    const near = { x: 0, y: 0, width: 20, height: 20 };
    expect(grid.query(near)).toEqual(new Set(['small', 'huge']));
    grid.set('small', { x: 5000, y: 5000, width: 5, height: 5 });
    grid.remove('huge');
    expect(grid.query(near).size).toBe(0);
    expect(grid.query({ x: -1e7, y: -1e7, width: 2e7, height: 2e7 })).toEqual(new Set(['small']));
  });

  it('scales a group from one box to another', () => {
    const rect = createElement({ type: 'rectangle', x: 10, y: 10, width: 10, height: 10 }, env);
    const [scaled] = scaleBoxes(
      [rect],
      { x: 0, y: 0, width: 20, height: 20 },
      { x: 0, y: 0, width: 40, height: 60 },
    );
    expect(scaled).toMatchObject({ x: 20, y: 30, width: 20, height: 30 });
  });
});
