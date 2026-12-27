/** The local model's own judgement: what it is asked, what is taken from the reply, and what happens when it fails. */
import { describe, expect, it } from 'vitest';
import { goodBoard, thinBoard } from '../check/testing.ts';
import { recordOf } from '../review/build.ts';
import { stepEvents } from '../review/events.ts';
import { buildReview, type Review } from '../serialize/reviewInput.ts';
import { sketch } from '../serialize/testing.ts';
import { judge, judgedEvents } from './judge.ts';
import { MOST_CHARS, hasContent, judgeAsk } from './prompt.ts';
import { firstObject, readJudgement, stripThinking } from './reply.ts';
import type { Ask, Generator } from './route.ts';

const reviewOf = (board = goodBoard()): Review => buildReview(board, { now: 1 });

/** A model that says what it is told to, and keeps what it was asked. */
export function model(
  say: (ask: Ask, call: number) => string | Promise<string>,
): Generator & { asked: Ask[] } {
  const asked: Ask[] = [];
  return {
    label: 'Test model',
    asked,
    async generate(ask) {
      asked.push(ask);
      return say(ask, asked.length);
    },
    close() {},
  };
}

/** A judgement of whichever step it was asked, scoring each criterion in its question. */
const judging =
  (score = 3, extra: object = {}) =>
  (ask: Ask) =>
    JSON.stringify({
      coverage: 'partial',
      summary: 'A judgement of the step.',
      criteria: Object.fromEntries(
        [...ask.user.matchAll(/^- (c\d+) "/gm)].map((one) => [
          one[1],
          { score, evidence: 'Because of the board.' },
        ]),
      ),
      didWell: [{ text: 'A good part.', targets: [] }],
      gaps: [{ severity: 'major', title: 'A gap', detail: 'Why it matters.', targets: ['n999'] }],
      suggestions: [{ priority: 1, kind: 'add', title: 'Add one', why: 'Why.', how: 'How.', targets: [] }],
      followUp: 'What happens at ten times the traffic?',
      ...extra,
    });

const signal = () => new AbortController().signal;

describe('reading a reply', () => {
  it('takes thinking out, and finds the object inside a fence and words', () => {
    const text = '<think>hmm {"a":1}</think>\nHere:\n```json\n{"summary":"Good."}\n```';
    expect(stripThinking(text)).not.toContain('hmm');
    expect(firstObject(text)).toEqual({ summary: 'Good.' });
  });

  it('takes out a thought that was never closed, and a closing tag with no opening', () => {
    expect(stripThinking('<think>still thinking')).toBe('');
    expect(stripThinking('thinking aloud</think>{"a":1}')).toBe('{"a":1}');
  });

  it('wants the criteria scored: a reply with too few is refused, and a long one is cut', () => {
    const wanted = ['a', 'b', 'c'];
    const some = (n: number, summary = 'Fine.') =>
      JSON.stringify({
        summary,
        criteria: Object.fromEntries(
          wanted.slice(0, n).map((_, i) => [`c${i + 1}`, { score: 2, evidence: 'x' }]),
        ),
      });
    expect(readJudgement(some(0), wanted)).toBeNull();
    expect(readJudgement(some(1), wanted)).toBeNull();
    expect(readJudgement(some(2), wanted)?.criteria.length).toBe(2);
    expect(readJudgement('nothing here', wanted)).toBeNull();
    expect(readJudgement(some(3, 'x'.repeat(5000)), wanted)!.summary.length).toBeLessThanOrEqual(700);
  });
});

