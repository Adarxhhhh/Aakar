import { describe, expect, it } from 'vitest';
import { createElement, type NewElement } from '../engine/index.ts';
import type { ElementType } from '../engine/index.ts';
import { testEnvironment } from '../engine/testing.ts';
import { sameAppearance, zoomBucket } from './cache.ts';
import { fromDisplayed } from './darkMode.ts';
import { shapeOf } from './shapes.ts';
import { fitBox, toScene, toScreen, zoomAt } from './viewport.ts';

const make = <T extends ElementType>(init: NewElement<T>) => createElement(init, testEnvironment());
const operations = (element: Parameters<typeof shapeOf>[0]) => {
  const shape = shapeOf(element);
  return shape.kind === 'rough' ? shape.drawables.map((drawable) => drawable.sets) : shape;
};

describe('rough shapes', () => {
  const rectangle = make({ type: 'rectangle', x: 0, y: 0, width: 160, height: 80, seed: 7 });

  it('wobbles the same way for the same seed, and differently for another', () => {
    for (const type of ['rectangle', 'diamond', 'ellipse'] as const) {
      const element = make({ type, x: 0, y: 0, width: 160, height: 80, seed: 7, backgroundColor: '#ffc9c9' });
      expect(operations(element)).toEqual(operations(element));
      expect(operations(element)).not.toEqual(operations({ ...element, seed: 8 }));
    }
  });

  it('never leaves the choice of seed to chance', () => {
    const zero = { ...rectangle, seed: 0 };
    expect(operations(zero)).toEqual(operations(zero));
  });

  it('draws every fill and stroke style', () => {
    for (const fillStyle of ['hachure', 'cross-hatch', 'solid', 'zigzag'] as const) {
      for (const strokeStyle of ['solid', 'dashed', 'dotted'] as const) {
        const shape = shapeOf({ ...rectangle, fillStyle, strokeStyle, backgroundColor: '#ffc9c9' });
        expect(shape.kind === 'rough' && shape.drawables[0]!.sets.length).toBeGreaterThan(1);
      }
    }
  });

  it('stays cheap for the largest shapes a file could ask for', () => {
    const start = performance.now();
    for (const type of ['rectangle', 'diamond', 'ellipse'] as const) {
      for (const side of [20_000, 1e7]) {
        shapeOf(
          make({ type, x: 0, y: 0, width: side, height: side, strokeWidth: 1, backgroundColor: '#000000' }),
        );
      }
    }
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it('outlines a pencil stroke', () => {
    const stroke = make({
      type: 'freedraw',
      x: 0,
      y: 0,
      width: 50,
      height: 0,
      points: [
        [0, 0],
        [25, 0],
        [50, 0],
      ],
    });
    const shape = shapeOf(stroke);
    expect(shape.kind === 'ink' && shape.outline.length).toBeGreaterThan(4);
  });
});

describe('the bitmap cache', () => {
  const element = make({ type: 'rectangle', x: 0, y: 0, width: 10, height: 10 });

  it('reuses a picture when an element only moves, turns or fades', () => {
    expect(sameAppearance(element, { ...element, x: 5, angle: 1, opacity: 50, version: 2 })).toBe(true);
    expect(sameAppearance(element, { ...element, width: 11 })).toBe(false);
    expect(sameAppearance(element, { ...element, strokeColor: '#000000' })).toBe(false);
  });

  it('never draws from a smaller picture than it needs', () => {
    for (const scale of [0.1, 0.5, 1, 1.2, 2, 3.7, 60]) {
      expect(zoomBucket(scale)).toBeGreaterThanOrEqual(scale);
      expect(zoomBucket(scale)).toBeLessThan(scale * 1.5);
    }
  });
});

describe('the viewport', () => {
  const viewport = { scrollX: 30, scrollY: -10, zoom: 2 };

  it('converts between screen and scene and back', () => {
    expect(toScene(viewport, toScreen(viewport, [7, 9]))).toEqual([7, 9]);
    expect(toScene(zoomAt(viewport, [100, 100], 4), [100, 100])).toEqual(toScene(viewport, [100, 100]));
  });

  it('centres content without zooming past the limit', () => {
    const fitted = fitBox({ x: 100, y: 100, width: 50, height: 50 }, 800, 600, 1);
    expect(fitted.zoom).toBe(1);
    expect(toScreen(fitted, [125, 125])).toEqual([400, 300]);
  });
});

describe('dark mode', () => {
  it('takes screen colours back through the canvas filter', () => {
    expect(fromDisplayed('#ededed')).toBe('#000000');
    expect(fromDisplayed('#121212')).toBe('#ffffff');
  });
});
