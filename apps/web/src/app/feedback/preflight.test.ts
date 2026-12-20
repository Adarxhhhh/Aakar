import { afterEach, describe, expect, it, vi } from 'vitest';
import { goodBoard } from '../../check/testing';
import { buildReview } from '../../serialize/reviewInput';
import { DEFAULT_SETTINGS, loadSettings, saveSettings, stepsWithContent } from './preflight';

afterEach(() => vi.unstubAllGlobals());

function store(initial: Record<string, string> = {}) {
  const kept = new Map(Object.entries(initial));
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  });
  return kept;
}

describe('the pre-flight choices', () => {
  it('start at the built-in check, balanced, detailed and without pictures', () => {
    store();
    expect(loadSettings()).toEqual({
      engine: 'builtin',
      tone: 'balanced',
      depth: 'detailed',
      deep: false,
      textOnly: true,
    });
  });

  it('are remembered, and anything not understood falls back to its default alone', () => {
    store();
    saveSettings({ ...DEFAULT_SETTINGS, engine: 'manual', tone: 'bar-raiser', textOnly: false });
    expect(loadSettings()).toMatchObject({ engine: 'manual', tone: 'bar-raiser', textOnly: false });
    store({ 'aakar.preflight': JSON.stringify({ engine: 'somewhere-else', tone: 'supportive', depth: 7 }) });
    expect(loadSettings()).toEqual({ ...DEFAULT_SETTINGS, tone: 'supportive' });
    store({ 'aakar.preflight': '{not json' });
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });
});

describe('which steps have something in them', () => {
  it('counts the drawing for the steps judged on it, and notes for the rest', () => {
    const { input } = buildReview(goodBoard(), { now: 0 });
    const filled = stepsWithContent(input);
    expect(filled.has('high_level_design')).toBe(true);
    expect(filled.size).toBeGreaterThan(0);
    expect(filled.size).toBeLessThanOrEqual(input.framework.steps.length);
  });

  it('counts nothing on an empty board', () => {
    const { input } = buildReview({ ...goodBoard(), elements: [], notes: {} } as never, { now: 0 });
    expect(stepsWithContent(input).size).toBe(0);
  });
});
