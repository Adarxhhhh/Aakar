/** Pins, sticky notes, re-reviews, comparing and exports (sections 9.4 to 9.6). */
import { describe, expect, it } from 'vitest';
import { buildPrompt } from '../ai/prompt.ts';
import { runCheck } from '../check/builtin.ts';
import { LINKS, goodBoard, thinBoard } from '../check/testing.ts';
import { digestOf } from '../serialize/digest.ts';
import { buildReview } from '../serialize/reviewInput.ts';
import { recordOf } from './build.ts';
import { compare, likeness, trendOf } from './compare.ts';
import { cleanEvents, stepEvents, type ReviewEvent, type StepEvent } from './events.ts';
import { pinsOf, noteWords } from './pinned.ts';
import { previousOf } from './previous.ts';
import { makeRecord, readRecord, type ReviewRecord } from './record.ts';
import { escapeHtml, reviewHtml, reviewMarkdown, type Say } from './report.ts';
import en from '../locales/en.json';

/** Says things as the app does, from the real locale file. */
const say: Say = (key, values) => {
  const found = key.split('.').reduce<unknown>((at, part) => (at as Record<string, unknown>)?.[part], en);
  const text = typeof found === 'string' ? found : key;
  return text.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values?.[name] ?? ''));
};

async function review(board = goodBoard(), id = 'a', now = 1, previous?: ReviewRecord) {
  const made = buildReview(board, { now, previous: previous ? previousOf(previous) : undefined });
  return recordOf(made, runCheck(made.input, LINKS), { id, now, engine: 'builtin' });
}

/** A record with its suggestions replaced, to say exactly what is raised. */
function withSuggestions(record: ReviewRecord, id: string, titles: Record<string, string[]>, resolves = {}) {
  const events = record.events.map((event): ReviewEvent => {
    if (event.t !== 'step') return event;
    const list = titles[event.stepId] ?? [];
    return {
      ...event,
      suggestions: list.map((title, i) => ({
        id: `${event.stepId}.s${i + 1}`,
        priority: 2 as const,
        kind: 'add' as const,
        title,
        why: 'because',
        how: 'do it',
        ...(resolves as Record<string, object>)[`${event.stepId}.s${i + 1}`],
      })),
    };
  });
  return makeRecord({ ...record, id, events, addressed: [] });
}

describe('the digest for a re-review', () => {
  it('says in words what was added and taken away, by label', async () => {
    const first = await review(thinBoard());
    const second = buildReview(goodBoard(), { now: 2, previous: previousOf(first) });
    const digest = second.input.previousReview!;
    expect(digest.changes.some((line) => line.startsWith('Added component'))).toBe(true);
    expect(digest.stepScores).toEqual(first.scores.steps);
    expect(digest.suggestions.every((one) => one.id && one.title)).toBe(true);
  });

  it('names no change when the board is the same, and does the same again', async () => {
    const first = await review();
    const digest = digestOf(previousOf(first), first.input.graph);
    expect(digest.changes).toEqual(['No components, connections or zones were added or removed.']);
    expect(digestOf(previousOf(first), first.input.graph)).toEqual(digest);
  });

  it('counts a second copy as an addition and caps a long list', async () => {
    const { graph } = (await review()).input;
    const more = {
      ...graph,
      nodes: [
        ...graph.nodes,
        ...Array.from({ length: 30 }, (_, i) => ({ ...graph.nodes[0]!, id: `x${i}`, label: `Extra ${i}` })),
      ],
    };
    const { changes } = digestOf(previousOf(await review()), more);
    expect(changes).toHaveLength(21);
    expect(changes.at(-1)).toBe('And 10 more changes');
    const doubled = digestOf(previousOf(await review()), {
      ...graph,
      nodes: [...graph.nodes, { ...graph.nodes[0]!, id: 'dup' }],
    });
    expect(doubled.changes).toHaveLength(1);
  });

  it('is in the prompt only for a board reviewed before', async () => {
    const first = await review();
    const plain = buildPrompt(buildReview(goodBoard(), { now: 2 }).input);
    const again = buildPrompt(buildReview(goodBoard(), { now: 2, previous: previousOf(first) }).input);
    expect(plain).not.toContain('RE-REVIEW');
    expect(again).toContain('RE-REVIEW');
    expect(again).toContain('previousReview');
  });

  it('keeps what an earlier suggestion was called, long names included', () => {
    const long = 'high_level_design.s1';
    const [step] = stepEvents(
      cleanEvents(
        [{ t: 'step', stepId: 'api', suggestions: [{ title: 'x', resolves: [long, 'x'.repeat(200)] }] }],
        { steps: new Map([['api', []]]), ids: new Set() },
      ),
    ) as StepEvent[];
    expect(step!.suggestions[0]!.resolves).toEqual([long]);
  });
});

