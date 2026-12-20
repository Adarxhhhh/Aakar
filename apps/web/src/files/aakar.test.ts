import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { Engine, createElement, LIMITS, toBase64 } from '../engine/index.ts';
import { testEnvironment } from '../engine/testing.ts';
import { FILE_LIMIT, ImportError, readAakar, writeAakar, type ImportProblem } from './aakar.ts';
import { emptyBoard, type BoardData } from './board.ts';
import { sha256 } from './images.ts';
import { fullBoard, png } from './testing.ts';

const DATE = new Date('2026-01-02T03:04:05Z');

/** The file as an object, to be tampered with. */
type Loose = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function tampered(change: (file: Loose) => void): Promise<string> {
  const file = JSON.parse(writeAakar(await fullBoard(), DATE)) as Loose;
  change(file);
  return JSON.stringify(file);
}

const refused = async (text: string, problem: ImportProblem) =>
  expect(readAakar(text)).rejects.toEqual(new ImportError(problem));

const of = (file: Loose, type: string): Loose =>
  file.elements.find((element: Loose) => element.type === type);

describe('a .aakar file', () => {
  it('brings back exactly what was written', async () => {
    const board = await fullBoard();
    const text = writeAakar(board, DATE);
    const back = await readAakar(text);
    expect(back).toEqual(board);
    expect(writeAakar(back, DATE)).toBe(text);
  });

  it('brings back any board the engine can make', async () => {
    const number = fc.integer({ min: -2000, max: 2000 });
    const shape = fc.record({
      type: fc.constantFrom('rectangle' as const, 'ellipse' as const, 'diamond' as const, 'frame' as const),
      x: number,
      y: number,
      width: fc.integer({ min: 0, max: 500 }),
      height: fc.integer({ min: 0, max: 500 }),
    });
    const link = fc.record({ from: fc.nat(), to: fc.nat(), words: fc.string({ maxLength: 20 }) });
    await fc.assert(
      fc.asyncProperty(
        fc.array(shape, { minLength: 1, maxLength: 8 }),
        fc.array(link, { maxLength: 6 }),
        fc.array(fc.nat(), { maxLength: 3 }),
        async (shapes, links, deletions) => {
          const env = testEnvironment();
          const engine = new Engine(env);
          const elements = shapes.map((init) => createElement(init, env));
          engine.dispatch({ type: 'addElements', elements });
          for (const { from, to, words } of links) {
            const ends = [from, to].map((n) => ({
              elementId: elements[n % elements.length]!.id,
              focus: 0,
              gap: 6,
            }));
            const arrow = createElement(
              {
                type: 'arrow',
                x: 0,
                y: 0,
                width: 9,
                height: 0,
                points: [
                  [0, 0],
                  [9, 0],
                ],
                startBinding: ends[0],
                endBinding: ends[1],
              },
              env,
            );
            engine.dispatch({ type: 'addElements', elements: [arrow] });
            if (words.trim()) {
              const label = createElement(
                { type: 'text', x: 0, y: 0, containerId: arrow.id, text: words, originalText: words },
                env,
              );
              engine.dispatch({ type: 'addElements', elements: [label] });
            }
          }
          const ids = engine.elements().map((element) => element.id);
          engine.dispatch({ type: 'deleteElements', ids: deletions.map((n) => ids[n % ids.length]!) });
          const board: BoardData = { ...emptyBoard('b', 1), elements: engine.elements() };
          const back = await readAakar(writeAakar(board, DATE));
          // JSON has no -0, which the engine's rounding can produce; it is the same place.
          expect(back.elements).toEqual(JSON.parse(JSON.stringify(board.elements)));
        },
      ),
      { numRuns: 60 },
    );
  });

  it('keeps only the pictures that are shown', async () => {
    const board = await fullBoard();
    const without = { ...board, elements: board.elements.filter((element) => element.type !== 'image') };
    expect((await readAakar(writeAakar(without, DATE))).files).toEqual([]);
  });

  it('drops what names nothing, and leaves the rest', async () => {
    const back = await readAakar(
      await tampered((file) => {
        of(file, 'arrow').startBinding.elementId = 'gone';
        of(file, 'rectangle').boundElements = [{ id: 'gone', type: 'arrow' }];
        of(file, 'diamond').frameId = 'gone';
      }),
    );
    const byType = (type: string) => back.elements.find((element) => element.type === type)!;
    expect(byType('arrow')).toMatchObject({ startBinding: null });
    expect(byType('diamond').frameId).toBeNull();
    // Only its label is left on the rectangle.
    expect(byType('rectangle').boundElements).toEqual([expect.objectContaining({ type: 'text' })]);
  });

  it('gives no element more than it may hold, so that it can be opened again', async () => {
    const text = await tampered((file) => {
      const arrow = of(file, 'arrow');
      file.elements = [of(file, 'rectangle'), of(file, 'ellipse')].concat(
        Array.from({ length: LIMITS.bound + 5 }, (_, i) => ({ ...arrow, id: `arrow${i}`, index: `b${i}` })),
      );
    });
    const back = await readAakar(text);
    expect(back.elements[0]!.boundElements!.length).toBeLessThanOrEqual(LIMITS.bound);
    await expect(readAakar(writeAakar(back, DATE))).resolves.toBeDefined();
  });

  it('is refused if it is not one, or from a newer version', async () => {
    await refused('<svg/>', 'type');
    await refused('null', 'type');
    await refused(await tampered((file) => (file.type = 'drawing')), 'type');
    await refused(await tampered((file) => (file.version = 2)), 'version');
    await refused(' '.repeat(FILE_LIMIT + 1), 'size');
  });

  it('is refused if any part of it is not as it should be', async () => {
    const changes: ((file: Loose) => void)[] = [
      (file) => (of(file, 'ellipse').link = 'javascript:alert(1)'),
      (file) => (of(file, 'ellipse').strokeColor = 'url(https://example.com/x)'),
      (file) => (of(file, 'ellipse').onclick = 'x()'),
      (file) => (of(file, 'ellipse').type = 'iframe'),
      (file) => (of(file, 'ellipse').x = 1e300),
      (file) => (file.elements = [...file.elements, file.elements[0]]),
      (file) => (file.elements = Array.from({ length: LIMITS.elements + 1 }, () => file.elements[0])),
      (file) => (file.appState.viewBackgroundColor = 'red;'),
      (file) => (file.notes.other = {}),
      (file) => (file.extra = true),
    ];
    for (const change of changes) await refused(await tampered(change), 'invalid');
  });

  it('is refused if a picture is not what it says', async () => {
    const swap = async (data: Uint8Array, mime = 'image/png') => {
      const id = await sha256(data);
      return tampered((file) => {
        of(file, 'image').fileId = id;
        file.files = { [id]: { mime, dataURL: `data:${mime};base64,${toBase64(data)}`, created: 1 } };
      });
    };
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');
    await refused(await swap(svg, 'image/svg+xml'), 'picture');
    await refused(await swap(svg), 'picture');
    await refused(await swap(png(40, 30), 'image/jpeg'), 'picture');
    await refused(await swap(png(30_000, 30_000)), 'invalid');
    await refused(
      await tampered((file) => {
        const [id] = Object.keys(file.files);
        file.files[id!].dataURL = `data:image/png;base64,${toBase64(png(1, 1))}`;
      }),
      'picture',
    );
    await refused(
      await tampered((file) => {
        const [id] = Object.keys(file.files);
        file.files[id!].dataURL = 'https://example.com/x.png';
      }),
      'picture',
    );
  });
});
