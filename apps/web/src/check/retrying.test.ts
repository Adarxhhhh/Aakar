import { describe, expect, it, vi } from 'vitest';
import { retrying } from './embed.ts';

describe('retrying', () => {
  it('goes on after a failure that passes', async () => {
    const attempt = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('Failed to fetch'))
      .mockResolvedValue('loaded');
    await expect(retrying(attempt, 3, 0)).resolves.toBe('loaded');
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  it('gives up after the last try, with its error', async () => {
    const attempt = vi.fn<() => Promise<string>>().mockRejectedValue(new Error('Failed to fetch'));
    await expect(retrying(attempt, 3, 0)).rejects.toThrow('Failed to fetch');
    expect(attempt).toHaveBeenCalledTimes(3);
  });

  it('does not try again once it has worked', async () => {
    const attempt = vi.fn<() => Promise<number>>().mockResolvedValue(1);
    await retrying(attempt, 3, 0);
    expect(attempt).toHaveBeenCalledTimes(1);
  });
});
