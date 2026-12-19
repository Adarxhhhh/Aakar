/** Guards against gross slowness. Frame rate is measured in phase 3, once there is a renderer. */
import { describe, expect, it } from 'vitest';
import { createElement } from './elements/create.ts';
import { Engine } from './engine.ts';
import { testEnvironment } from './testing.ts';

const timed = (work: () => void) => {
  const start = performance.now();
  work();
  return performance.now() - start;
};

describe.each([2_000, 10_000])('a board of %i elements', (count) => {
  it('loads, hit-tests, drags and undoes quickly', () => {
    const env = testEnvironment();
    const source = Array.from({ length: count }, (_, i) =>
      createElement(
        { type: 'rectangle', x: (i % 100) * 180, y: Math.floor(i / 100) * 100, width: 160, height: 80 },
        env,
      ),
    );
    const engine = new Engine(env);
    const load = timed(() => engine.load(source));
    const hit = timed(() => {
      for (let i = 0; i < 1000; i++) engine.hitTest([(i % 100) * 180, 40]);
    });
    const ids = engine
      .elements()
      .slice(0, 50)
      .map((element) => element.id);
    engine.begin('drag');
    const drag = timed(() => {
      for (let i = 0; i < 60; i++) {
        engine.dispatch({ type: 'moveElements', ids, dx: 1, dy: 1 });
        engine.elements();
      }
    });
    engine.commit();
    const undo = timed(() => engine.undo());

    console.log(
      `${count}: load ${load.toFixed(0)} ms, hit test ${(hit / 1000).toFixed(3)} ms, ` +
        `drag step (50 moving) ${(drag / 60).toFixed(2)} ms, undo ${undo.toFixed(2)} ms`,
    );
    expect(hit / 1000).toBeLessThan(1);
    expect(drag / 60).toBeLessThan(16);
    expect(undo).toBeLessThan(50);
  });
});
