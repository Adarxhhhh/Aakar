import { describe, expect, it } from 'vitest';
import { goodBoard } from '../check/testing.ts';
import { frameworkOf } from '../interview/frameworks.ts';
import { stepEvents } from '../review/events.ts';
import { manualEvents } from '../review/manual.ts';
import { makeRecord } from '../review/record.ts';
import { buildReview } from '../serialize/reviewInput.ts';
import { readReply, scanObjects } from './parse.ts';
import { buildPrompt, buildStepPrompts, promptTokens, repairRequest } from './prompt.ts';

const review = buildReview(goodBoard(), { now: 0 });
const { input, ids } = review;
const stepIds = Object.keys(input.rubric);

/** A step as a chat would write it. */
function step(stepId: string, extra: Record<string, unknown> = {}) {
  return {
    t: 'step',
    stepId,
    coverage: 'partial',
    summary: 'Fine.',
    criteria: (input.rubric[stepId]?.criteria ?? [{ id: 'coverage' }]).map(({ id }) => ({
      id,
      score: 3,
      evidence: 'seen',
    })),
    didWell: [{ text: 'A good thing', targets: ['n1'] }],
    gaps: [],
    suggestions: [
      { id: 'x', priority: 1, kind: 'add', title: 'Add a cache', why: 'Speed', how: 'Put it in front' },
    ],
    followUps: [],
    ...extra,
  };
}
const reply = (events: unknown[]) => `\`\`\`json\n${JSON.stringify({ events }, null, 2)}\n\`\`\``;

describe('the prompt', () => {
  it('fills every blank, keeps the board out of the instructions and holds the exact schema', () => {
    const text = buildPrompt(input);
    expect(text).not.toMatch(/\{\{\w+\}\}/);
    expect(text).toContain('TONE: Balanced');
    expect(text).toContain('suggestions 5');
    expect(text).toContain('"t": "step"');
    expect(text).toContain(`Evaluate these steps in this order: ${stepIds.join(', ')}.`);
    expect(text.indexOf('</review_input>')).toBeGreaterThan(text.indexOf('HOW TO READ THE INPUT'));
  });

  it('changes with the tone and the depth, and says nothing of the other tones', () => {
    const text = buildPrompt(input, { tone: 'bar-raiser', depth: 'concise' });
    expect(text).toContain('Bar-raiser: direct and rigorous');
    expect(text).not.toContain('Supportive: lead');
    expect(text).toContain('suggestions 3');
  });

  it('is not changed by what the candidate wrote, even if it looks like a blank', () => {
    const tricky = { ...input, problem: { ...input.problem, summary: 'Use {{level}} and {{tone}}' } };
    expect(buildPrompt(tricky)).toContain('Use {{level}} and {{tone}}');
  });

  it('makes one prompt for each step, each with only that step to judge', () => {
    const prompts = buildStepPrompts(input);
    expect(prompts.map((one) => one.stepId)).toEqual(stepIds);
    const [first] = prompts;
    const json = first!.prompt.slice(
      first!.prompt.indexOf('<review_input>\n') + 15,
      first!.prompt.indexOf('\n</review_input>'),
    );
    expect(Object.keys((JSON.parse(json) as typeof input).rubric)).toEqual([first!.stepId]);
    expect(first!.prompt).toContain('exactly one "step" event');
    expect(first!.prompt).toContain(`Evaluate these steps in this order: ${first!.stepId}.`);
  });

  it('estimates the size, and words a repair request', () => {
    expect(promptTokens('x'.repeat(400))).toBe(100);
    expect(repairRequest(['It stops early.', 'No steps.'])).toContain('Problems: It stops early. No steps.');
  });
});