describe('the criteria in a reply', () => {
  const wanted = ['coverage_of_needs', 'fit', 'simplicity'];

  it('are read from an object keyed c1, c2, and from a list with either a key or the criterion id', () => {
    const keyed = JSON.stringify({
      criteria: { c1: { score: 4, evidence: 'a' }, c2: { score: 1, evidence: 'b' } },
    });
    const listed = JSON.stringify({
      criteria: [
        { id: 'c1', score: 4, evidence: 'a' },
        { id: 'fit', score: 1, evidence: 'b' },
      ],
    });
    for (const text of [keyed, listed]) {
      const read = readJudgement(text, wanted)!;
      expect(read.criteria.map((one) => [one.id, one.score])).toEqual([
        ['coverage_of_needs', 4],
        ['fit', 1],
      ]);
    }
  });

  it('are dropped when they are named for a part of the board, as a small model sometimes does', () => {
    const text = JSON.stringify({
      criteria: [
        { id: 'n1', score: 4, evidence: 'a' },
        { id: 'db_sql', score: 2, evidence: 'b' },
      ],
    });
    expect(readJudgement(text, wanted)).toBeNull();
  });

  it('are held by the schema to the keys c1 to c10, the same schema for every step, and the reply gets what is left of the window', () => {
    const first = judgeAsk(reviewOf().input, 'high_level_design');
    const second = judgeAsk(reviewOf().input, 'data_flow');
    expect(first.schema).toBe(second.schema);
    expect(first.schema.properties.criteria.items.properties.id.enum).toEqual(
      Array.from({ length: 10 }, (_, i) => `c${i + 1}`),
    );
    expect(first.user).toContain('- c1 "');
    expect(first.maxTokens).toBeGreaterThanOrEqual(700);
    expect(first.maxTokens).toBeLessThanOrEqual(1800);
  });

  it('count once when a key is repeated', () => {
    const text = JSON.stringify({
      criteria: [
        { id: 'c1', score: 4, evidence: 'a' },
        { id: 'c1', score: 0, evidence: 'b' },
        { id: 'c2', score: 2, evidence: 'c' },
      ],
    });
    expect(readJudgement(text, wanted)!.criteria.map((one) => one.score)).toEqual([4, 2]);
  });
});

describe('what the model is asked', () => {
  it('is one step with its criteria, the level and the board, and fits the window', () => {
    for (const board of [goodBoard(), thinBoard()]) {
      const { input } = reviewOf(board);
      for (const step of input.framework.steps) {
        if (!input.rubric[step.id]) continue;
        const ask = judgeAsk(input, step.id);
        expect(ask.system.length + ask.user.length).toBeLessThanOrEqual(MOST_CHARS);
        expect(ask.user).toContain(`Level: ${input.level}`);
        expect(ask.criteria.length).toBeGreaterThan(0);
        for (const [i] of ask.criteria.entries()) expect(ask.user).toContain(`- c${i + 1} "`);
        // No finding of the built-in check is in it.
        expect(ask.user).not.toMatch(/\bmissing\b.*\bM\d\b/);
      }
    }
  });

  it('fits even when the notes are very long', () => {
    const board = goodBoard();
    const { input } = reviewOf(board);
    const sections = input.notes as Record<string, unknown>;
    for (const step of input.framework.steps) sections[step.id] = ['word '.repeat(2000)];
    for (const step of input.framework.steps) {
      if (!input.rubric[step.id]) continue;
      const ask = judgeAsk(input, step.id);
      expect(ask.system.length + ask.user.length).toBeLessThanOrEqual(MOST_CHARS);
    }
  });
});

describe('explanations on the board', () => {
  const why = 'because reads far outnumber writes and a short delay is fine for them';

  it('reach the model whole, named for the part they are about', () => {
    const s = sketch();
    s.box(0, 0, 'Redis', { kind: 'cache', notes: 'Entries leave after a day' });
    const long = `${why} ${'and more '.repeat(3)}`;
    // Lying over the box, which puts the words on it.
    s.text(80 - long.length * 4.5, 30, long);
    for (let i = 0; i < 9; i++) s.text(i * 400, 600, `remark ${i}`);
    const { user } = judgeAsk(reviewOf(s.board()).input, 'high_level_design');
    expect(user).toMatch(/- a1 on n1 "Redis": because reads far outnumber writes .*and more and more/);
    expect(user).toContain('- n1 "Redis": Entries leave after a day');
    expect(user).toContain('remark 8');
    expect(user.endsWith('Judge this step. Write the JSON.')).toBe(true);
  });

  it('share the room between them, and say how many are left out', () => {
    const s = sketch();
    for (let i = 0; i < 80; i++) s.text(0, i * 200, `${why} ${i} `.repeat(6));
    const ask = judgeAsk(reviewOf(s.board()).input, 'high_level_design');
    expect(ask.system.length + ask.user.length).toBeLessThanOrEqual(MOST_CHARS);
    expect(ask.user).toMatch(/\(\d+ more not shown\)/);
  });
});

