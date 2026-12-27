/**
 * The meaning judge with the real model (section 15.3), run by `pnpm check:meaning`. It needs the model's files
 * (`pnpm fetch:model`) and takes about a minute, so `pnpm test` leaves it out.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import messages from '../data/check-messages.json' with { type: 'json' };
import { readAakar, writeAakar } from '../files/aakar.ts';
import type { BoardData } from '../files/board.ts';
import { problemFileSchema } from '../interview/problems.ts';
import { stepEvents } from '../review/events.ts';
import { makeRecord } from '../review/record.ts';
import { buildReview } from '../serialize/reviewInput.ts';
import { runCheck } from './builtin.ts';
import { nodeEmbedder } from './embed.testing.ts';
import { fill } from './fill.ts';
import { MET, PARTIAL, similarities } from './meaning.ts';
import { meaningOf, vectorsOf } from './meaning.testing.ts';
import { goodBoardOf, rewordedBoardOf, thinBoardOf, type ListedProblem } from './problemBoard.testing.ts';

const folder = new URL('../data/problems/', import.meta.url);
const problems = readdirSync(folder)
  .filter((name) => /^[\w-]+\.json$/.test(name))
  .map((name) => problemFileSchema.parse(JSON.parse(readFileSync(new URL(name, folder), 'utf8'))));
const fixtures = fileURLToPath(new URL('../../../../fixtures/problems/', import.meta.url));

/** The margin the specification asks fixtures to keep from a threshold. */
const MARGIN = 0.005;

/** Said in other words than the list looks for, by hand, with the item each is about. */
const PARAPHRASES: readonly [problem: string, item: string, said: string][] = [
  ['bitly', 'components.cache', 'keep hot links in memory'],
  ['bitly', 'components.cache', 'popular links are remembered in memory so reads are quick'],
  ['bitly', 'requirements.expiry', 'a link stops working after the date its owner chose'],
  ['bitly', 'requirements.custom_alias', 'people can pick the ending of their own link'],
  ['rate-limiter', 'deepDives.atomicity', 'counts are updated in one atomic step'],
  ['whatsapp', 'deepDives.ordering', 'messages arrive in the order they were sent'],
  ['web-crawler', 'requirements.polite', 'obey each website’s robots rules'],
  ['distributed-cache', 'deepDives.eviction', 'decide what to throw away when memory runs out'],
  ['distributed-cache', 'components.replicas', 'extra copies of each value on other machines'],
  ['distributed-cache', 'deepDives.hashing', 'consistent hashing to spread keys'],
];

describe('the sentence model', () => {
  it('loads from the app’s own files and asks the network for nothing', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', (url: unknown) => {
      asked.push(String(url));
      throw new Error('no network is wanted here');
    });
    try {
      const embed = await nodeEmbedder();
      expect(await embed(['a cache'])).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(asked).toEqual([]);
  });

  it('gives the same numbers every time, and vectors of length one', async () => {
    const embed = await nodeEmbedder();
    const texts = ['keep hot links in memory', 'a relational database', 'the weather is nice today'];
    const [first, second] = [await embed(texts), await embed(texts)];
    expect(second).toEqual(first);
    for (const vector of first) {
      expect(vector).toHaveLength(384);
      expect(Math.hypot(...vector)).toBeCloseTo(1, 5);
    }
  });

  it.each(PARAPHRASES)('%s: “%s” is %s', async (problem, item, said) => {
    const embed = await nodeEmbedder();
    const rows = similarities(vectorsOf(problem).items, await embed([said]));
    // Met, clear of the threshold, and nearer to this than to anything else the problem lists.
    expect(rows[item]![0]!).toBeGreaterThanOrEqual(MET + MARGIN);
    const best = Object.entries(rows).sort((a, b) => b[1][0]! - a[1][0]!)[0]![0];
    expect(best).toBe(item);
  });

  // Explanations that name neither their topic nor the part they are written on.
  it.each([
    ['rate-limiter', 'deepDives.atomicity', 'Redis counter', 'the read and the add happen as one step'],
    [
      'distributed-cache',
      'deepDives.eviction',
      'Node memory',
      'the oldest unused ones are thrown away when full',
    ],
  ])('%s: a remark for %s is nearer with what it is about', async (problem, item, part, said) => {
    const embed = await nodeEmbedder();
    const rows = similarities(vectorsOf(problem).items, await embed([said, `${part}: ${said}`]));
    const [bare, told] = rows[item]!;
    expect(told!).toBeGreaterThan(bare! + 0.1);
    expect(told!).toBeGreaterThanOrEqual(PARTIAL + MARGIN);
  });

  it('finds nothing near in words about something else', async () => {
    const embed = await nodeEmbedder();
    const rows = similarities(vectorsOf('bitly').items, await embed(['the weather is nice today']));
    expect(Math.max(...Object.values(rows).map((row) => row[0]!))).toBeLessThan(PARTIAL - MARGIN);
  });
});

async function kept(board: BoardData, name: string): Promise<BoardData> {
  const file = writeAakar(board, new Date(0));
  await expect(`${file}\n`).toMatchFileSnapshot(`${fixtures}${name}.aakar`);
  return readAakar(file, 0);
}

async function review(board: BoardData, problem: ListedProblem, withMeaning: boolean) {
  const { input, ids } = buildReview(board);
  const meaning = withMeaning ? await meaningOf(input, vectorsOf(problem.id)) : undefined;
  const events = runCheck(input, problem.checks, meaning);
  return makeRecord({ id: 'r', createdAt: 0, engine: 'builtin', inputHash: '', ids, input, events });
}

/** The titles the check gives to the parts of the list that it did not see at all. */
function unseen({ checks }: ListedProblem, record: Awaited<ReturnType<typeof review>>) {
  const lists = [checks.requirements, checks.entities, checks.api, checks.flows, checks.deepDives];
  const titles = new Set(lists.flat().map(({ label }) => fill(messages.gap, { label })));
  return stepEvents(record.events).flatMap((step) =>
    step.gaps.filter((gap) => titles.has(gap.title)).map((gap) => `${step.stepId}: ${gap.title}`),
  );
}

describe.each(problems)('the boards of $id, judged by meaning', (problem) => {
  it('score the reworded one as well as the good one, with every expected part seen', async () => {
    const good = await review(goodBoardOf(problem), problem, false);
    const reworded = await kept(rewordedBoardOf(problem), `${problem.id}.reworded`);
    const words = await review(reworded, problem, false);
    const meant = await review(reworded, problem, true);
    expect(meant.scores.overall).toBeGreaterThanOrEqual(good.scores.overall - 2);
    // The words alone are not enough for the same board, which is what the judge is for.
    expect(meant.scores.overall).toBeGreaterThanOrEqual(words.scores.overall);
    expect(unseen(problem, meant)).toEqual(unseen(problem, good));
  });

  it('score the thin one low still, and never lower than by words', async () => {
    const thin = await kept(thinBoardOf(problem), `${problem.id}.thin`);
    const words = await review(thin, problem, false);
    const meant = await review(thin, problem, true);
    expect(meant.scores.overall).toBeLessThanOrEqual(40);
    expect(meant.scores.overall).toBeGreaterThanOrEqual(words.scores.overall);
    expect(await review(thin, problem, true)).toEqual(meant);
  });
});
