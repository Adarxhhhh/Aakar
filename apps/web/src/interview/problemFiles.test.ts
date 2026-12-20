/**
 * The 52 problem files and the rules that read them (sections 6.1 and 6.2). `pnpm check:problems` runs
 * this alone.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { matchWords } from '../check/match.ts';
import { phrase, searchable } from '../check/words.ts';
import components from '../data/components.json' with { type: 'json' };
import { frameworkOf, type CheckGroup } from './frameworks.ts';
import {
  BRIEF_WORDS,
  filterProblems,
  firstSentence,
  matchProblem,
  normalise,
  problemFileSchema,
  readProblems,
} from './problems.ts';

/** In the order of section 6.2: the check data is written for them in this order. */
const TITLES =
  `Bitly, Dropbox, Local Delivery Service, Ticketmaster, FB News Feed, Tinder, LeetCode, WhatsApp,
  Rate Limiter, YouTube, FB Live Comments, YouTube Top K, Uber, Web Crawler, Ad Click Aggregator,
  FB Post Search, Yelp, Instagram, Strava, Distributed Cache, Online Auction, Job Scheduler, News Aggregator,
  Price Tracking Service, Notification System, Robinhood, Google Docs, Payment System, Metrics Monitoring,
  Online Chess, ChatGPT, Flash Sale, Twitter, Netflix, Spotify, Slack, Zoom, Airbnb, Google Maps, Gmail,
  Google Calendar, Amazon, Reddit, LinkedIn, Digital Wallet, Stock Exchange, Leaderboard, Typeahead,
  Pastebin, Unique ID Generator, Key-Value Store, Message Queue`
    .split(',')
    .map((title) => title.trim());

const folder = new URL('../data/problems/', import.meta.url);
const files: [string, unknown][] = readdirSync(folder).map((name) => [
  name,
  JSON.parse(readFileSync(new URL(name, folder), 'utf8')),
]);
const whole = files.map(([, data]) => problemFileSchema.parse(data));
/** As the app holds them: without the expected parts, which it loads apart. */
const briefs = Object.fromEntries(
  whole.map((problem) => {
    const brief = { ...problem };
    delete brief.checks;
    return [`${problem.id}.json`, brief];
  }),
);
const problems = readProblems(briefs);
const words = (text: string) => text.split(/\s+/).length;

/** Phase 14 writes the lists of the rest, and then `checks` becomes required. */
const LISTED = 35;
/** Section 6.2: the fewest of each, and the fewest names for each. */
const LEAST = { requirements: 4, entities: 4, api: 4, components: 5, flows: 2, deepDives: 4 } as const;
const NAMES = 3;

const library = components.groups.flatMap((group): { kind: string; name?: string }[] => group.components);
/** The names on library parts: zones and remarks aside, which are there to say something. */
const partNames = components.groups
  .filter(({ id }) => id !== 'zones' && id !== 'annotations')
  .flatMap((group): { name: string }[] => group.components);
const kinds = new Set(library.map(({ kind }) => kind));
const listed = whole.flatMap(({ id, checks }) => (checks ? [{ id, checks }] : []));

