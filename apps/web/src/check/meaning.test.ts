import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import messages from '../data/check-messages.json' with { type: 'json' };
import { frameworkOf } from '../interview/frameworks.ts';
import { problemFileSchema } from '../interview/problems.ts';
import { eventOf, stepEvents } from '../review/events.ts';
import { makeRecord } from '../review/record.ts';
import { buildReview } from '../serialize/reviewInput.ts';
import { runCheck } from './builtin.ts';
import { problemChecksSchema } from './checks.ts';
import { corpusOf } from './corpus.ts';
import {
  BATCH,
  keyOf,
  levelOf,
  MET,
  meaningUnits,
  MOST_UNITS,
  nearest,
  PARTIAL,
  similarities,
  type Meaning,
  type VectorFile,
} from './meaning.ts';
import { phrasesOf, sourceOf } from './phrases.ts';
import { goodBoardOf, thinBoardOf } from './problemBoard.testing.ts';
import { sketch } from '../serialize/testing.ts';

const folder = new URL('../data/problems/', import.meta.url);
const problems = readdirSync(folder)
  .filter((name) => /^[\w-]+\.json$/.test(name))
  .map((name) => problemFileSchema.parse(JSON.parse(readFileSync(new URL(name, folder), 'utf8'))));
const bitly = problems.find((problem) => problem.id === 'bitly')!;

function record(
  problem: (typeof problems)[number],
  board: ReturnType<typeof thinBoardOf>,
  meaning?: Meaning | null,
) {
  const { input, ids } = buildReview(board);
  const events = runCheck(input, problem.checks, meaning);
  return makeRecord({ id: 'r', createdAt: 0, engine: 'builtin', inputHash: '', ids, input, events });
}

describe('the thresholds', () => {
  it('say met from 0.55, partly met from 0.40, and nothing below', () => {
    expect([MET, PARTIAL]).toEqual([0.55, 0.4]);
    expect([0.55, 0.9, 1].map(levelOf)).toEqual([1, 1, 1]);
    expect([0.4, 0.549].map(levelOf)).toEqual([0.5, 0.5]);
    expect([0.399, 0, -0.2].map(levelOf)).toEqual([0, 0, 0]);
  });
});

describe('what is compared', () => {
  const units = (board: ReturnType<typeof thinBoardOf>) => {
    const { input } = buildReview(board);
    return meaningUnits(corpusOf(input, frameworkOf(input.framework.id)));
  };

  it('is each label of the board, then each sentence of the notes', () => {
    const texts = units(thinBoardOf(bitly as never)).map((unit) => unit.text);
    expect(texts.slice(0, 3)).toEqual(expect.arrayContaining(['App', 'Server', 'Database']));
    expect(texts).toContain(bitly.brief.keyActions[0]);
  });

  it('is the same list for the same board, and at most 200 long', () => {
    const board = goodBoardOf(bitly as never);
    expect(units(board).map((unit) => unit.text)).toEqual(units(board).map((unit) => unit.text));
    const s = sketch();
    for (let i = 0; i < 300; i++) s.box(i * 10, 0, `Part number ${i}`, { kind: 'service' });
    expect(units(s.board({ problem: { id: 'x', title: 'x', summary: '' } }, {}))).toHaveLength(MOST_UNITS);
  });

  it('reads long notes a sentence at a time, and the same words from the same place once', () => {
    const s = sketch();
    s.box(0, 0, 'Cache', { kind: 'cache' });
    s.box(300, 0, 'Cache', { kind: 'cache' });
    const board = s.board(
      { problem: { id: 'x', title: 'x', summary: '' } },
      {
        requirements: {
          functional: ['Create a link. Open a link! Delete a link'],
          nonFunctional: [],
          outOfScope: [],
          assumptions: [],
          clarifyingQs: [],
        },
      },
    );
    const texts = units(board).map((unit) => unit.text);
    expect(texts.filter((text) => text === 'Cache')).toHaveLength(1);
    expect(texts).toEqual(expect.arrayContaining(['Create a link.', 'Open a link!', 'Delete a link']));
  });

  it('holds batches that the model can take', () => {
    expect(BATCH).toBe(16);
  });
});

describe('how near', () => {
  it('is the best phrase of the item against each piece of text, to three places', () => {
    const items = {
      'a.b': [
        [1, 0],
        [0.6, 0.8],
      ],
      'a.c': [[0, 1]],
    };
    const rows = similarities(items, [
      [1, 0],
      [0.8, 0.6],
      [0, 1],
    ]);
    expect(rows['a.b']).toEqual([1, 0.96, 0.8]);
    expect(rows['a.c']).toEqual([0, 0.6, 1]);
  });

  it('names the nearest of the places that count, and the first of equals', () => {
    const board = thinBoardOf(bitly as never);
    const { input } = buildReview(board);
    const units = meaningUnits(corpusOf(input, frameworkOf(input.framework.id)));
    const row = units.map(() => 0.6);
    const found = nearest(row, units, new Set(units.map((unit) => unit.owner)));
    expect(found).toEqual({ similarity: 0.6, unit: units[0] });
    expect(nearest(row, units, new Set([units[2]!.owner]))?.unit).toBe(units[2]);
    expect(nearest(row, units, new Set())).toBeUndefined();
    expect(nearest(undefined, units, new Set([units[0]!.owner]))).toBeUndefined();
  });
});