describe('judging a design', () => {
  it('asks about each step with something on it, and scores the steps with nothing on them nought', async () => {
    const { input, ids } = reviewOf(thinBoard());
    const test = model(judging());
    const got = await judge(input, ids, test, { signal: signal() });
    const withContent = input.framework.steps.filter((s) => input.rubric[s.id] && hasContent(input, s.id));
    expect(test.asked).toHaveLength(withContent.length);
    expect(got.written.sort()).toEqual(withContent.map((s) => s.id).sort());
    for (const id of got.empty) {
      const step = got.steps.find((one) => one.stepId === id)!;
      expect(step.coverage).toBe('none');
      expect(step.criteria.every((c) => c.score === 0)).toBe(true);
    }
  });

  it('asks nothing of a step with no notes on an empty board, and scores it nought', async () => {
    const { input, ids } = reviewOf();
    const bare = {
      ...input,
      graph: { ...input.graph, nodes: [], edges: [], annotations: [] },
      notes: {},
    } as typeof input;
    const test = model(judging());
    const got = await judge(bare, ids, test, { signal: signal() });
    expect(test.asked).toHaveLength(0);
    expect(got.written).toEqual([]);
    expect(got.empty.length).toBeGreaterThan(0);
    for (const step of got.steps) expect(step.criteria.every((c) => c.score === 0)).toBe(true);
  });

  it('drops an element the model made up, and keeps its other words', async () => {
    const { input, ids } = reviewOf();
    const got = await judge(input, ids, model(judging()), { signal: signal() });
    const written = got.steps.filter((s) => got.written.includes(s.stepId));
    expect(written.length).toBeGreaterThan(0);
    for (const step of written) {
      expect(step.summary).toBe('A judgement of the step.');
      for (const gap of step.gaps) expect(gap.targets ?? []).not.toContain('n999');
    }
  });

  it('adds the scores up from the criteria, and a better judgement scores higher', async () => {
    const review = reviewOf();
    const total = async (score: number) => {
      const judged = await judge(review.input, review.ids, model(judging(score)), { signal: signal() });
      const events = judgedEvents(judged, review.input, 'Test model');
      const record = await recordOf(review, events, {
        id: 'a',
        now: 1,
        engine: 'local',
        model: 'Test model',
      });
      return record.scores.overall;
    };
    expect(await total(4)).toBeGreaterThan(await total(1));
  });

  it('says whose judgement it is, first among the assumptions, and that it is not the built-in check', async () => {
    const review = reviewOf();
    const judged = await judge(review.input, review.ids, model(judging()), { signal: signal() });
    const meta = judgedEvents(judged, review.input, 'Qwen3.5 2B').find((event) => event.t === 'meta');
    expect(meta?.t === 'meta' && meta.assumptions[0]).toContain('Qwen3.5 2B');
    expect(meta?.t === 'meta' && meta.assumptions[0]).toContain('built-in');
  });

  it('words the overall summary for the model, not as a pasted reply', async () => {
    const review = reviewOf();
    const judged = await judge(review.input, review.ids, model(judging()), { signal: signal() });
    const overall = judgedEvents(judged, review.input, 'Qwen3.5 2B').find((event) => event.t === 'overall');
    expect(overall?.t === 'overall' && overall.summary).toContain('Qwen3.5 2B judged each step on its own');
    expect(overall?.t === 'overall' && overall.summary).toContain(`the ${judged.written.length} it judged`);
    expect(overall?.t === 'overall' && overall.summary).not.toContain('The reply');
  });

  it('asks again once with a reminder, and uses the second reply', async () => {
    const { input, ids } = reviewOf();
    const test = model((ask, call) => (call === 1 ? 'not json' : judging()(ask)));
    const got = await judge(input, ids, test, { signal: signal() });
    expect(got.written.length).toBeGreaterThan(0);
    expect(test.asked[1]!.user).toContain(test.asked[0]!.user);
    expect(test.asked[1]!.user.length).toBeGreaterThan(test.asked[0]!.user.length);
  });

  it('leaves a step out of the total, and says so, when it cannot be read twice', async () => {
    const review = reviewOf();
    const test = model((ask) =>
      ask.user.includes('Step: ') && /Step: [^.]*Requirements/i.test(ask.user) ? 'nope' : judging()(ask),
    );
    const judged = await judge(review.input, review.ids, test, { signal: signal() });
    expect(judged.kept.length).toBeGreaterThan(0);
    const events = judgedEvents(judged, review.input, 'Test model');
    const meta = events.find((event) => event.t === 'meta');
    expect(meta?.t === 'meta' && meta.assumptions.length).toBeGreaterThan(1);
    for (const id of judged.kept)
      expect(stepEvents(events).some((s) => s.stepId === id && s.coverage !== 'none')).toBe(false);
  });

  it('keeps a step out when the model throws, without stopping the others', async () => {
    const { input, ids } = reviewOf();
    const test = model((ask, call) => {
      if (call <= 2) throw new Error('the model fell over');
      return judging()(ask);
    });
    const got = await judge(input, ids, test, { signal: signal() });
    expect(got.kept).toHaveLength(1);
    expect(got.written.length).toBeGreaterThan(0);
  });

  it('reports each step as it is judged', async () => {
    const { input, ids } = reviewOf();
    const seen: number[] = [];
    const got = await judge(input, ids, model(judging()), {
      signal: signal(),
      onStep: (now) => seen.push(now.written.length),
    });
    expect(seen).toHaveLength(got.written.length + got.kept.length);
    expect(seen.at(-1)).toBe(got.written.length);
  });

  it('stops when cancelled', async () => {
    const { input, ids } = reviewOf();
    const stop = new AbortController();
    const run = judge(input, ids, model(judging()), { signal: stop.signal, onStep: () => stop.abort() });
    await expect(run).rejects.toThrow('cancelled');
  });

  it('waits while the tab is hidden before each question', async () => {
    const { input, ids } = reviewOf();
    let shown!: () => void;
    const hidden = new Promise<void>((resolve) => (shown = resolve));
    const test = model(judging());
    const run = judge(input, ids, test, { signal: signal(), visible: () => hidden });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(test.asked).toHaveLength(0);
    shown();
    await run;
    expect(test.asked.length).toBeGreaterThan(0);
  });

  it('carries on from an earlier run, after the model was loaded again', async () => {
    const { input, ids } = reviewOf();
    const first = await judge(input, ids, model(judging()), { signal: signal() });
    const second = model(judging());
    const partial = {
      ...first,
      steps: first.steps.filter((s) => s.stepId !== first.written[0]),
      written: first.written.slice(1),
    };
    const rest = await judge(input, ids, second, { signal: signal() }, partial);
    expect(second.asked).toHaveLength(1);
    expect(rest.written).toHaveLength(first.written.length);
  });
});

