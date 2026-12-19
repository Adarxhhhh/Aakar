import { describe, expect, it, vi } from 'vitest';
import { logError, mask } from './logger';

describe('logger', () => {
  it.each([
    ['Authorization: Bearer abcdef123456789', 'abcdef123456789'],
    ['key sk-proj-ABCDEFGH12345678', 'ABCDEFGH12345678'],
    ['AIzaSyA1234567890abcdefghijklm', 'SyA1234567890'],
    ['ghp_abcdefghijklmnopqrstuvwxyz0123', 'abcdefghijklmnopqrstuvwxyz'],
    ['eyJhbGciOi.eyJzdWIiOi.SflKxwRJSM', 'SflKxwRJSM'],
    ['{"api_key":"hunter2hunter2"}', 'hunter2'],
    ['/path?token=abc123&x=1', 'abc123'],
  ])('masks %s', (input, secret) => {
    expect(mask(input)).not.toContain(secret);
  });

  it('leaves ordinary text alone', () => {
    expect(mask('The cache node has no replicas')).toBe('The cache node has no replicas');
  });

  it('does not print objects, which could hold board content', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    logError('save failed', { notes: 'private board text' });
    expect(spy).toHaveBeenCalledWith('save failed - object');
    spy.mockRestore();
  });
});
