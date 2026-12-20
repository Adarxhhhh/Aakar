import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Notes } from '../files/notes.ts';
import { readAakar } from '../files/aakar.ts';
import { problemFileSchema } from '../interview/problems.ts';
import { buildReview } from '../serialize/reviewInput.ts';
import { sketch, type Meaning } from '../serialize/testing.ts';
import { analyse, problemCap, spokenCopies, statedCapacity, targetMs } from './analysis.ts';
import { makeRecord } from '../review/record.ts';
import { runCheck } from './builtin.ts';
import { designBoard, readDesign } from './designs.testing.ts';

const RESULTS = {
  avgReadQps: 4000,
  avgWriteQps: 40,
  peakReadQps: 12_000,
  peakWriteQps: 120,
  storagePerDayBytes: 5e9,
  totalStorageBytes: 3e12,
  bandwidthBytesPerSec: 4e6,
};
const notes = (extra: { target?: string; text?: string; estimated?: boolean } = {}): Notes => ({
  requirements: {
    functional: [],
    nonFunctional: extra.target ? [{ text: extra.text ?? 'Read latency', target: extra.target }] : [],
    outOfScope: [],
    assumptions: [],
    clarifyingQs: [],
    ...(extra.estimated === false ? {} : { estimates: { dau: 1e6, results: RESULTS } }),
  },
});

type Part = [name: string, meaning: Meaning];
/** Parts laid in a row, and an arrow from each to the next, unless said otherwise. */
function chain(parts: Part[], extra: Parameters<typeof notes>[0] = {}, links?: [number, number, 'async'?][]) {
  const s = sketch();
  const boxes = parts.map(([name, meaning], i) => s.box(i * 250, 0, name, meaning));
  for (const [from, to, mode] of links ?? parts.slice(1).map((_, i) => [i, i + 1] as [number, number])) {
    s.arrow(boxes[from]!, boxes[to]!, mode ? { mode, dashed: true } : {});
  }
  return buildReview(s.board({}, notes(extra))).input;
}
const ids = (input: ReturnType<typeof chain>, name: string) =>
  input.graph.nodes.find((node) => node.label === name)!.id;

