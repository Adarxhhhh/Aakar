import { describe, expect, it } from 'vitest';
import { Pinch } from './pinch.ts';

describe('two fingers', () => {
  it('leave one finger to the board', () => {
    const pinch = new Pinch();
    expect(pinch.down(1, [10, 10])).toBe(false);
    expect(pinch.move(1, [20, 20])).toBeNull();
    pinch.up(1);
    expect(pinch.blocked).toBe(false);
  });

  it('zoom by how far apart they go, about their middle', () => {
    const pinch = new Pinch();
    pinch.down(1, [100, 100]);
    expect(pinch.down(2, [200, 100])).toBe(true);
    const change = pinch.move(2, [300, 100])!;
    expect(change.factor).toBeCloseTo(2);
    expect(change.at).toEqual([200, 100]);
    expect(change.dx).toBeCloseTo(50);
    expect(change.dy).toBe(0);
  });

  it('pan when both move the same way, with no zoom in all', () => {
    const pinch = new Pinch();
    pinch.down(1, [100, 100]);
    pinch.down(2, [200, 100]);
    // Each finger is heard on its own, so one step alone may stretch them a little; both together do not.
    const first = pinch.move(1, [100, 140])!;
    const second = pinch.move(2, [200, 140])!;
    expect(first.factor * second.factor).toBeCloseTo(1);
    expect(first.dy + second.dy).toBeCloseTo(40 / 2 + 40 / 2);
    expect(second.at).toEqual([150, 140]);
  });

  it('take back what the first finger began, and keep the board still until both lift', () => {
    const pinch = new Pinch();
    pinch.down(1, [100, 100]);
    pinch.down(2, [200, 100]);
    pinch.up(2);
    // One finger is left, and it is not a new press.
    expect(pinch.blocked).toBe(true);
    expect(pinch.move(1, [150, 150])).toBeNull();
    expect(pinch.down(3, [10, 10])).toBe(true);
    pinch.up(1);
    pinch.up(3);
    expect(pinch.blocked).toBe(false);
    expect(pinch.down(4, [5, 5])).toBe(false);
  });

  it('do not divide by nothing when they touch', () => {
    const pinch = new Pinch();
    pinch.down(1, [100, 100]);
    pinch.down(2, [100, 100]);
    expect(pinch.move(2, [100, 100])!.factor).toBe(1);
    expect(pinch.move(2, [140, 100])!.factor).toBe(1);
  });

  it('are not confused by a third finger', () => {
    const pinch = new Pinch();
    pinch.down(1, [0, 0]);
    pinch.down(2, [100, 0]);
    pinch.down(3, [500, 500]);
    expect(pinch.move(3, [600, 600])).toBeNull();
    expect(pinch.move(2, [200, 0])!.factor).toBeCloseTo(2);
  });
});
