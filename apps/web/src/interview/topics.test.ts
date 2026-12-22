import { describe, expect, it } from 'vitest';
import { PROBLEMS } from './library.ts';
import { byTopic, isShelved, TOPICS, topicOf } from './topics.ts';

describe('the topics', () => {
  it('put every built-in problem on a shelf', () => {
    expect(PROBLEMS.filter(({ id }) => !isShelved(id)).map(({ id }) => id)).toEqual([]);
  });

  it('hold each problem once, and no problem that does not exist', () => {
    const shelves = byTopic(PROBLEMS);
    const all = shelves.flatMap((shelf) => shelf.problems.map(({ id }) => id));
    expect(all).toHaveLength(PROBLEMS.length);
    expect(new Set(all).size).toBe(PROBLEMS.length);
    expect(shelves.map(({ topic }) => topic)).toEqual([...TOPICS]);
  });

  it('keep the shelves to a size worth scanning', () => {
    for (const { problems } of byTopic(PROBLEMS)) {
      expect(problems.length).toBeGreaterThanOrEqual(3);
      expect(problems.length).toBeLessThanOrEqual(10);
    }
  });

  it('put the easy problems first and leave out an empty shelf', () => {
    const storage = byTopic(PROBLEMS).find(({ topic }) => topic === 'storage');
    expect(storage?.problems[0]?.difficulty).toBe('easy');
    const some = PROBLEMS.filter(({ id }) => id === 'bitly');
    expect(byTopic(some).map(({ topic }) => topic)).toEqual(['storage']);
    expect(topicOf({ id: 'something-of-my-own' })).toBe('infrastructure');
  });
});