describe('load', () => {
  it('names a part that one copy cannot carry, and what it needs', () => {
    const input = chain([
      ['Browser', { kind: 'client_web' }],
      ['API', { kind: 'service' }],
      ['Store', { kind: 'db_sql', replicas: 3 }],
    ]);
    const { problems } = analyse(input);
    const over = problems.find((one) => one.id === 'overloaded' && one.targets[0] === ids(input, 'API'));
    expect(over?.values).toMatchObject({ load: '12,120', one: '5,000', have: 1, need: 3 });
  });

  it('is content with enough copies, in a field or in the words', () => {
    for (const meaning of [{ kind: 'service', replicas: 3 }, { kind: 'service' }]) {
      const name = meaning.replicas ? 'API' : 'API, 3 servers';
      const input = chain([
        ['Browser', { kind: 'client_web' }],
        [name, meaning],
        ['Store', { kind: 'db_sql', replicas: 3 }],
      ]);
      expect(analyse(input).problems.filter((one) => one.id === 'overloaded')).toEqual([]);
    }
  });

  it('lets a cache take the reads off a store', () => {
    const parts: Part[] = [
      ['Browser', { kind: 'client_web' }],
      ['API', { kind: 'service', replicas: 4 }],
      ['Cache', { kind: 'cache', replicas: 2 }],
      ['Store', { kind: 'db_sql' }],
    ];
    const bare = chain(parts.filter(([name]) => name !== 'Cache'));
    const cached = chain(parts, {}, [
      [0, 1],
      [1, 2],
      [2, 3],
    ]);
    expect(analyse(bare).problems.map((one) => one.values.name)).toContain('Store');
    expect(analyse(cached).problems.filter((one) => one.id === 'overloaded')).toEqual([]);
  });

  it('counts writes against what a shard takes, not against its copies', () => {
    const input = chain(
      [
        ['Browser', { kind: 'client_web' }],
        ['API', { kind: 'service', replicas: 4 }],
        ['Store', { kind: 'db_sql', replicas: 5 }],
      ],
      {},
    );
    const writes = buildReview(
      sketch().board(
        {},
        {
          requirements: {
            ...notes().requirements!,
            estimates: { results: { ...RESULTS, peakReadQps: 100, peakWriteQps: 9000 } },
          },
        },
      ),
    ).input;
    expect(analyse(writes).loaded).toBe(true);
    const store = analyse(input).problems.find((one) => one.values.name === 'Store');
    expect(store).toBeUndefined();
  });

  it('believes what the candidate says one copy takes', () => {
    const input = chain([
      ['Browser', { kind: 'client_web' }],
      ['API', { kind: 'service', capacity: '20k rps' }],
    ]);
    expect(analyse(input).problems.filter((one) => one.id === 'overloaded')).toEqual([]);
    expect(statedCapacity('about 20k rps per node')).toBe(20_000);
    expect(statedCapacity('big')).toBeUndefined();
  });

  it('judges nothing without figures, and nothing that grows by itself or comes after a queue', () => {
    const parts: Part[] = [
      ['Browser', { kind: 'client_web' }],
      ['API', { kind: 'service' }],
      ['Uploads', { kind: 'object_store' }],
    ];
    expect(analyse(chain(parts, { estimated: false })).loaded).toBe(false);
    expect(
      analyse(chain(parts, { estimated: false })).problems.filter((one) => one.id === 'overloaded'),
    ).toEqual([]);
    expect(analyse(chain(parts)).problems.map((one) => one.values.name)).not.toContain('Uploads');
    const queued = chain(
      [
        ['Browser', { kind: 'client_web' }],
        ['API', { kind: 'service', replicas: 4 }],
        ['Events', { kind: 'queue' }],
        ['Counter', { kind: 'worker' }],
        ['Totals', { kind: 'db_sql' }],
      ],
      {},
      [
        [0, 1],
        [1, 2, 'async'],
        [2, 3, 'async'],
        [3, 4],
      ],
    );
    expect(analyse(queued).problems.map((one) => one.values.name)).not.toContain('Totals');
  });

  it('reads copies and shards from words', () => {
    const node = (label: string) => ({ label }) as Parameters<typeof spokenCopies>[0];
    expect(spokenCopies(node('API x5'))).toEqual({ copies: 5, shards: 1 });
    expect(spokenCopies(node('3 servers'))).toEqual({ copies: 3, shards: 1 });
    expect(spokenCopies(node('Store, replicated and sharded'))).toEqual({ copies: 2, shards: 4 });
    expect(spokenCopies(node('Store'))).toEqual({ copies: 1, shards: 1 });
  });
});

describe('failure', () => {
  const row = (balancer: Meaning, service: Meaning = { kind: 'service', replicas: 3 }) =>
    chain([
      ['Browser', { kind: 'client_web' }],
      ['Balancer', balancer],
      ['API', service],
      ['Store', { kind: 'db_sql', replicas: 2 }],
    ]);

  it('names a part that everything passes through and there is one of', () => {
    const input = row({ kind: 'load_balancer' });
    const [one] = analyse(input).problems.filter((problem) => problem.id === 'single_point');
    expect(one!.targets[0]).toBe(ids(input, 'Balancer'));
    expect(one!.values.lost).toContain('API');
    expect(one!.values.lost).toContain('Store');
  });

  it('is content with a second copy, or one drawn beside it', () => {
    expect(
      analyse(row({ kind: 'load_balancer', replicas: 2 })).problems.filter(
        (one) => one.id === 'single_point',
      ),
    ).toEqual([]);
    expect(
      analyse(row({ kind: 'load_balancer' }, { kind: 'service', replicas: 3 })).problems.length,
    ).toBeGreaterThan(0);
  });

  it('does not count a part a request can go round', () => {
    const s = sketch();
    const [c, lb, a, b, db] = [
      s.box(0, 0, 'Browser', { kind: 'client_web' }),
      s.box(250, 0, 'Balancer', { kind: 'load_balancer', replicas: 2 }),
      s.box(500, 0, 'API one', { kind: 'service' }),
      s.box(500, 200, 'API two', { kind: 'service' }),
      s.box(750, 0, 'Store', { kind: 'db_sql', replicas: 2 }),
    ];
    for (const [from, to] of [
      [c, lb],
      [lb, a],
      [lb, b],
      [a, db],
      [b, db],
    ] as const)
      s.arrow(from, to);
    const { input } = { input: buildReview(s.board({}, notes())).input };
    expect(analyse(input).problems.filter((one) => one.id === 'single_point')).toEqual([]);
  });
});

