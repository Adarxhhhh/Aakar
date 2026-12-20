/**
 * The 52 problem files and the rules that read them (sections 6.1 and 6.2). `pnpm check:problems` runs
 * this alone.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  BRIEF_WORDS,
  filterProblems,
  firstSentence,
  matchProblem,
  normalise,
  problemSchema,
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
const problems = readProblems(Object.fromEntries(files));
const words = (text: string) => text.split(/\s+/).length;

describe('problem files', () => {
  it('are the 52 of the specification, under its titles', () => {
    expect(TITLES).toHaveLength(52);
    expect(problems.map(({ title }) => title).sort()).toEqual([...TITLES].sort());
    expect(files).toHaveLength(52);
  });

  it.each(files)('%s has a whole brief, none of its fields too long', (name, data) => {
    const problem = problemSchema.parse(data);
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

  it('leave out a broken one and keep the rest', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(readProblems({ bad: { id: 'x' }, ...Object.fromEntries(files) })).toHaveLength(52);
    logged.mockRestore();
  });
});
