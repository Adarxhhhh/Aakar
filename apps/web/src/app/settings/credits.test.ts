import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CREDITS } from './credits';

const { dependencies } = JSON.parse(
  readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
) as { dependencies: Record<string, string> };

describe('the credits in Settings, About', () => {
  it('name every library the app ships with', () => {
    const named = new Set(CREDITS.map(({ name }) => name));
    expect(Object.keys(dependencies).filter((name) => !named.has(name))).toEqual([]);
  });

  it('name nothing twice, and give each a licence and a use', () => {
    expect(new Set(CREDITS.map(({ name }) => name)).size).toBe(CREDITS.length);
    for (const { licence, use } of CREDITS) {
      expect(licence).toMatch(/^[A-Za-z0-9.-]+$/);
      expect(use.length).toBeGreaterThan(3);
    }
  });
});
