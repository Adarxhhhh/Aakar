/** Written feedback from a local model: what it may and may not change, and what happens when it fails. */
import { describe, expect, it } from 'vitest';
import { runCheck } from '../check/builtin.ts';
import { LINKS, goodBoard, thinBoard } from '../check/testing.ts';
import fallback from '../data/check-messages.json';
import { recordOf } from '../review/build.ts';
import { stepEvents } from '../review/events.ts';
import { makeRecord, type ReviewRecord } from '../review/record.ts';
import { buildReview } from '../serialize/reviewInput.ts';
import { describeProduct, readBrief } from './brief.ts';
import { explain, labelled } from './explain.ts';
import { MOST_CHARS, stepAsk } from './prompt.ts';
import { firstObject, readStepReply, stripThinking } from './reply.ts';
import type { Ask, Generator } from './route.ts';

async function built(board = goodBoard()): Promise<ReviewRecord> {
  const made = buildReview(board, { now: 1 });
  return recordOf(made, runCheck(made.input, LINKS), { id: 'a', now: 1, engine: 'builtin' });
}

/** A model that says what it is told to, and keeps what it was asked. */
function model(say: (ask: Ask, call: number) => string | Promise<string>): Generator & { asked: Ask[] } {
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

const answer = (text = 'A warm summary.', extra = {}) =>
  JSON.stringify({
    summary: text,
    didWell: [],
    suggestions: [],
    followUp: 'What happens at ten times the traffic?',
    ...extra,
  });

const signal = () => new AbortController().signal;

describe('reading a reply', () => {
  it('takes thinking out, and finds the object inside a fence and words', () => {
    const text = '<think>hmm {"a":1}</think>\nHere:\n```json\n{"summary":"Good.","followUp":"Why?"}\n```';
    expect(stripThinking(text)).not.toContain('hmm');
    expect(firstObject(text)).toEqual({ summary: 'Good.', followUp: 'Why?' });
    expect(readStepReply(text)?.summary).toBe('Good.');
  });

  it('takes out a thought that was never closed, and a closing tag with no opening', () => {
    expect(stripThinking('<think>still thinking')).toBe('');
    expect(stripThinking('thinking aloud</think>{"a":1}')).toBe('{"a":1}');
  });

  it('refuses a reply that says nothing of the step, and cuts what is too long', () => {
    expect(readStepReply('{"followUp":"Why?"}')).toBeNull();
    expect(readStepReply('nothing here')).toBeNull();
    expect(readStepReply(answer('x'.repeat(5000)))!.summary.length).toBeLessThanOrEqual(700);
  });
});

describe('what the model is asked', () => {
  it('is one step, under 1,500 tokens, with a code for every finding', async () => {
    for (const board of [goodBoard(), thinBoard()]) {
      const record = await built(board);
      for (const step of stepEvents(record.events)) {
        const ask = stepAsk(record.input, step);
        expect(ask.system.length + ask.user.length).toBeLessThanOrEqual(MOST_CHARS);
        expect(ask.user).not.toContain('"images"');
        expect(ask.user).toContain(`Level: ${record.input.level}`);
        for (const code of [...ask.met.keys(), ...ask.suggested.keys()])
          expect(ask.user).toContain(`${code} `);
      }
    }
  });

  it('gives no scores, and fits even when the notes are very long', async () => {
    const record = await built();
    const step = stepEvents(record.events)[0]!;
    const long = {
      ...record.input,
      notes: { ...record.input.notes, [step.stepId]: { assumptions: ['word '.repeat(5000)] } },
    };
    const ask = stepAsk(long, step);
    expect(ask.system.length + ask.user.length).toBeLessThanOrEqual(MOST_CHARS);
    expect(ask.user).not.toMatch(/score|\/ ?4|out of/i);
  });
});

describe('explaining a review', () => {
  it('replaces the words of each step and leaves every score as the check had it', async () => {
    const record = await built();
    const model1 = model((ask) => {
      const code = /^(S\d)/m.exec(ask.user)?.[1] ?? 'S1';
      return answer('The written summary.', {
        suggestions: [
          {
            about: code,
            why: 'It matters because of reads.',
            how: 'Draw it between the client and the store.',
          },
        ],
      });
    });
    const done = await explain(record, model1, { signal: signal() });
    const next = makeRecord({
      ...record,
      id: 'b',
      engine: 'local',
      model: 'Test model',
      events: done.events,
    });
    expect(next.scores).toEqual(record.scores);
    for (const step of stepEvents(next.events).filter((one) => one.coverage !== 'none')) {
      expect(step.summary).toBe('The written summary.');
      expect(step.followUps).toEqual(['What happens at ten times the traffic?']);
    }
    expect(done.kept).toEqual([]);
    expect(done.written.length).toBe(model1.asked.length);
  });

  it('keeps ids the model made up out of the result, and gives suggestions targets that name real elements', async () => {
    const record = await built();
    const ids = new Set(Object.keys(record.ids));
    const model1 = model((ask) => {
      const target = /Elements you may name in "targets": (n\d+)/.exec(ask.user)?.[1];
      return answer('Summary.', {
        didWell: [{ about: 'M99', text: 'Invented.' }],
        suggestions: [
          { about: 'S1', why: 'Why.', how: 'How.', targets: [target ?? 'n1', 'n999', 'e999', 'zzz'] },
          { about: 'S99', why: 'Not given.', how: 'Not given.' },
        ],
      });
    });
    const done = await explain(record, model1, { signal: signal() });
    const next = makeRecord({ ...record, id: 'b', engine: 'local', events: done.events });
    const named = stepEvents(next.events).flatMap((step) =>
      step.suggestions.flatMap((one) => one.targets ?? []),
    );
    expect(named.length).toBeGreaterThan(0);
    for (const id of named) expect(ids.has(id)).toBe(true);
    const text = JSON.stringify(next.events);
    expect(text).not.toContain('Invented.');
    expect(text).not.toContain('Not given.');
  });

  it('gives a missing thing a target when the model names an element drawn for the step', async () => {
    const record = await built(thinBoard());
    const model1 = model((ask) => {
      const target = /Elements you may name in "targets": (n\d+)/.exec(ask.user)?.[1];
      return answer('Summary.', {
        suggestions: [{ about: 'S1', why: 'Why.', how: 'How.', targets: target ? [target] : [] }],
      });
    });
    const done = await explain(record, model1, { signal: signal() });
    const written = stepEvents(done.events).filter((step) => done.written.includes(step.stepId));
    expect(written.some((step) => step.suggestions.some((one) => one.targets?.length))).toBe(true);
  });

  it('asks again once with a reminder, and uses the second reply', async () => {
    const record = await built();
    const model1 = model((_, call) => (call % 2 === 1 ? 'not json at all' : answer('Second time lucky.')));
    const done = await explain(record, model1, { signal: signal() });
    expect(done.kept).toEqual([]);
    expect(model1.asked[1]!.user).toContain('could not be read');
    expect(model1.asked[0]!.user).not.toContain('could not be read');
    expect(stepEvents(done.events).some((step) => step.summary === 'Second time lucky.')).toBe(true);
  });

  it("keeps the check's own wording, with the quiet note, for a step that fails twice", async () => {
    const record = await built();
    const model1 = model(() => 'sorry, I cannot');
    const done = await explain(record, model1, { signal: signal() });
    expect(done.written).toEqual([]);
    expect(done.kept.length).toBeGreaterThan(0);
    const next = makeRecord({ ...record, id: 'b', engine: 'local', events: done.events });
    expect(next.scores).toEqual(record.scores);
    for (const step of stepEvents(next.events).filter((one) => done.kept.includes(one.stepId))) {
      const before = stepEvents(record.events).find((one) => one.stepId === step.stepId)!;
      expect(step.summary).toBe(`${before.summary} ${fallback.local.unavailable}`);
      expect(step.suggestions).toEqual(before.suggestions);
    }
  });

  it('keeps the built-in wording when the model throws', async () => {
    const record = await built();
    const done = await explain(
      record,
      model(() => {
        throw new Error('out of memory');
      }),
      { signal: signal() },
    );
    expect(done.written).toEqual([]);
    expect(done.kept.length).toBeGreaterThan(0);
  });

  it('reports each step as it is written, and not the steps with nothing on the board', async () => {
    const record = await built(thinBoard());
    const seen: string[] = [];
    const done = await explain(
      record,
      model(() => answer()),
      {
        signal: signal(),
        onStep: (_, stepId) => seen.push(stepId),
      },
    );
    const withContent = stepEvents(record.events)
      .filter((step) => step.coverage !== 'none')
      .map((s) => s.stepId);
    expect(seen).toEqual(withContent);
    expect(done.events.length).toBe(record.events.length);
  });

  it('stops when cancelled, with the steps written so far kept', async () => {
    const record = await built();
    const stop = new AbortController();
    const seen: string[] = [];
    const run = explain(
      record,
      model(() => answer()),
      {
        signal: stop.signal,
        onStep: (_, id) => {
          seen.push(id);
          stop.abort();
        },
      },
    );
    await expect(run).rejects.toThrow('cancelled');
    expect(seen.length).toBe(1);
  });

  it('waits while the tab is hidden before each question', async () => {
    const record = await built();
    let shown!: () => void;
    const hidden = new Promise<void>((resolve) => (shown = resolve));
    const model1 = model(() => answer());
    const run = explain(record, model1, { signal: signal(), visible: () => hidden });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(model1.asked.length).toBe(0);
    shown();
    await run;
    expect(model1.asked.length).toBeGreaterThan(0);
  });

  it('carries on from an earlier run, after the model was loaded again', async () => {
    const record = await built();
    const first = await explain(
      record,
      model(() => answer('First.')),
      {
        signal: signal(),
        onStep: () => {
          throw new Error('stop after one');
        },
      },
    ).catch(() => null);
    expect(first).toBeNull();
    const partial = await explain(
      record,
      model(() => answer('One.')),
      { signal: signal() },
    );
    const second = model(() => answer('Two.'));
    const rest = await explain(
      record,
      second,
      { signal: signal() },
      { ...partial, written: partial.written.slice(0, 1), kept: [] },
    );
    expect(second.asked.length).toBe(partial.written.length - 1);
    expect(rest.written.length).toBe(partial.written.length);
  });

  it('says whose words they are, in the review itself', async () => {
    const record = await built();
    const events = labelled(record.events, 'Qwen3.5 2B');
    const meta = events.find((event) => event.t === 'meta');
    expect(meta?.t === 'meta' && meta.assumptions[0]).toContain('Qwen3.5 2B');
  });
});

describe('describing a product', () => {
  const card = {
    whatItIs: 'A service that turns long links into short ones. '.repeat(40),
    keyActions: ['Make a short link', 'Follow a short link', '', 'See click counts'],
    scaleNotes: ['Assume 100 million new links a month'],
    askTheInterviewer: ['Do links expire?'],
  };

  it('reads a card, cuts every field to 120 words, and marks it as drafted by the model', () => {
    const read = readBrief(JSON.stringify(card), 'Test model')!;
    expect(read.source).toBe('drafted_by_model');
    expect(read.modelLabel).toBe('Test model');
    expect(read.whatItIs.split(' ').length).toBeLessThanOrEqual(121);
    expect(read.keyActions).toEqual(['Make a short link', 'Follow a short link', 'See click counts']);
  });

  it('sends the typed name and the level, and nothing else', async () => {
    const model1 = model(() => JSON.stringify(card));
    const got = await describeProduct('Pastebin', 'senior', model1, signal());
    expect(got?.source).toBe('drafted_by_model');
    const [ask] = model1.asked;
    expect(ask!.user).toBe('Product: "Pastebin"');
    expect(ask!.system).toContain('senior');
  });

  it('asks twice, and then leaves the card as it was', async () => {
    const model1 = model(() => 'nope');
    expect(await describeProduct('Pastebin', 'senior', model1, signal())).toBeNull();
    expect(model1.asked.length).toBe(2);
  });
});
