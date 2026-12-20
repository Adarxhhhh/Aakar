import { describe, expect, it } from 'vitest';
import { loadChecks, PROBLEMS } from './library.ts';

describe('the built-in library', () => {
  it('starts with the problems and without their expected parts', () => {
    expect(PROBLEMS).toHaveLength(52);
    expect(PROBLEMS.filter((problem) => 'checks' in problem)).toEqual([]);
  });

  it('loads a problem’s expected parts when asked, and nothing for a name it does not know', async () => {
    expect((await loadChecks('bitly'))?.components.length).toBeGreaterThan(0);
    expect(await loadChecks(undefined)).toBeUndefined();
    expect(await loadChecks('../../package')).toBeUndefined();
    expect(await loadChecks('constructor')).toBeUndefined();
  });
});
