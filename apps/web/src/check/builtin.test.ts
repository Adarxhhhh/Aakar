import { describe, expect, it } from 'vitest';
import { FRAMEWORKS, frameworkOf } from '../interview/frameworks.ts';
import { eventOf, stepEvents } from '../review/events.ts';
import { makeRecord } from '../review/record.ts';
import { buildReview, type ReviewOptions } from '../serialize/reviewInput.ts';
import { sketch } from '../serialize/testing.ts';
import type { BoardData } from '../files/board.ts';
import { runCheck } from './builtin.ts';
import { problemChecksSchema, type ProblemChecks } from './checks.ts';
import { corpusOf } from './corpus.ts';
import { meaningUnits } from './meaning.ts';
import { matchComponent, matchFlow } from './match.ts';
import { goodBoard, LINKS, thinBoard } from './testing.ts';
import { searchable, says, phrase, stem } from './words.ts';

function reviewed(board: BoardData, checks?: ProblemChecks, options?: ReviewOptions) {
  const { input, ids } = buildReview(board, options);
  const events = runCheck(input, checks);
  return makeRecord({ id: 'r', createdAt: 0, engine: 'builtin', inputHash: '', ids, input, events });
}

const stepOf = (record: ReturnType<typeof reviewed>, id: string) =>
  stepEvents(record.events).find((event) => event.stepId === id)!;

describe('words', () => {
  it('brings the forms of a word to one', () => {
    for (const word of ['cache', 'caches', 'cached', 'caching']) expect(stem(word)).toBe('cach');
    expect(stem('stores')).toBe(stem('storing'));
    expect(stem('queries')).toBe(stem('query'));
    expect(stem('logging')).toBe(stem('log'));
    expect([stem('redis'), stem('status'), stem('class')]).toEqual(['redis', 'status', 'class']);
  });

  it('takes a known tool for what it is, and a phrase only whole', () => {
    expect(says(searchable('Memcached cluster'), [phrase('cache')])).toBe(true);
    expect(says(searchable('Events go to Kafka'), [phrase('queue')])).toBe(true);
    expect(says(searchable('a read replica'), [phrase('replicas')])).toBe(true);
    expect(says(searchable('cache'), [phrase('redis')])).toBe(false);
    expect(says(searchable('catalogue'), [phrase('log')])).toBe(false);
  });
});

describe('flows', () => {
  const graphOf = (links: readonly [string, string][], kinds: Record<string, string>) => {
    const s = sketch();
    const ids = new Map(
      Object.entries(kinds).map(([name, kind], i) => [name, s.box(i * 300, 0, name, { kind })]),
    );
    for (const [from, to] of links) s.arrow(ids.get(from)!, ids.get(to)!);
    return buildReview(s.board()).input.graph;
  };
  const path = ['client_web', 'service', 'cache', 'db_sql|db_key_value'];
  const kinds = { web: 'client_web', gate: 'api_gateway', api: 'service', hot: 'cache', rows: 'db_sql' };

  it('is met along a path, whatever else it passes through', () => {
    const graph = graphOf(
      [
        ['web', 'gate'],
        ['gate', 'api'],
        ['api', 'hot'],
        ['hot', 'rows'],
      ],
      kinds,
    );
    expect(matchFlow(path, graph)).toMatchObject({ value: 1 });
    expect(matchFlow(path, graph).targets).toHaveLength(4);
  });

  it('is partial when hops are missing, and nothing against the arrows', () => {
    expect(
      matchFlow(
        path,
        graphOf(
          [
            ['web', 'api'],
            ['api', 'rows'],
          ],
          kinds,
        ),
      ).value,
    ).toBe(0.5);
    expect(
      matchFlow(
        path,
        graphOf(
          [
            ['api', 'web'],
            ['rows', 'hot'],
          ],
          kinds,
        ),
      ).value,
    ).toBe(0);
  });

  it('ends on a board that goes in circles', () => {
    const graph = graphOf(
      [
        ['web', 'api'],
        ['api', 'web'],
        ['api', 'hot'],
        ['hot', 'api'],
        ['hot', 'rows'],
      ],
      kinds,
    );
    expect(matchFlow(path, graph).value).toBe(1);
  });
});

