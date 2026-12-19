import { expect, it } from 'vitest';
import { isFramed } from './framing';

it('detects a frame', () => {
  const page = {};
  expect(isFramed({ self: page, top: page })).toBe(false);
  expect(isFramed({ self: page, top: {} })).toBe(true);
});