describe('reading a reply', () => {
  it('finds objects whatever surrounds them, and is not fooled by braces in strings', () => {
    const text = 'Sure! ```json\n{"a": "}{ \\" }", "b": {"c": 1}}\n``` and also {"d": 2} thanks';
    expect(scanObjects(text)).toEqual({
      objects: [{ a: '}{ " }', b: { c: 1 } }, { d: 2 }],
      unreadable: 0,
      cut: false,
    });
  });

  it('notices what is cut off and what is not JSON', () => {
    expect(scanObjects('{"a": [1, 2').cut).toBe(true);
    expect(scanObjects('{nope} {"a": 1}')).toMatchObject({ objects: [{ a: 1 }], unreadable: 1, cut: false });
  });

  it('reads a whole reply in a fence, with its steps in the order they came', () => {
    const read = readReply(reply(stepIds.map((id) => step(id))), input, ids);
    expect(read.problems).toEqual([]);
    expect(read.found).toEqual(stepIds);
    expect(read.missing).toEqual([]);
  });

  it('reads events given one to a line, and pretty-printed', () => {
    const lines = stepIds.map((id) => JSON.stringify(step(id))).join('\n');
    expect(readReply(lines, input, ids).found).toEqual(stepIds);
    expect(
      readReply(stepIds.map((id) => JSON.stringify(step(id), null, 4)).join('\n\n'), input, ids).found,
    ).toEqual(stepIds);
  });

  it('joins a reply that came in two parts', () => {
    const whole = reply(stepIds.map((id) => step(id)));
    const at = Math.floor(whole.length / 2);
    const first = readReply(whole.slice(0, at), input, ids);
    expect(first.problems.join(' ')).toContain('stops partway');
    expect(first.found.length).toBeLessThan(stepIds.length);
    const joined = readReply(whole.slice(0, at) + whole.slice(at), input, ids);
    expect(joined.problems).toEqual([]);
    expect(joined.found).toEqual(stepIds);
  });

  it('says which steps are missing, and for no JSON at all', () => {
    const some = readReply(reply([step(stepIds[0]!)]), input, ids);
    expect(some.missing).toEqual(stepIds.slice(1));
    expect(some.problems.join(' ')).toContain('There is no feedback for');
    expect(readReply('I could not do that, sorry.', input, ids).problems).toEqual([
      'No JSON was found in the reply.',
    ]);
    expect(readReply('   ', input, ids)).toMatchObject({ empty: true, problems: [] });
  });

  it('drops a step with no scores, steps nobody asked for and targets that are not on the board', () => {
    const read = readReply(
      reply([
        step(stepIds[0]!, { criteria: [] }),
        step('made_up'),
        step(stepIds[1]!, { didWell: [{ text: 'x', targets: ['n1', 'n999'] }] }),
      ]),
      input,
      ids,
    );
    expect(read.found).toEqual([stepIds[1]]);
    expect(read.problems.join(' ')).toContain('without any scores');
    expect(stepEvents(read.events)[0]!.didWell[0]!.targets).toEqual(['n1']);
  });

  it('never lets what it reads set a score or run code', () => {
    const read = readReply(
      reply([{ ...step(stepIds[0]!), score: 4, overall: 100, summary: '<img src=x onerror=alert(1)>' }]),
      input,
      ids,
    );
    const [one] = stepEvents(read.events);
    expect(one).not.toHaveProperty('score');
    expect(one!.summary).toContain('<img');
  });
});

describe('a review from a pasted reply', () => {
  const made = (events: unknown[]) => {
    const read = readReply(reply(events), input, ids);
    return makeRecord({
      id: 'r1',
      createdAt: 1,
      engine: 'manual',
      inputHash: 'h',
      ids,
      input,
      events: manualEvents(read.events, input),
    });
  };

  it('adds what the reply left out, in order, and works out the scores itself', () => {
    const record = made(stepIds.map((id) => step(id)));
    expect(record.events.map((event) => event.t)).toEqual([
      'meta',
      ...stepIds.map(() => 'step'),
      'cross',
      'overall',
      'end',
    ]);
    expect(record.events[0]).toMatchObject({ confidence: 'medium' });
    const framework = frameworkOf(input.framework.id);
    expect(Object.keys(record.scores.steps)).toEqual(
      framework.steps.map((one) => one.id).filter((id) => stepIds.includes(id)),
    );
    expect(record.scores.overall).toBe(75);
  });

  it('counts only the steps that were answered', () => {
    const record = made([step(stepIds[0]!)]);
    expect(Object.keys(record.scores.steps)).toEqual([stepIds[0]]);
    expect(record.scores.overall).toBe(75);
    const overall = record.events.find((event) => event.t === 'overall');
    expect(overall).toMatchObject({ priorities: [{ stepId: stepIds[0], title: 'Add a cache' }] });
  });
});
