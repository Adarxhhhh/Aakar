import { expect, test, type Page } from '@playwright/test';
import { createElement, Engine, type Element, type ElementType } from '../apps/web/src/engine/index.ts';
import { testEnvironment } from '../apps/web/src/engine/testing.ts';
import type { Editor } from '../apps/web/src/editor/editor.ts';

declare global {
  interface Window {
    aakarBench: Editor;
  }
}

const FRAMES = 120;

/** A grid of mixed shapes, a third of them filled, as a busy diagram would be. */
function board(count: number) {
  const env = testEnvironment();
  const types: ElementType[] = ['rectangle', 'ellipse', 'diamond', 'line'];
  return Array.from({ length: count }, (_, i) => {
    const type = types[i % types.length]!;
    const element = createElement(
      {
        type,
        x: (i % 50) * 200,
        y: Math.floor(i / 50) * 120,
        width: 160,
        height: 80,
        backgroundColor: i % 3 ? 'transparent' : '#a5d8ff',
        ...(type === 'line'
          ? {
              points: [
                [0, 0],
                [160, 80],
              ],
            }
          : {}),
      },
      env,
    );
    return { ...element, index: `a${String(i).padStart(5, '0')}1` };
  });
}

/** The same number of elements as a diagram: labelled boxes, each pair joined by a labelled arrow. */
function linked(count: number) {
  const env = testEnvironment();
  const engine = new Engine(env);
  const add = (init: Parameters<typeof createElement>[0]) => {
    const element = createElement(init, env) as Element;
    engine.dispatch({ type: 'addElements', elements: [element] });
    return element.id;
  };
  const label = (containerId: string, text: string) =>
    add({ type: 'text', x: 0, y: 0, text, originalText: text, containerId, textAlign: 'center' });
  // Two boxes, an arrow and three labels make six elements.
  for (let i = 0; i < count / 6; i++) {
    const [x, y] = [(i % 16) * 620, Math.floor(i / 16) * 120];
    const [a, b] = [0, 360].map((dx) => add({ type: 'rectangle', x: x + dx, y, width: 160, height: 80 }));
    label(a!, 'service');
    label(b!, 'database');
    const arrow = add({
      type: 'arrow',
      x,
      y,
      width: 100,
      height: 0,
      points: [
        [0, 0],
        [100, 0],
      ],
      startBinding: { elementId: a!, focus: 0, gap: 6 },
      endBinding: { elementId: b!, focus: 0, gap: 6 },
    });
    label(arrow, 'SQL');
  }
  return engine.elements();
}

interface Result {
  fps: number;
  p95: number;
  worst: number;
  slow: number;
  visible: number;
}

/** Changes something before every frame and times the frames that result. */
function measure(
  page: Page,
  scenario: 'pan' | 'zoom' | 'drag' | 'all',
  zoom: 'all' | 'full',
): Promise<Result> {
  return page.evaluate(
    async ({ scenario, zoom, frames }) => {
      const editor = window.aakarBench;
      const frame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
      editor.setReducedMotion(true);
      editor.setTool('select');
      const fit = {
        all: () => editor.zoomToFit(),
        full: () => editor.setViewport({ scrollX: 0, scrollY: 0, zoom: 1 }),
      };
      fit[zoom]();
      // Let the first paint at this zoom, which makes the bitmaps, finish before timing.
      for (let i = 0; i < 30; i++) await frame();

      const at = (x: number, y: number) => ({ x, y, shift: false, alt: false, mod: false, button: 0 });
      // The top of the first shape, clear of the handles.
      const [sx, sy] = [
        (40 + editor.viewport.scrollX) * editor.viewport.zoom,
        editor.viewport.scrollY * editor.viewport.zoom,
      ];
      const dragging = scenario === 'drag' || scenario === 'all';
      if (scenario === 'all') editor.selectAll();
      if (dragging) editor.pointerDown(at(sx, sy));

      const times: number[] = [];
      let last = await frame();
      for (let i = 0; i < frames; i++) {
        const wave = i % 60 < 30 ? 1 : -1;
        if (scenario === 'pan') editor.pan(wave * 6, wave * 4);
        else if (scenario === 'zoom') editor.zoomBy(wave > 0 ? 1.02 : 1 / 1.02);
        // Dragging, whether one element or all of them.
        else editor.pointerMove(at(sx + (i % 60) * 4, sy + (i % 60) * 2));
        const now = await frame();
        times.push(now - last);
        last = now;
      }
      if (dragging) editor.cancel();

      const { scrollX, scrollY, zoom: scale } = editor.viewport;
      const visible = editor.engine
        .elements()
        .filter(
          (e) =>
            (e.x + scrollX) * scale < editor.width &&
            (e.y + scrollY) * scale < editor.height &&
            (e.x + e.width + scrollX) * scale > 0 &&
            (e.y + e.height + scrollY) * scale > 0,
        ).length;
      times.sort((a, b) => a - b);
      const mean = times.reduce((a, b) => a + b, 0) / times.length;
      return {
        fps: 1000 / mean,
        p95: times[Math.floor(times.length * 0.95)]!,
        worst: times.at(-1)!,
        slow: times.filter((time) => time > 20).length,
        visible,
      };
    },
    { scenario, zoom, frames: FRAMES },
  );
}

for (const [count, budget, make, name] of [
  [2_000, 55, board, 'elements'],
  [2_000, 55, linked, 'linked and labelled elements'],
  [10_000, 30, board, 'elements'],
] as const) {
  test(`${count} ${name} keep ${budget} frames a second or better`, async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('img', { name: 'Drawing canvas' })).toBeVisible();
    const elements = make(count);
    const load = await page.evaluate(async (elements) => {
      const start = performance.now();
      window.aakarBench.engine.load(elements);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return performance.now() - start;
    }, elements);
    console.log(`${count} ${name}: loaded and first painted in ${load.toFixed(0)} ms`);

    for (const zoom of ['full', 'all'] as const) {
      for (const scenario of ['pan', 'zoom', 'drag'] as const) {
        const { fps, p95, worst, slow, visible } = await measure(page, scenario, zoom);
        console.log(
          `  ${scenario.padEnd(4)} ${zoom === 'all' ? 'zoomed out' : 'at 100%   '}  ` +
            `${fps.toFixed(1)} fps, 95th percentile ${p95.toFixed(1)} ms, worst ${worst.toFixed(0)} ms, ` +
            `${slow} slow frames, ${visible} on screen`,
        );
        expect.soft(fps, `${scenario}, ${zoom}`).toBeGreaterThanOrEqual(budget);
      }
    }
    // Far past everyday use, so it is reported but not held to the budget.
    const everything = await measure(page, 'all', 'all');
    console.log(`  drag with everything selected  ${everything.fps.toFixed(1)} fps`);
  });
}
