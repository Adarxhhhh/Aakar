import { describe, expect, it } from 'vitest';
import { LINKS, goodBoard } from '../check/testing.ts';
import { runCheck } from '../check/builtin.ts';
import { readAakar, writeAakar } from '../files/aakar.ts';
import { buildReview } from '../serialize/reviewInput.ts';
import { recordOf } from './build.ts';
import { cleanEvents, eventOf, stepEvents, type EventContext } from './events.ts';
import { readRecord } from './record.ts';
import { readiness, scoresOf, statusOf, stepScore } from './score.ts';
import { selfEvents } from './self.ts';

const context: EventContext = {
  steps: new Map([['api', ['coverage', 'safety']]]),
  ids: new Set(['n1', 'e1']),
};

describe('events', () => {
  it('drops targets that are not on the board', () => {
    const [step] = stepEvents(
      cleanEvents(
        [
          {
            t: 'step',
            stepId: 'api',
            coverage: 'partial',
            gaps: [{ severity: 'major', title: 'a', detail: 'b', targets: ['n1', 'n9', 'n1'] }],
            suggestions: [{ title: 's', targets: ['zz'] }],
          },
        ],
        context,
      ),
    );
    expect(step!.gaps[0]!.targets).toEqual(['n1']);
    expect(step!.suggestions[0]).not.toHaveProperty('targets');
  });

  it('cuts to size, keeps scores in range and names the findings itself', () => {
    const [step] = stepEvents(
      cleanEvents(
        [
          {
            t: 'step',
            stepId: 'api',
            coverage: 'everything',
            summary: 'x'.repeat(5000),
            invented: '<script>',
            criteria: [
              { id: 'coverage', score: 9, evidence: 'seen' },
              { id: 'made_up', score: 4 },
            ],
            gaps: Array.from({ length: 9 }, () => ({ id: 'same', title: 't', severity: 'huge' })),
          },
        ],
        context,
      ),
    );
    expect(step!.coverage).toBe('partial');
    expect(step!.summary).toHaveLength(1000);
    expect(step).not.toHaveProperty('invented');
    expect(step!.criteria).toEqual([
      { id: 'coverage', score: 4, evidence: 'seen' },
      { id: 'safety', score: 0, evidence: 'not evaluated' },
    ]);
    expect(step!.gaps.map((gap) => gap.id)).toEqual(['api.g1', 'api.g2', 'api.g3', 'api.g4']);
    expect(step!.gaps[0]!.severity).toBe('minor');
  });

  it('leaves out what cannot be read, repeats and steps not asked for', () => {
    const events = cleanEvents(
      ['text', null, { t: 'other' }, { t: 'step', stepId: 'hld' }, { t: 'end' }, { t: 'end' }],
      context,
    );
    expect(events).toEqual([{ t: 'end' }]);
  });
});

describe('scores', () => {
  const weights = [
    { id: 'a', weight: 0.75 },
    { id: 'b', weight: 0.25 },
  ];
  const event = (stepId: string, coverage: 'none' | 'full', score: number) => ({
    t: 'step' as const,
    stepId,
    coverage,
    summary: '',
    criteria: [
      { id: 'a', score, evidence: '' },
      { id: 'b', score, evidence: '' },
    ],
    didWell: [],
    gaps: [],
    suggestions: [],
    followUps: [],
  });

  it('weighs criteria within a step and steps by their time', () => {
    expect(stepScore([{ id: 'a', score: 4 }], weights)).toBe(3);
    const steps = [
      { id: 'one', timeShare: 0.75, criteria: weights },
      { id: 'two', timeShare: 0.25, criteria: weights },
    ];
    expect(scoresOf([event('one', 'full', 4), event('two', 'none', 0)], steps).overall).toBe(75);
  });

  it('does not count an optional step that was not attempted', () => {
    const steps = [
      { id: 'one', timeShare: 0.75, criteria: weights },
      { id: 'two', timeShare: 0.25, optional: true, criteria: weights },
    ];
    expect(scoresOf([event('one', 'full', 4), event('two', 'none', 0)], steps).overall).toBe(100);
  });

  it('names readiness and status', () => {
    expect([39, 40, 60, 80].map(readiness)).toEqual(['below', 'borderline', 'meets', 'strong']);
    expect([statusOf('none', 4), statusOf('partial', 1.9), statusOf('full', 2), statusOf('full', 3)]).toEqual(
      ['none', 'worth', 'solid', 'strong'],
    );
  });
});

async function made(engine: 'builtin' | 'self' = 'builtin') {
  const board = goodBoard();
  const review = buildReview(board);
  const events =
    engine === 'self'
      ? selfEvents(review.input, { requirements: { functional_scope: 4, nonfunctional_quantified: 1 } })
      : runCheck(review.input, LINKS);
  return { board, record: await recordOf(review, events, { id: engine, now: 5, engine }) };
}

describe('a kept review', () => {
  it('records what was submitted', async () => {
    const { record } = await made();
    expect(record.inputHash).toMatch(/^[0-9a-f]{64}$/);
    expect(record.input.graph.nodes).toHaveLength(5);
    expect(Object.keys(record.ids)).toContain('n1');
  });

  it('comes back from a board file as it went in, with its scores worked out again', async () => {
    const { board, record } = await made();
    const own = (await made('self')).record;
    const changed = { ...record, addressed: ['api.s1'], scores: { overall: 3, steps: {} } };
    const text = writeAakar({ ...board, reviews: [changed, own] }, new Date(0));
    const read = await readAakar(text);
    expect(read.reviews).toHaveLength(2);
    expect(read.reviews![0]!.id).toBe('builtin');
    expect(read.reviews![0]!.scores).toEqual(record.scores);
    expect(read.reviews![0]!.addressed).toEqual(['api.s1']);
    expect(read.reviews![0]!.events).toEqual(record.events);
    // Writing what was read gives the same text again.
    const once = writeAakar(read, new Date(0));
    expect(writeAakar(await readAakar(once), new Date(0))).toBe(once);
  });

  it('leaves a file without reviews as earlier versions know it', async () => {
    const { board } = await made();
    expect(JSON.parse(writeAakar(board, new Date(0)))).not.toHaveProperty('reviews');
  });

  it('is refused from a file when it is not wholly a review', async () => {
    const { board, record } = await made();
    const file = JSON.parse(writeAakar({ ...board, reviews: [record] }, new Date(0))) as Record<
      string,
      unknown[]
    >;
    for (const broken of [
      { ...record, engine: 'oracle' },
      { ...record, input: { ...record.input, graph: null } },
      { ...record, id: '../x' },
      { ...record, surprise: true },
    ]) {
      await expect(readAakar(JSON.stringify({ ...file, reviews: [broken] }))).rejects.toThrow('invalid');
    }
    expect(() => readRecord({})).toThrow();
  });
});

describe('self review', () => {
  it('scores the ratings like any other review', async () => {
    const { record } = await made('self');
    expect(record.engine).toBe('self');
    // 4 × 0.3 and 1 × 0.3, out of weights that sum to one.
    expect(record.scores.steps.requirements).toBeCloseTo(1.5);
    const [requirements, entities] = stepEvents(record.events);
    expect(requirements!.coverage).toBe('partial');
    expect(requirements!.criteria[2]).toMatchObject({ score: 0, evidence: 'Not rated.' });
    expect(entities!.coverage).toBe('none');
    expect(eventOf(record.events, 'overall')!.priorities[0]!.stepId).toBe('requirements');
  });
});
