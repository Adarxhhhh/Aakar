/**
 * The built-in check on a good and a thin board for each of the 52 problems (section 15.3). The boards are
 * kept in `fixtures/problems/`, to be opened and looked over; `pnpm test -u` writes them again.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import messages from '../data/check-messages.json' with { type: 'json' };
import { readAakar, writeAakar } from '../files/aakar.ts';
import type { BoardData } from '../files/board.ts';
import { problemFileSchema } from '../interview/problems.ts';
import { stepEvents } from '../review/events.ts';
import { makeRecord } from '../review/record.ts';
import { buildReview } from '../serialize/reviewInput.ts';
import { runCheck } from './builtin.ts';
import { fill } from './fill.ts';
import { goodBoardOf, thinBoardOf, type ListedProblem } from './problemBoard.testing.ts';

const folder = new URL('../data/problems/', import.meta.url);
const problems = readdirSync(folder).map((name) =>
  problemFileSchema.parse(JSON.parse(readFileSync(new URL(name, folder), 'utf8'))),
);
const fixtures = fileURLToPath(new URL('../../../../fixtures/problems/', import.meta.url));

function reviewed(board: BoardData, { checks }: ListedProblem) {
  const { input, ids } = buildReview(board);
  const events = runCheck(input, checks);
  return makeRecord({ id: 'r', createdAt: 0, engine: 'builtin', inputHash: '', ids, input, events });
}

/** The board as it is kept on disk and read back, which is how a person looking it over gets it. */
async function kept(board: BoardData, name: string): Promise<BoardData> {
  const file = writeAakar(board, new Date(0));
  await expect(`${file}\n`).toMatchFileSnapshot(`${fixtures}${name}.aakar`);
  return readAakar(file, 0);
}

/** The titles the check gives to what it did not see at all of the problem's own parts. */
const unseen = ({ checks }: ListedProblem, record: ReturnType<typeof reviewed>) => {
  const lists = [
    checks.requirements,
    checks.entities,
    checks.api,
    checks.components.filter((one) => one.required),
    checks.flows,
    checks.deepDives,
    checks.estimates,
  ];
  const titles = new Set(lists.flat().map(({ label }) => fill(messages.gap, { label })));
  return stepEvents(record.events).flatMap((step) =>
    step.gaps.filter((gap) => titles.has(gap.title)).map((gap) => `${step.stepId}: ${gap.title}`),
  );
};

describe.each(problems)('the boards of $id', (problem) => {
  it('score the good one well, with every expected part seen', async () => {
    const record = reviewed(await kept(goodBoardOf(problem), `${problem.id}.good`), problem);
    expect(record.scores.overall).toBeGreaterThanOrEqual(60);
    expect(unseen(problem, record)).toEqual([]);
  });

  it('score the thin one low', async () => {
    const record = reviewed(await kept(thinBoardOf(problem), `${problem.id}.thin`), problem);
    expect(record.scores.overall).toBeLessThanOrEqual(40);
  });

  it('give the same result every time', () => {
    for (const board of [goodBoardOf(problem), thinBoardOf(problem)]) {
      expect(reviewed(board, problem)).toEqual(reviewed(board, problem));
    }
    expect(reviewed(goodBoardOf(problem), problem)).toEqual(reviewed(goodBoardOf(problem), problem));
  });
});
