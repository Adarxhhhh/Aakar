import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CANVAS } from '../render/arrowheads';
import { toDisplayed } from '../render/darkMode';

const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');
const dark = (name: string) =>
  [...css.matchAll(new RegExp(`--${name}: (#[0-9a-f]{6});`, 'g'))].map((m) => m[1]);

describe('the dark theme', () => {
  it('has the paper of the canvas, as the canvas shows it in the dark, for its background', () => {
    // The light value, then the two dark blocks (by preference and by choice).
    const backgrounds = dark('bg');
    expect(backgrounds).toHaveLength(3);
    expect(backgrounds[0]).toBe(CANVAS);
    expect(backgrounds[1]).toBe(toDisplayed(CANVAS));
    expect(backgrounds[2]).toBe(toDisplayed(CANVAS));
  });

  it('is written twice, once for each way of choosing it, with the same colours', () => {
    for (const name of ['surface', 'border', 'text', 'muted', 'accent', 'accent-soft', 'hover']) {
      const [, byPreference, byChoice] = dark(name);
      expect(byPreference, name).toBe(byChoice);
    }
  });
});
