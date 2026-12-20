import { describe, expect, it } from 'vitest';
import { sketch } from '../serialize/testing.ts';
import { buildReview } from '../serialize/reviewInput.ts';
import { DIVES, ENOUGH, explained, mistakeCap, mistakes, pathCap } from './judgement.ts';
import { searchable } from './words.ts';

const said = (text: string) => ({ text, words: searchable(text) });

describe('explained', () => {
  const bare = said('Cache the hottest links');
  const why = said('Cache the hottest links because reads outnumber writes');
  const both = said('Cache the hottest links because reads outnumber writes, at the cost of stale data');
  const all = said(
    'Cache the hottest links because reads outnumber writes, at the cost of 1 second of stale data',
  );

  it('asks less of a junior than of a staff engineer', () => {
    expect(explained(why, 'junior').counts).toBe(1);
    expect(explained(why, 'mid').counts).toBe(1);
    expect(explained(why, 'senior').counts).toBeLessThan(1);
    expect(explained(both, 'senior').counts).toBe(1);
    expect(explained(both, 'staff').counts).toBeLessThan(1);
    expect(explained(all, 'staff')).toEqual({ counts: 1, missing: [] });
  });

  it('gives a name alone little, and says what is missing', () => {
    expect(explained(bare, 'senior')).toEqual({ counts: 0.25, missing: ['why', 'cost'] });
    expect(explained(both, 'staff').missing).toEqual(['number']);
    expect(explained(why, 'senior').missing).toEqual(['cost']);
  });
});

it('wants more of the list, and more deep dives, at each level', () => {
  expect(ENOUGH.junior).toBeLessThan(ENOUGH.mid);
  expect(ENOUGH.mid).toBeLessThan(ENOUGH.senior);
  expect(ENOUGH.senior).toBeLessThan(ENOUGH.staff);
  expect(Object.values(DIVES)).toEqual([1, 2, 3, 4]);
});

describe('pathCap', () => {
  it('lets a design through only as far as its requests can be followed', () => {
    expect(pathCap([])).toBe(4);
    expect(pathCap([1, 1])).toBe(4);
    expect(pathCap([1, 0])).toBe(2);
    expect(pathCap([0, 0])).toBe(1);
    // A path followed only in part is not followed.
    expect(pathCap([0.5, 0.5])).toBe(1);
  });
});

describe('mistakes', () => {
  const found = (build: (s: ReturnType<typeof sketch>) => void) => {
    const s = sketch();
    build(s);
    return mistakes(buildReview(s.board()).input).map(({ id }) => id);
  };

  it('finds a client that goes straight to a database where there is a service to go through', () => {
    expect(
      found((s) => {
        const [client, service, db] = [
          s.box(0, 0, 'App', { kind: 'client_web' }),
          s.box(300, 0, 'API', { kind: 'service' }),
          s.box(600, 0, 'Store', { kind: 'db_sql' }),
        ];
        s.arrow(client, db);
        s.arrow(service, db);
      }),
    ).toEqual(['client_to_store']);
  });

  it('lets a client use a store itself where there are no services', () => {
    expect(
      found((s) => {
        s.arrow(s.box(0, 0, 'App', { kind: 'client_web' }), s.box(300, 0, 'Cache', { kind: 'cache' }));
      }),
    ).toEqual([]);
  });

  it('finds arrows that all point at the client, and a queue nobody reads', () => {
    expect(
      found((s) => {
        s.arrow(s.box(300, 0, 'API', { kind: 'service' }), s.box(0, 0, 'App', { kind: 'client_web' }));
      }),
    ).toEqual(['nothing_from_client']);
    expect(
      found((s) => {
        const [client, queue] = [
          s.box(0, 0, 'App', { kind: 'client_web' }),
          s.box(300, 0, 'Jobs', { kind: 'queue' }),
        ];
        s.arrow(client, queue);
      }),
    ).toEqual(['half_queue']);
  });

  it('takes more off for a client at a database than for anything else', () => {
    expect(mistakeCap([])).toBe(4);
    expect(mistakeCap([{ id: 'half_queue', targets: [] }])).toBe(3);
    expect(mistakeCap([{ id: 'client_to_store', targets: [] }])).toBe(2);
    expect(
      mistakeCap([
        { id: 'client_to_store', targets: [] },
        { id: 'half_queue', targets: [] },
        { id: 'store_without_writer', targets: [] },
      ]),
    ).toBe(1);
  });
});