describe('the built-in check', () => {
  it('is a valid list of expected parts in the test', () => {
    expect(problemChecksSchema.safeParse(LINKS).error).toBeUndefined();
  });

  it('scores a full design high and a thin one low, with a list or without', () => {
    for (const checks of [LINKS, undefined]) {
      expect(reviewed(goodBoard(), checks).scores.overall).toBeGreaterThanOrEqual(60);
      expect(reviewed(thinBoard(), checks).scores.overall).toBeLessThanOrEqual(40);
    }
  });

  it('scores a list on the design, and not on how tidy the board is', () => {
    const tidy = goodBoard();
    const s = sketch();
    s.box(0, 600, 'misc');
    const rough = {
      ...tidy,
      // No words on any arrow, and a box left joined to nothing.
      elements: [
        ...tidy.elements.filter(
          (element) => !(element.type === 'text' && /HTTP|by key|miss/.test(element.text)),
        ),
        // Ids of its own: each sketch counts from the same start.
        ...s.board().elements.map((element) => ({
          ...element,
          id: `${element.id}x`,
          ...(element.type === 'text' && element.containerId
            ? { containerId: `${element.containerId}x` }
            : {}),
        })),
      ],
    };
    expect(reviewed(rough, LINKS).scores).toEqual(reviewed(tidy, LINKS).scores);
    const hld = stepOf(reviewed(rough, LINKS), 'high_level_design');
    const tip = hld.suggestions.find((one) => one.title === 'Every part connected')!;
    expect(tip.priority).toBe(3);
    expect(hld.gaps.map((gap) => gap.title).join()).not.toContain('every part connected');
  });

  it('marks a neat board of the wrong parts far below one of the right parts', () => {
    const s = sketch();
    const client = s.box(0, 0, 'Web client', { kind: 'client_web' });
    const cdn = s.box(300, 0, 'CDN', { kind: 'cdn', replicas: 2 });
    const worker = s.box(600, 0, 'Report worker', { kind: 'worker', replicas: 2 });
    const queue = s.box(900, 0, 'Job queue', { kind: 'queue', replicas: 2 });
    const warehouse = s.box(1200, 0, 'Warehouse', { kind: 'data_warehouse', replicas: 2 });
    s.arrow(client, cdn, { said: 'HTTPS' });
    s.arrow(cdn, worker, { said: 'HTTP' });
    s.arrow(worker, queue, { said: 'publish' });
    s.arrow(queue, warehouse, { said: 'load' });
    const hld = (board: BoardData) => reviewed(board, LINKS).scores.steps.high_level_design!;
    expect(hld(s.board())).toBeLessThan(1.5);
    expect(hld(goodBoard())).toBeGreaterThan(3);
  });

  it('gives the same result every time', () => {
    const board = goodBoard();
    const { input } = buildReview(board);
    expect(JSON.stringify(runCheck(input, LINKS))).toBe(JSON.stringify(runCheck(input, LINKS)));
  });

  it('writes one event for each step asked for, and the whole', () => {
    const record = reviewed(goodBoard(), LINKS, { stepIds: ['api', 'deep_dives'] });
    expect(record.events.map((event) => event.t)).toEqual([
      'meta',
      'step',
      'step',
      'cross',
      'overall',
      'end',
    ]);
    expect(stepEvents(record.events).map((event) => event.stepId)).toEqual(['api', 'deep_dives']);
    expect(eventOf(record.events, 'meta')).toMatchObject({ confidence: 'low' });
  });

  it('works with every framework', () => {
    for (const framework of FRAMEWORKS) {
      const board = goodBoard();
      const record = reviewed({ ...board, meta: { ...board.meta, frameworkId: framework.id } }, LINKS);
      expect(stepEvents(record.events).map((event) => event.stepId)).toEqual(
        framework.steps.map((s) => s.id),
      );
    }
  });

  it('marks a step with nothing in it as not yet covered, and still says what to add', () => {
    const record = reviewed(thinBoard(), LINKS);
    const api = stepOf(record, 'api');
    expect(api.coverage).toBe('none');
    expect(api.criteria.every((criterion) => criterion.score === 0)).toBe(true);
    expect(api.gaps.map((gap) => gap.title)).toEqual(['Nothing here yet']);
    expect(api.suggestions[0]!.how).toContain('creating');
  });

  it('points at what it saw, with ids that are on the board', () => {
    const record = reviewed(goodBoard(), LINKS);
    const targets = stepEvents(record.events).flatMap((event) =>
      [...event.didWell, ...event.gaps, ...event.suggestions].flatMap((item) => item.targets ?? []),
    );
    expect(targets.length).toBeGreaterThan(0);
    for (const target of targets) expect(record.ids).toHaveProperty(target);
  });

  it('counts a part that is only written down as half there', () => {
    const s = sketch();
    s.box(0, 0, 'Server', { kind: 'service' });
    const board = s.board({}, { high_level_design: { summary: 'A cache sits in front.', decisions: [] } });
    const hld = stepOf(reviewed(board, LINKS), 'high_level_design');
    expect(hld.criteria[0]!.evidence).toContain('Partly seen: a cache.');
    const { input } = buildReview(board);
    const units = corpusOf(input, frameworkOf(input.framework.id));
    expect(matchComponent(['cache'], input.graph, [...units.board, ...units.notes])).toMatchObject({
      value: 0.5,
      notesOnly: true,
    });
  });

  it('does not take a drawn component for writing about another step', () => {
    const s = sketch();
    s.box(0, 0, 'Web client', { kind: 'client_web', step: 'requirements' });
    s.box(300, 0, 'Server', { kind: 'service', step: 'requirements' });
    const record = reviewed(s.board());
    expect(stepOf(record, 'requirements').coverage).toBe('none');
    expect(stepOf(record, 'high_level_design').coverage).toBe('partial');
  });

  it('asks for more deep dives of a senior than of a junior', () => {
    const board = goodBoard();
    const [first] = board.notes.deep_dives!.topics;
    const one = { ...board, notes: { ...board.notes, deep_dives: { topics: [first!] } } };
    const score = (level: 'junior' | 'senior') => reviewed(one, LINKS, { level }).scores.steps.deep_dives!;
    expect(score('junior')).toBeGreaterThan(score('senior'));
  });

  it('keeps quick on a very large board', () => {
    const s = sketch();
    const nodes = Array.from({ length: 400 }, (_, i) =>
      s.box((i % 20) * 200, Math.floor(i / 20) * 120, `Service ${i}`, { kind: 'service' }),
    );
    for (let i = 1; i < nodes.length; i++) s.arrow(nodes[i - 1]!, nodes[i]!);
    const long = 'word '.repeat(2000);
    const { input } = buildReview(
      s.board({}, { data_flow: { steps: Array.from({ length: 200 }, () => long) } }),
    );
    const started = performance.now();
    runCheck(input, LINKS);
    // Far under the two seconds allowed, with room for a slow machine.
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe('notes filled in part', () => {
  it('are read whichever parts are left empty', () => {
    const empty = { functional: [], nonFunctional: [], outOfScope: [], assumptions: [], clarifyingQs: [] };
    const board = sketch().board(
      {},
      {
        requirements: { ...empty, functional: ['one'] },
        core_entities: { entities: [] },
        api: { endpoints: [], auth: 'Token' },
        high_level_design: { summary: 'Something', decisions: [] },
        deep_dives: { topics: [], wrapUp: { monitoring: 'Alerts' } },
      },
    );
    const s = sketch();
    s.box(0, 0, 'Server');
    expect(() => reviewed({ ...board, elements: s.board().elements }, LINKS)).not.toThrow();
  });
});

describe('explanations written on the board', () => {
  const HOT = 'because one server cannot take it, but the copies can be stale';
  const corpus = (s: ReturnType<typeof sketch>) => {
    const { input } = buildReview(s.board());
    return corpusOf(input, frameworkOf(input.framework.id));
  };
  /** Words lying over the box at the top left, which puts them on it. */
  const over = (s: ReturnType<typeof sketch>) => s.text(80 - HOT.length * 4.5, 30, HOT);
  const of = (s: ReturnType<typeof sketch>, text: string) =>
    corpus(s).board.find((unit) => unit.text === text)!;

  it('are read with the part they are on, which they need not name', () => {
    const s = sketch();
    s.box(0, 0, 'Hot key cache', { kind: 'cache' });
    over(s);
    expect(of(s, HOT).about).toBe('Hot key cache');
    expect(of(s, 'Hot key cache').passage!.text).toBe(`Hot key cache. ${HOT}`);
    expect(meaningUnits(corpus(s)).map((unit) => unit.text)).toContain(`Hot key cache: ${HOT}`);
  });

  it('are read with the deep-dive frame they stand in', () => {
    const s = sketch();
    s.frame(0, 0, 900, 700, 'Hot links', { step: 'deep_dives' });
    s.box(20, 20, 'Redis', { kind: 'cache' });
    s.text(20, 500, HOT);
    expect(of(s, 'Redis').passage!.text).toContain(HOT);
    expect(of(s, HOT).about).toBe('Hot links');
  });

  it('earn the explanation of a deep dive that only the part names, with no step chosen', () => {
    const deep = (written: boolean) => {
      const s = sketch();
      s.box(0, 0, 'Hot key cache', { kind: 'cache' });
      if (written) over(s);
      const record = reviewed(s.board(), LINKS, { level: 'senior' });
      const step = stepOf(record, 'deep_dives');
      return {
        coverage: step.coverage,
        asked: step.suggestions.filter((one) => one.title === 'Hot links').map((one) => one.why),
      };
    };
    expect(deep(false)).toEqual({
      coverage: 'none',
      asked: [expect.stringContaining('not fully explained')],
    });
    expect(deep(true)).toEqual({ coverage: 'partial', asked: [] });
  });
});