describe('the vectors of each problem', () => {
  const revision = JSON.parse(
    readFileSync(new URL('../../../../scripts/model.json', import.meta.url), 'utf8'),
  ).revision;

  it.each(problems.map((problem) => problem.id))(
    '%s: are not stale, and are the size the model gives',
    (id) => {
      const problem = problems.find((one) => one.id === id)!;
      const phrases = phrasesOf(problemChecksSchema.parse(problem.checks));
      const file = JSON.parse(
        readFileSync(new URL(`../data/vectors/${id}.json`, import.meta.url), 'utf8'),
      ) as VectorFile;
      // If this fails, the list or the model changed: run `pnpm build:vectors`.
      expect(file.source).toBe(sourceOf(revision, phrases));
      expect(file.model).toBe(revision);
      expect(Object.keys(file.items)).toEqual(Object.keys(phrases));
      for (const [key, vectors] of Object.entries(file.items)) {
        expect(vectors).toHaveLength(phrases[key]!.length);
        for (const vector of vectors) {
          expect(vector).toHaveLength(384);
          // Four places at most.
          expect(vector.every((value) => Math.abs(value * 10_000 - Math.round(value * 10_000)) < 1e-6)).toBe(
            true,
          );
        }
      }
    },
  );
});

describe('in the check', () => {
  const everything = (board: ReturnType<typeof thinBoardOf>, similarity: number): Meaning => {
    const { input } = buildReview(board);
    const units = meaningUnits(corpusOf(input, frameworkOf(input.framework.id)));
    const vectors = phrasesOf(bitly.checks);
    return Object.fromEntries(Object.keys(vectors).map((key) => [key, units.map(() => similarity)]));
  };

  it('leaves the result as it was where the judge was not asked, or found nothing near', () => {
    const board = thinBoardOf(bitly as never);
    const words = record(bitly, board);
    expect(record(bitly, board, everything(board, 0.2)).events).toEqual(words.events);
    expect(eventOf(words.events, 'meta')?.assumptions).not.toContain(messages.assumptions.noMeaning);
  });

  it('only ever raises: what is near in meaning counts, and the words that matched are shown', () => {
    const board = thinBoardOf(bitly as never);
    const words = record(bitly, board);
    const raised = record(bitly, board, everything(board, 0.7));
    expect(raised.scores.overall).toBeGreaterThan(words.scores.overall);
    for (const step of Object.keys(words.scores.steps)) {
      expect(raised.scores.steps[step]!).toBeGreaterThanOrEqual(words.scores.steps[step]!);
    }
    const evidence = stepEvents(raised.events).flatMap((step) => step.criteria.map((one) => one.evidence));
    expect(evidence.join(' ')).toContain('matched your wording: “');
    const said = stepEvents(raised.events).flatMap((step) => step.didWell.map((one) => one.text));
    expect(said.join(' ')).toContain('in your wording “');
  });

  it('counts wording in the notes alone as only part of what belongs on the diagram', () => {
    const thin = thinBoardOf(bitly as never);
    // Written under the design step, where a cache would be drawn, and not drawn.
    const board = {
      ...thin,
      notes: {
        ...thin.notes,
        high_level_design: {
          decisions: [{ decision: 'Remember popular links in memory', reason: 'Reads are quick' }],
        },
      },
    } as typeof thin;
    const { input } = buildReview(board);
    const units = meaningUnits(corpusOf(input, frameworkOf(input.framework.id)));
    const notes = units.findIndex((unit) => !unit.owner.diagram && unit.owner.stepId === 'high_level_design');
    expect(notes).toBeGreaterThanOrEqual(0);
    const row = units.map((_, i) => (i === notes ? 0.9 : 0));
    const high = record(bitly, board, { [keyOf('components', 'cache')]: row });
    const text = stepEvents(high.events)
      .flatMap((step) => step.criteria.map((one) => one.evidence))
      .join(' ');
    // Partly seen, not seen: it is written, and not drawn.
    expect(text).toMatch(/Partly seen: [^.]*cache[^.]*matched your wording/i);
    expect(text).not.toMatch(/(^|\. )Seen: [^.]*cache[^.]*matched your wording/);
  });

  it('says so when the judge could not run, and only where there is a list to judge by', () => {
    const board = thinBoardOf(bitly as never);
    expect(eventOf(record(bitly, board, null).events, 'meta')?.assumptions).toContain(
      messages.assumptions.noMeaning,
    );
    const { input } = buildReview(board);
    expect(eventOf(runCheck(input, undefined, null), 'meta')?.assumptions).not.toContain(
      messages.assumptions.noMeaning,
    );
    expect(eventOf(runCheck(input, bitly.checks, null), 'meta')?.assumptions[0]).toContain('meaning');
  });
});