describe('problem files', () => {
  it('are the 52 of the specification, under its titles', () => {
    expect(TITLES).toHaveLength(52);
    expect(problems.map(({ title }) => title).sort()).toEqual([...TITLES].sort());
    expect(files).toHaveLength(52);
  });

  it.each(files)('%s has a whole brief, none of its fields too long', (name, data) => {
    const problem = problemFileSchema.parse(data);
    expect(name).toBe(`${problem.id}.json`);
    const { whatItIs, keyActions, scaleNotes, askTheInterviewer } = problem.brief;
    for (const field of [whatItIs, ...[keyActions, scaleNotes, askTheInterviewer].map((l) => l.join(' '))]) {
      expect(words(field)).toBeLessThanOrEqual(BRIEF_WORDS);
    }
    expect(problem.clarifyingHints).toBeDefined();
    expect(problem.referenceNotes).toBeDefined();
  });

  it('give no name to two problems, and find each by every name it has', () => {
    const names = problems.flatMap((problem) => [problem.title, ...problem.aliases].map(normalise));
    expect(new Set(names).size).toBe(names.length);
    for (const problem of problems) {
      for (const name of [problem.title, problem.title.toUpperCase(), ...problem.aliases]) {
        expect(matchProblem(name, problems)).toMatchObject({ kind: 'exact', problem: { id: problem.id } });
      }
    }
  });

  it('put a near miss right', () => {
    for (const [typed, id] of [
      ['url shortner', 'bitly'],
      ['ticketmster', 'ticketmaster'],
      ['whatsap', 'whatsapp'],
      ['netflx', 'netflix'],
    ] as const) {
      expect(matchProblem(typed, problems)).toMatchObject({ kind: 'close', problem: { id } });
    }
  });

  it('leave a new idea as its own, with three to look at', () => {
    for (const typed of ['a queue for print jobs', 'library loans', 'parking garage', 'vending machine']) {
      const match = matchProblem(typed, problems);
      expect(match).toMatchObject({ kind: 'none' });
      expect(match.kind === 'none' && match.suggestions).toHaveLength(3);
    }
    expect(matchProblem('', problems).kind).toBe('none');
  });

  it('are searched by title, other name and tag, and filtered', () => {
    const ids = (filter: Parameters<typeof filterProblems>[1]) =>
      filterProblems(problems, filter).map(({ id }) => id);
    expect(ids({ query: 'url short' })).toEqual(['bitly']);
    expect(ids({ tag: 'caching' })).toContain('bitly');
    expect(ids({ difficulty: 'easy' })).toContain('pastebin');
    expect(ids({ difficulty: 'hard' })).not.toContain('bitly');
  });

  it('lists each by a first sentence', () => {
    expect(firstSentence('One thing. Another.')).toBe('One thing.');
    expect(firstSentence('No stop here')).toBe('No stop here');
    for (const { brief } of problems) expect(firstSentence(brief.whatItIs).length).toBeGreaterThan(20);
  });

  it('have their expected parts, in the order of the specification', () => {
    const have = new Set(whole.flatMap(({ title, checks }) => (checks ? [title] : [])));
    expect(TITLES.slice(0, LISTED).filter((title) => !have.has(title))).toEqual([]);
  });

  it.each(listed)('$id expects enough of each part, under enough names', ({ checks }) => {
    for (const [group, least] of Object.entries(LEAST)) {
      expect(checks[group as keyof typeof LEAST].length, group).toBeGreaterThanOrEqual(least);
    }
    for (const [group, items] of Object.entries(checks)) {
      const ids = items.map((item) => item.id);
      expect(new Set(ids).size, `repeated id in ${group}`).toBe(ids.length);
    }
    const named = [
      ...[...checks.requirements, ...checks.entities, ...checks.api, ...checks.deepDives].map(
        (item) => [item.id, item.aliases] as const,
      ),
      ...checks.components.map((item) => [item.id, item.anyOf] as const),
    ];
    for (const [id, names] of named) {
      expect(names.length, id).toBeGreaterThanOrEqual(NAMES);
      for (const name of names) {
        expect(name, id).toBe(name.toLowerCase());
        // A name of punctuation alone could never be matched.
        expect(phrase(name).trim(), id).not.toBe('');
      }
    }
  });

  it.each(listed)('$id names only kinds and criteria that exist', ({ checks }) => {
    const { steps } = frameworkOf('standard-v1');
    for (const group of ['requirements', 'entities', 'api', 'deepDives'] satisfies CheckGroup[]) {
      const known = steps
        .filter((step) => step.checks.includes(group))
        .flatMap((step) => step.criteria.map((criterion) => criterion.id));
      for (const { id, criterion } of checks[group]) if (criterion) expect(known, id).toContain(criterion);
    }
    for (const { id, path } of checks.flows) {
      for (const kind of path.flatMap((hop) => hop.split('|'))) expect(kinds, id).toContain(kind);
    }
    // A name with an underscore is meant as a kind, so a slip in one must not pass as a word.
    for (const { id, anyOf } of checks.components) {
      for (const name of anyOf) if (name.includes('_')) expect(kinds, id).toContain(name);
    }
  });

  it.each(listed)('$id sees nothing written or dived into in library parts alone', ({ checks }) => {
    const units = partNames.map(({ name }) => ({ words: searchable(name), text: name, diagram: true }));
    const seen = [...checks.requirements, ...checks.deepDives].filter(
      (item) => matchWords(item.aliases, units).value > 0,
    );
    expect(seen.map((item) => item.id)).toEqual([]);
  });

  it('leave out a broken one and keep the rest', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(readProblems({ bad: { id: 'x' }, ...briefs })).toHaveLength(52);
    logged.mockRestore();
  });
});
