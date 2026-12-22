import { describe, expect, it } from 'vitest';
import { PILL_HEIGHT, STRIP_HEIGHT, TOOLBAR, wheelLayout } from './wheelLayout';

const SIZES = [
  [1440, 780],
  [1280, 640],
  [1024, 470],
  [900, 400],
  [820, 380],
  [700, 860],
  [390, 640],
  [360, 520],
  [1920, 1000],
] as const;

describe('the wheel’s layout', () => {
  it.each(SIZES)('never lets two capsules overlap on a board %i by %i', (width, height) => {
    const { r, spacing } = wheelLayout(width, height);
    // The nearest two sit at the middle, where the arc is straight up and down.
    expect(r * Math.sin((spacing * Math.PI) / 180)).toBeGreaterThanOrEqual(PILL_HEIGHT);
  });

  it.each(SIZES)('keeps the capsules and the half-disc inside a board %i by %i', (width, height) => {
    const layout = wheelLayout(width, height);
    // Clear of the drawing tools above, and, where the controls lie along the foot, of those below.
    expect(layout.cy - layout.discY).toBeGreaterThanOrEqual(TOOLBAR - 1);
    expect(layout.cy + layout.discY).toBeLessThanOrEqual(height - (layout.compact ? STRIP_HEIGHT : 0) + 1);
    // The capsules keep to the board's width: the arc, and half a capsule beyond it.
    expect(layout.r + 84).toBeLessThanOrEqual(Math.max(width, 330));
  });

  it('shows about as many capsules on a short board as on a tall one', () => {
    const shown = ({ fade, spacing }: ReturnType<typeof wheelLayout>) => (2 * fade) / spacing;
    expect(shown(wheelLayout(1280, 640))).toBeGreaterThan(5);
    expect(shown(wheelLayout(900, 400))).toBeGreaterThan(4);
    expect(shown(wheelLayout(1920, 1000))).toBeGreaterThan(5);
  });

  it('puts the controls beside the arc only where they have room, and along the foot otherwise', () => {
    expect(wheelLayout(1280, 700).compact).toBe(false);
    expect(wheelLayout(1280, 500).compact).toBe(true);
    expect(wheelLayout(600, 900).compact).toBe(true);
    const wide = wheelLayout(1280, 700);
    // The first capsule starts to the right of the controls' column.
    expect(wide.r - 84).toBeGreaterThanOrEqual(162);
    const small = wheelLayout(900, 400);
    expect(small.cy).toBe(TOOLBAR + (400 - TOOLBAR - STRIP_HEIGHT) / 2);
  });
});
