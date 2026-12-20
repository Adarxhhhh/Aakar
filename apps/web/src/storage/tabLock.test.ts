import { afterEach, describe, expect, it, vi } from 'vitest';
import { holdBoard } from './tabLock.ts';

afterEach(() => vi.restoreAllMocks());

describe('holding a board', () => {
  it('takes a free board even when the wait is over before the browser answers', async () => {
    // What a very busy machine does: the timer wins the race against the grant.
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => AbortSignal.abort());
    const held = await holdBoard('free');
    expect(held).not.toBeNull();
    held!.release();
  });

  it('says so when another holder keeps the board', async () => {
    const first = await holdBoard('busy');
    expect(await holdBoard('busy', { wait: 20 })).toBeNull();
    first!.release();
  });

  it('waits for a holder that lets go, as a reloaded page does', async () => {
    const first = await holdBoard('passing');
    setTimeout(() => first!.release(), 20);
    const second = await holdBoard('passing', { wait: 1000 });
    expect(second).not.toBeNull();
    second!.release();
  });

  it('can be taken by force, which the holder hears of', async () => {
    const first = await holdBoard('taken');
    const second = await holdBoard('taken', { steal: true });
    await expect(first!.lost).resolves.toBeUndefined();
    second!.release();
  });
});