describe('comparing two reviews', () => {
  it('lines up the scores of each step and the overall score', async () => {
    const [thin, good] = [await review(thinBoard(), 'a', 1), await review(goodBoard(), 'b', 2)];
    const result = compare(thin, good);
    expect(result.overall).toEqual({
      before: thin.scores.overall,
      after: good.scores.overall,
      delta: good.scores.overall - thin.scores.overall,
    });
    expect(result.overall.delta).toBeGreaterThan(0);
    for (const step of result.steps) {
      expect(step.delta).toBe(Math.round(((step.after ?? 0) - (step.before ?? 0)) * 100) / 100);
    }
  });

  it('sorts suggestions into resolved, still open and new', async () => {
    const base = await review();
    const then = withSuggestions(base, 'then', {
      requirements: ['Quantify the traffic', 'Name the read to write ratio', 'Say who the users are'],
    });
    const now = withSuggestions(base, 'now', {
      requirements: ['Quantify the traffic per second', 'Add an abuse limit'],
    });
    const result = compare(then, now);
    expect(result.stillOpen.map((one) => one.suggestion.title)).toEqual(['Quantify the traffic per second']);
    expect(result.resolved.map((one) => one.suggestion.title).sort()).toEqual([
      'Name the read to write ratio',
      'Say who the users are',
    ]);
    expect(result.added.map((one) => one.suggestion.title)).toEqual(['Add an abuse limit']);
  });

  it('takes the ids the model gave in resolves before it looks at titles', async () => {
    const base = await review();
    const then = withSuggestions(base, 'then', { requirements: ['Cache the hot keys'] });
    const now = withSuggestions(
      base,
      'now',
      { requirements: ['Cache the hot keys'] },
      { 'requirements.s1': { resolves: ['requirements.s1'] } },
    );
    const result = compare(then, now);
    expect(result.resolved).toHaveLength(1);
    expect(result.stillOpen).toHaveLength(0);
    expect(result.added).toHaveLength(1);
  });

  it('does not call a point resolved when its step was not looked at again', async () => {
    const base = await review();
    const then = withSuggestions(base, 'then', { requirements: ['Quantify the traffic'] });
    const now = makeRecord({
      ...base,
      id: 'now',
      events: base.events.filter((event) => event.t !== 'step' || event.stepId !== 'requirements'),
    });
    const result = compare(then, now);
    expect(result.resolved).toHaveLength(0);
    expect(result.steps.find((step) => step.stepId === 'requirements')!.after).toBeNull();
  });

  it('measures how alike two titles are, and lists scores oldest first', async () => {
    expect(likeness('Add a cache', 'Add a cache')).toBe(1);
    expect(likeness('Add a cache', 'Shard the database')).toBe(0);
    expect(likeness('Quantify the traffic', 'Quantify the traffic per second')).toBeGreaterThanOrEqual(0.5);
    const [a, b] = [await review(thinBoard(), 'a', 1), await review(goodBoard(), 'b', 2)];
    expect(trendOf([a, b]).map((point) => point.id)).toEqual(['a', 'b']);
  });
});

