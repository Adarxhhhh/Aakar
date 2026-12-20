/**
 * Hand-written designs in four strengths (fixtures/designs/), and the strong design's words with the wrong
 * wiring. The check must put them in order, whatever words the problem's list happens to use.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { writeAakar } from '../files/aakar.ts';
import { problemFileSchema } from '../interview/problems.ts';
import { makeRecord } from '../review/record.ts';
import { stepEvents } from '../review/events.ts';
import { buildReview } from '../serialize/reviewInput.ts';
import { runCheck } from './builtin.ts';
import { designBoard, readDesign, STRENGTHS, type Strength } from './designs.testing.ts';

const folder = fileURLToPath(new URL('../../../../fixtures/designs/', import.meta.url));
const ids = readdirSync(folder)
  .filter((name) => name.endsWith('.json'))
  .map((name) => name.slice(0, -'.json'.length));
const problem = (id: string) =>
  problemFileSchema.parse(
    JSON.parse(readFileSync(new URL(`../data/problems/${id}.json`, import.meta.url), 'utf8')),
  );

function reviewed(id: string, strength: Strength, level: 'junior' | 'mid' | 'senior' | 'staff' = 'senior') {
  const { title, summary, checks } = problem(id);
  const board = designBoard(readDesign(id), strength, { id, title, summary }, level);
  const { input, ids: known } = buildReview(board);
  return makeRecord({
    id: 'r',
    createdAt: 0,
    engine: 'builtin',
    inputHash: '',
    ids: known,
    input,
    events: runCheck(input, checks),
  });
}
const score = (id: string, strength: Strength, level?: 'junior' | 'mid' | 'senior' | 'staff') =>
  reviewed(id, strength, level).scores.overall;

describe.each(ids)('the designs for %s', (id) => {
  it('keeps the strong design to be opened and looked over', async () => {
    const { title, summary } = problem(id);
    const board = designBoard(readDesign(id), 'strong', { id, title, summary });
    await expect(`${writeAakar(board, new Date(0))}\n`).toMatchFileSnapshot(`${folder}${id}.strong.aakar`);
  });

  it('score in order from strong to broken', () => {
    const [strong, average, weak, broken] = STRENGTHS.map((strength) => score(id, strength));
    console.log(
      `${id}: strong ${strong}, average ${average}, weak ${weak}, broken ${broken}, miswired ${score(id, 'miswired')}`,
    );
    expect(strong).toBeGreaterThanOrEqual(80);
    expect(average).toBeLessThan(strong! - 15);
    expect(weak).toBeLessThan(average!);
    // Weak and broken are both poor designs, and which is worse depends on the problem.
    expect(broken).toBeLessThan(average!);
    expect(Math.max(weak!, broken!)).toBeLessThanOrEqual(40);
  });

  it('do not pass with the right words on a design that does not work', () => {
    expect(score(id, 'miswired')).toBeLessThan(60);
  });

  it('ask more of a staff engineer than of a junior', () => {
    expect(score(id, 'average', 'junior')).toBeGreaterThan(score(id, 'average', 'staff'));
    expect(score(id, 'strong', 'junior')).toBeGreaterThanOrEqual(score(id, 'strong', 'staff'));
  });

  it('name the wiring that is wrong', () => {
    const titles = stepEvents(reviewed(id, 'broken').events).flatMap((step) =>
      step.gaps.map((gap) => gap.title),
    );
    const serviced = readDesign(id).nodes.some(([, kind]) => ['service', 'monolith'].includes(kind));
    // With no service to go through, a client may well talk to the store itself.
    if (serviced) expect(titles).toContain('A client talks to a database or cache directly');
  });
});

it('has designs to check', () => {
  expect(ids).toHaveLength(10);
});