describe('a step that takes too long', () => {
  /** A model that never answers the step with `Requirements` in it, and says whether it was told to stop. */
  const stuck = (told: { stopped: number }) =>
    model((ask) =>
      /Step: [^.]*Requirements/i.test(ask.user)
        ? new Promise<string>(() => ask.signal.addEventListener('abort', () => told.stopped++))
        : judging()(ask),
    );

  it('is given up on, left out of the total and said so, while the other steps are still judged', async () => {
    const review = reviewOf();
    const told = { stopped: 0 };
    const test = stuck(told);
    const judged = await judge(review.input, review.ids, test, { signal: signal(), stepSeconds: 0.05 });
    expect(judged.kept).toHaveLength(1);
    expect(judged.written.length).toBeGreaterThan(0);
    expect(told.stopped).toBe(1);
    const meta = judgedEvents(judged, review.input, 'Test model').find((event) => event.t === 'meta');
    expect(meta?.t === 'meta' && meta.assumptions.at(-1)).toMatch(/could not judge these steps/);
  });

  it('is asked once, not twice: a model that has stalled would only be waited for again', async () => {
    const review = reviewOf();
    const test = stuck({ stopped: 0 });
    const judged = await judge(review.input, review.ids, test, { signal: signal(), stepSeconds: 0.05 });
    const stuckAsks = test.asked.filter((ask) => /Step: [^.]*Requirements/i.test(ask.user));
    expect(stuckAsks).toHaveLength(1);
    expect(judged.kept).toHaveLength(1);
  });

  it('does not hold up a model that answers in time', async () => {
    const review = reviewOf();
    const judged = await judge(review.input, review.ids, model(judging()), {
      signal: signal(),
      stepSeconds: 5,
    });
    expect(judged.kept).toEqual([]);
  });

  it('is told apart from a cancel: stopping the run is not waited for, even by a model that ignores it', async () => {
    const review = reviewOf();
    const stop = new AbortController();
    const run = judge(
      review.input,
      review.ids,
      model(() => new Promise<string>(() => {})),
      {
        signal: stop.signal,
        stepSeconds: 60,
      },
    );
    setTimeout(() => stop.abort(), 20);
    await expect(run).rejects.toThrow('cancelled');
  });

  it('waits for the time of one step to run out, not for what a stalled model might say later', async () => {
    const review = reviewOf();
    let late!: (text: string) => void;
    const test = model(
      (ask) =>
        new Promise<string>((resolve) => {
          if (/Step: [^.]*Requirements/i.test(ask.user)) late = resolve;
          else resolve(judging()(ask));
        }),
    );
    const judged = await judge(review.input, review.ids, test, { signal: signal(), stepSeconds: 0.05 });
    // The reply that comes after the time was up changes nothing.
    late(judging()(test.asked[0]!));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(judged.kept).toHaveLength(1);
  });
});
