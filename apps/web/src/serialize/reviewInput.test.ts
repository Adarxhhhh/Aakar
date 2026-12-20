/** The whole input, checked against golden copies for the boards in `fixtures/boards/`. */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readAakar, writeAakar } from '../files/aakar.ts';
import type { BoardData } from '../files/board.ts';
import { compact, estimateTokens } from './compact.ts';
import { buildReview, buildReviewInput } from './reviewInput.ts';
import { sketch } from './testing.ts';

const folder = fileURLToPath(new URL('../../../../fixtures/boards/', import.meta.url));
const names = readdirSync(folder)
  .filter((name) => name.endsWith('.aakar'))
  .map((name) => name.slice(0, -'.aakar'.length));

const read = (name: string) => readAakar(readFileSync(`${folder}${name}.aakar`, 'utf8'), 0);
const bytes = (board: BoardData) => JSON.stringify(buildReview(board));

describe.each(names)('the board %s', (name) => {
  it('gives the golden input', async () => {
    const review = buildReview(await read(name));
    await expect(`${JSON.stringify(review.input, null, 2)}\n`).toMatchFileSnapshot(
      `${folder}${name}.review.json`,
    );
  });

  it('gives the same bytes after being saved and opened again', async () => {
    const board = await read(name);
    const again = await readAakar(writeAakar(board, new Date()), 0);
    expect(bytes(again)).toBe(bytes(board));
    expect(bytes(board)).toBe(bytes(board));
  });
});

it('has boards to check', () => {
  expect(names).toEqual(['empty-board', 'rough-sketch', 'url-shortener']);
});

describe('the input', () => {
  it('leaves out every empty field, and names a deep dive by its zone', async () => {
    const { notes } = buildReviewInput(await read('url-shortener'));
    expect(notes.requirements).not.toHaveProperty('assumptions');
    expect(notes.api).not.toHaveProperty('auth');
    expect(notes.deep_dives!.topics[0]!.frameId).toBe('z2');
  });

  it('gives an id for everything it names', async () => {
    const board = await read('url-shortener');
    const { input, ids } = buildReview(board);
    const { nodes, edges, zones, annotations } = input.graph;
    const named = [...nodes, ...edges, ...zones, ...annotations].map((item) => item.id);
    const elements = new Set(board.elements.map((element) => element.id));
    expect(named.filter((id) => !elements.has(ids[id]!))).toEqual([]);
    const targets = input.lints.flatMap((lint) => lint.targets);
    expect(targets.filter((id) => !ids[id])).toEqual([]);
  });

  it('counts a running clock up to the time of submitting', () => {
    const s = sketch();
    const timer = { elapsedByStepSec: { api: 60 }, startedAt: 10_000, pausedAt: null };
    const board = s.board({ timer, activeStepId: 'api' });
    expect(buildReviewInput(board).timing).toEqual({ totalSec: 60, perStepSec: { api: 60 } });
    expect(buildReviewInput(board, { now: 40_000 }).timing.perStepSec.api).toBe(90);
  });

  it('takes the level and the steps asked for', () => {
    const board = sketch().board({ level: 'junior' });
    const all = buildReviewInput(board);
    expect(Object.keys(all.rubric)).toEqual(all.framework.steps.map((step) => step.id));
    const one = buildReviewInput(board, { level: 'staff', stepIds: ['api'] });
    expect(one.level).toBe('staff');
    expect(Object.keys(one.rubric)).toEqual(['api']);
    expect(one.rubric.api!.expectation).not.toBe(all.rubric.api!.expectation);
  });

  it('shrinks only as far as it has to, and says what it left out', () => {
    const s = sketch();
    for (let i = 0; i < 6; i++) s.box(i * 300, 0, 'API');
    for (let i = 0; i < 30; i++) s.text(0, 200 + i * 40, `remark ${i} ${'x'.repeat(300)}`);
    const full = buildReviewInput(
      s.board({}, { high_level_design: { summary: 'y'.repeat(900), decisions: [] } }),
    );
    expect(compact(full, estimateTokens(full))).toBe(full);

    const least = compact(full, estimateTokens(full) - 1);
    expect(least.meta?.compaction).toEqual(['positions']);
    expect(least.graph.nodes[0]).not.toHaveProperty('pos');

    const most = compact(full, 1);
    expect(most.meta?.compaction).toEqual(['positions', 'notes', 'annotations']);
    expect(most.notes.high_level_design!.summary).toHaveLength(200);
    expect(most.graph.annotations).toHaveLength(20);
    expect(most.graph.annotations[0]!.text).toHaveLength(100);
  });

  it('is built for 500 elements well inside 50 ms', () => {
    const s = sketch();
    // 125 pairs: two boxes, one label and one arrow each.
    for (let i = 0; i < 125; i++) {
      const [x, y] = [(i % 5) * 700, Math.floor(i / 5) * 150];
      s.arrow(s.box(x, y, 'service'), s.box(x + 350, y));
    }
    const board = s.board();
    expect(board.elements).toHaveLength(500);
    buildReviewInput(board);
    const start = performance.now();
    buildReviewInput(board);
    const took = performance.now() - start;
    console.log(`review input for 500 elements: ${took.toFixed(1)} ms`);
    expect(took).toBeLessThan(50);
  });
});
