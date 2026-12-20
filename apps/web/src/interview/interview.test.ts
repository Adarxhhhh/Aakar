/** The framework and problem files, and the rules that read them (sections 6 and 7). */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { newMeta } from '../files/board.ts';
import {
  BRIEF_WORDS,
  filterProblems,
  firstSentence,
  matchProblem,
  problemSchema,
  readProblems,
} from './problems.ts';
import { frameworkOf, frameworkSchema, FRAMEWORKS, stepOf } from './frameworks.ts';
import { budget, clock, leaveStep, pause, reopened, spent, start, stateOf, total } from './timer.ts';

/** Every file in a folder of data, so that a new one is checked without anything being added here. */
const files = (folder: string): [string, unknown][] => {
  const url = new URL(`../data/${folder}/`, import.meta.url);
  return readdirSync(url).map((name) => [name, JSON.parse(readFileSync(new URL(name, url), 'utf8'))]);
};
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

describe('framework files', () => {
  it.each(files('frameworks'))(
    '%s holds to the schema, and its shares and weights sum to 1',
    (name, data) => {
      const framework = frameworkSchema.parse(data);
      expect(name).toBe(`${framework.id}.json`);
      expect(sum(framework.steps.map((step) => step.timeShare))).toBeCloseTo(1, 6);
      for (const step of framework.steps) {
        expect(sum(step.criteria.map((criterion) => criterion.weight))).toBeCloseTo(1, 6);
      }
    },
  );

  it('ships the three of the specification, with its steps and shares', () => {
    expect(FRAMEWORKS.map(({ id }) => id)).toEqual(['standard-v1', 'classic-4', 'radio']);
    expect(FRAMEWORKS[0]!.steps.map((step) => [step.id, step.timeShare])).toEqual([
      ['requirements', 0.12],
      ['core_entities', 0.05],
      ['api', 0.12],
      ['data_flow', 0.08],
      ['high_level_design', 0.28],
      ['deep_dives', 0.35],
    ]);
    expect(FRAMEWORKS[0]!.steps[0]!.criteria.map(({ id }) => id)).toEqual([
      'functional_scope',
      'nonfunctional_quantified',
      'estimation_used',
      'clarification_and_scope',
    ]);
  });

  it('falls back to the usual framework and the first step', () => {
    expect(frameworkOf('nothing').id).toBe('standard-v1');
    expect(stepOf(frameworkOf('radio'), 'api').id).toBe('requirements');
  });
});

describe('problem files', () => {
  const problems = readProblems(Object.fromEntries(files('problems')));

  it.each(files('problems'))('%s holds to the schema, briefly', (name, data) => {
    const problem = problemSchema.parse(data);
    expect(name).toBe(`${problem.id}.json`);
    const { whatItIs, keyActions, scaleNotes, askTheInterviewer } = problem.brief;
    for (const field of [whatItIs, ...[keyActions, scaleNotes, askTheInterviewer].map((l) => l.join(' '))]) {
      expect(field.split(/\s+/).length).toBeLessThanOrEqual(BRIEF_WORDS);
    }
  });

  it('knows a name however it is typed, and suggests where it does not', () => {
    for (const typed of ['Bitly', '  bitly ', 'URL Shortener', 'tiny-url']) {
      expect(matchProblem(typed.replace('tiny-url', 'TinyURL'), problems)).toMatchObject({ kind: 'exact' });
    }
    expect(matchProblem('url shortner', problems)).toMatchObject({ kind: 'close', problem: { id: 'bitly' } });
    expect(matchProblem('a queue for print jobs', problems).kind).toBe('none');
    expect(matchProblem('', problems).kind).toBe('none');
  });

  it('searches titles, other names and tags, and filters', () => {
    expect(filterProblems(problems, { query: 'short' }).map(({ id }) => id)).toContain('bitly');
    expect(filterProblems(problems, { tag: 'caching' }).map(({ id }) => id)).toContain('bitly');
    expect(filterProblems(problems, { difficulty: 'hard' }).map(({ id }) => id)).not.toContain('bitly');
  });

  it('leaves out a broken file and keeps the rest', () => {
    const silent = console.error;
    console.error = () => undefined;
    expect(readProblems({ bad: { id: 'x' }, ...Object.fromEntries(files('problems')) })).toHaveLength(
      problems.length,
    );
    console.error = silent;
  });

  it('takes the first sentence', () => {
    expect(firstSentence('One thing. Another.')).toBe('One thing.');
    expect(firstSentence('No stop here')).toBe('No stop here');
  });
});

describe('the session clock', () => {
  const timer = { ...newMeta('t').timer, durationMin: 10 };

  it('counts to the step being worked on, across pauses and changes of step', () => {
    let now = start(timer, 1000);
    expect(spent(now, 'api', 'api', 31_000)).toBe(30);
    now = leaveStep(now, 'api', 31_000);
    now = pause(now, 'data_flow', 41_000);
    expect(now).toMatchObject({ startedAt: null, pausedAt: 41_000 });
    expect(now.elapsedByStepSec).toEqual({ api: 30, data_flow: 10 });
    expect(total(now, 999_000)).toBe(40);
    // Starting twice, or pausing twice, changes nothing.
    expect(pause(now, 'api', 50_000)).toBe(now);
    const running = start(now, 50_000);
    expect(start(running, 60_000)).toBe(running);
  });

  it('gives each step its share, and none to an untimed session', () => {
    const [requirements] = FRAMEWORKS[0]!.steps;
    expect(budget(timer, requirements!)).toBeCloseTo(72);
    expect(budget({ ...timer, durationMin: null }, requirements!)).toBeNull();
  });

  it('goes on after a reload, but not after having been left for longer than a session', () => {
    const running = start(timer, 0);
    expect(reopened(running, 5 * 60_000)).toBe(running);
    expect(reopened(running, 11 * 60_000)).toMatchObject({ startedAt: null, elapsedByStepSec: {} });
    const untimed = start({ ...timer, durationMin: null }, 0);
    expect(reopened(untimed, 3 * 3_600_000)).toBe(untimed);
    expect(reopened(untimed, 5 * 3_600_000).startedAt).toBeNull();
  });

  it('says where a step has got to', () => {
    const meta = { ...newMeta('t'), activeStepId: 'api' };
    expect(stateOf(meta, 'api', 0)).toBe('notStarted');
    expect(stateOf({ ...meta, timer: start(meta.timer, 0) }, 'api', 5000)).toBe('inProgress');
    expect(stateOf({ ...meta, doneSteps: ['api'] }, 'api', 0)).toBe('done');
  });

  it('writes time over with a plus', () => {
    expect(clock(2700)).toBe('45:00');
    expect(clock(61.9)).toBe('1:01');
    expect(clock(-5)).toBe('+0:05');
    expect(clock(-0.4)).toBe('0:00');
  });
});