describe('pins', () => {
  it('numbers the suggestions that point at something, in the order the panel lists them', async () => {
    const base = await review();
    const record = makeRecord({
      ...base,
      events: base.events.map((event) =>
        event.t === 'step' && event.stepId === 'requirements'
          ? {
              ...event,
              suggestions: [
                { id: 'x', priority: 1 as const, kind: 'add' as const, title: 'a', why: '', how: '' },
                {
                  id: 'y',
                  priority: 1 as const,
                  kind: 'add' as const,
                  title: 'b',
                  why: '',
                  how: '',
                  targets: ['n1', 'n2'],
                },
              ],
            }
          : event,
      ),
    });
    const pins = pinsOf(record);
    expect(pins[0]).toMatchObject({ id: 'requirements.s2', number: 1 });
    expect(pins[0]!.elements).toEqual([record.ids.n1, record.ids.n2]);
    expect(pins.map((pin) => pin.number)).toEqual(pins.map((_, i) => i + 1));
  });

  it('puts a title and how to do it on a note, cut when long', () => {
    expect(noteWords({ title: 'Add a cache', how: 'Put it in front.' })).toBe(
      'Add a cache\n\nPut it in front.',
    );
    expect(noteWords({ title: 't', how: 'x'.repeat(500) }).length).toBeLessThan(260);
    expect(noteWords({ title: 't', how: '' })).toBe('t');
  });
});

describe('exports', () => {
  it('writes the same review as Markdown, with the words that were in it', async () => {
    const record = await review();
    const text = reviewMarkdown(record, say);
    expect(text.startsWith('# Feedback on ')).toBe(true);
    expect(text).toContain(`${record.scores.overall} out of 100`);
    expect(text).toContain('## Steps');
    expect(text).not.toContain('..');
    expect(text.endsWith('\n')).toBe(true);
    expect(reviewMarkdown(record, say)).toBe(text);
  });

  it('escapes whatever came from a chat, and carries no script and no outside link', async () => {
    const base = await review();
    const evil = '<script>alert(1)</script> & "quotes" <img src=x onerror=alert(2)>';
    const record = makeRecord({
      ...base,
      input: { ...base.input, problem: { ...base.input.problem, title: evil } },
      events: base.events.map((event) =>
        event.t === 'overall' ? { ...event, summary: evil, strengths: [evil] } : event,
      ),
    });
    const page = reviewHtml(record, say);
    expect(page).not.toMatch(/<script|<img/i);
    expect(page).toContain('&#60;script&#62;');
    expect(page).toContain("default-src 'none'");
    expect(page).not.toMatch(/https?:\/\//);
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&#60;a href=&#34;x&#34;&#62;&#39;&#38;&#39;&#60;/a&#62;');
    // Markdown has its own characters.
    expect(reviewMarkdown(record, say)).toContain('\\<script\\>');
  });

  it('marks a suggestion that was addressed', async () => {
    const base = await review(thinBoard());
    const first = stepEvents(base.events).find((step) => step.suggestions.length)!;
    const record = { ...base, addressed: [first.suggestions[0]!.id] };
    expect(reviewMarkdown(record, say)).toContain('Marked as addressed');
  });
});

describe('what a pasted review was asked for', () => {
  it('keeps tone, depth and run mode with the review, through a board file', async () => {
    const made = buildReview(goodBoard(), { now: 1 });
    const options = { tone: 'bar-raiser', depth: 'concise', deep: true } as const;
    const record = await recordOf(made, runCheck(made.input, LINKS), {
      id: 'm',
      now: 1,
      engine: 'manual',
      options,
    });
    expect(record.options).toEqual(options);
    expect(readRecord(JSON.parse(JSON.stringify(record))).options).toEqual(options);
    expect(() =>
      readRecord({ ...record, options: { tone: 'rude', depth: 'concise', deep: true } }),
    ).toThrow();
    // A review made without them is as it was.
    expect(await review()).not.toHaveProperty('options');
  });
});