describe('delay', () => {
  const path = (target?: string) =>
    chain(
      [
        ['Browser', { kind: 'client_web' }],
        ['Gateway', { kind: 'api_gateway', replicas: 2 }],
        ['API', { kind: 'service', replicas: 3 }],
        ['Scorer', { kind: 'ml_service', replicas: 3 }],
        ['Store', { kind: 'db_sql', replicas: 2 }],
      ],
      { target },
    );

  it('adds up the slowest path against the target', () => {
    const [slow] = analyse(path('under 50 ms at p99')).problems.filter((one) => one.id === 'slow_path');
    expect(slow!.values).toMatchObject({ limit: 50 });
    expect(Number(slow!.values.ms)).toBeGreaterThan(100);
    expect(slow!.targets).toHaveLength(5);
    expect(String(slow!.values.steps)).toContain('then');
  });

  it('is content when the path fits, or no time was asked for', () => {
    expect(analyse(path('under 500 ms')).problems.filter((one) => one.id === 'slow_path')).toEqual([]);
    expect(analyse(path()).problems.filter((one) => one.id === 'slow_path')).toEqual([]);
  });

  it('takes the tightest time asked for, in seconds or milliseconds', () => {
    const asked = (...targets: string[]) =>
      targetMs({
        notes: {
          requirements: {
            ...notes().requirements!,
            nonFunctional: targets.map((target) => ({ text: 'Latency', target })),
          },
        },
      } as Parameters<typeof targetMs>[0]);
    expect(asked('under 2 s', '200 ms at p99')).toBe(200);
    expect(asked('99.99%')).toBeUndefined();
  });
});

describe('what it does to a score', () => {
  it('holds full marks back from a design with problems, and says so', () => {
    expect(problemCap([])).toBe(4);
    const input = chain([
      ['Browser', { kind: 'client_web' }],
      ['API', { kind: 'service' }],
      ['Store', { kind: 'db_sql' }],
    ]);
    const events = runCheck(input, undefined);
    const design = events.find((event) => event.t === 'step' && event.stepId === 'high_level_design');
    expect(design?.t === 'step' && design.gaps.some((gap) => /could not keep up/.test(gap.title))).toBe(true);
    expect(
      design?.t === 'step' && Math.max(...design.criteria.map((criterion) => criterion.score)),
    ).toBeLessThanOrEqual(3);
  });
});

const folder = fileURLToPath(new URL('../../../../fixtures/designs/', import.meta.url));
const designs = readdirSync(folder)
  .filter((name) => name.endsWith('.json'))
  .map((name) => name.slice(0, -'.json'.length));

describe.each(designs)('the %s design', (id) => {
  const file = problemFileSchema.parse(
    JSON.parse(readFileSync(new URL(`../data/problems/${id}.json`, import.meta.url), 'utf8')),
  );
  const meta = { id, title: file.title, summary: file.summary };
  const review = (copies: number | null) =>
    buildReview(designBoard(readDesign(id), 'strong', meta, 'senior', copies)).input;

  it('holds up with two copies of each part', () => {
    expect(analyse(review(2)).problems).toEqual([]);
  });

  it('is named for what it says nothing of when no copies are shown', () => {
    const input = review(null);
    const { problems } = analyse(input);
    // The message queue draws its own followers, which are copies.
    if (id !== 'message-queue') expect(problems.length).toBeGreaterThan(0);
    const known = new Set(input.graph.nodes.map((node) => node.id));
    for (const problem of problems) {
      expect(problem.targets.length).toBeGreaterThan(0);
      expect(problem.targets.every((target) => known.has(target))).toBe(true);
    }
  });

  it('scores lower for it, and never higher', () => {
    const score = (copies: number | null) => {
      const input = review(copies);
      const record = makeRecord({
        id: 'r',
        createdAt: 0,
        engine: 'builtin',
        inputHash: '',
        ids: {},
        input,
        events: runCheck(input, file.checks),
      });
      return record.scores.overall;
    };
    expect(score(null)).toBeLessThanOrEqual(score(2));
  });
});

describe('the good board of each problem', () => {
  const boards = fileURLToPath(new URL('../../../../fixtures/problems/', import.meta.url));
  const good = readdirSync(boards).filter((name) => name.endsWith('.good.aakar'));

  it.each(good)('%s has nothing to be told', async (name) => {
    const board = await readAakar(readFileSync(`${boards}${name}`, 'utf8'), 0);
    expect(analyse(buildReview(board).input).problems).toEqual([]);
  });
});
