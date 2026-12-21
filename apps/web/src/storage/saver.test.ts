import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setup } from '../engine/testing.ts';
import { DEFAULT_APP_STATE, newMeta } from '../files/board.ts';
import type { AakarDB } from './db.ts';
import { Saver } from './saver.ts';

beforeEach(() => vi.useFakeTimers({ now: 0 }));
afterEach(() => vi.useRealTimers());

/** A saver over a database that only records what it is asked to write. */
function saving() {
  const kit = setup();
  const written: { at: number; ids: string[] }[] = [];
  let fail = false;
  let batch: string[] = [];
  const nothing = async () => undefined;
  const db = {
    boards: { update: nothing },
    scenes: { get: async () => ({ owner: 'me' }), update: nothing },
    elements: {
      bulkPut: async (rows: { id: string }[]) => {
        batch = rows.map((row) => row.id);
      },
      bulkDelete: nothing,
    },
    files: { bulkPut: nothing, bulkDelete: nothing },
    transaction: async (_mode: string, _tables: unknown, work: () => Promise<unknown>) => {
      await work();
      if (fail) throw new Error('disk full');
      written.push({ at: Date.now(), ids: batch });
    },
  } as unknown as AakarDB;
  const failed = vi.fn();
  const saver = new Saver({
    db,
    board: () => ({ id: 'b', meta: newMeta('b'), createdAt: 0, updatedAt: 0 }),
    owner: 'me',
    engine: kit.engine,
    view: () => ({ appState: DEFAULT_APP_STATE, viewport: { scrollX: 0, scrollY: 0, zoom: 1 } }),
    stored: [],
    now: () => Date.now(),
    saved: () => undefined,
    failed,
    lost: () => undefined,
  });
  const move = (id: string) => kit.engine.dispatch({ type: 'moveElements', ids: [id], dx: 1, dy: 0 });
  return { ...kit, saver, written, failed, move, break: (broken: boolean) => (fail = broken) };
}

describe('autosave', () => {
  it('waits for a quiet moment', async () => {
    const { rect, written } = saving();
    rect(0, 0);
    await vi.advanceTimersByTimeAsync(499);
    expect(written).toEqual([]);
    await vi.advanceTimersByTimeAsync(2);
    expect(written).toHaveLength(1);
  });

  it('saves at least every five seconds while changes keep coming', async () => {
    const { rect, move, written } = saving();
    const { id } = rect(0, 0);
    for (let i = 0; i < 30; i++) {
      await vi.advanceTimersByTimeAsync(400);
      move(id);
    }
    expect(written.length).toBeGreaterThanOrEqual(2);
    expect(written[0]!.at).toBeLessThanOrEqual(5000);
    // A change made just after a save waits no more than five seconds itself.
    expect(written[1]!.at - written[0]!.at).toBeLessThanOrEqual(5000 + 400);
  });

  it('writes only the elements that changed', async () => {
    const { rect, move, saver, written } = saving();
    const a = rect(0, 0);
    const b = rect(200, 0);
    await saver.flush();
    move(b.id);
    await saver.flush();
    expect(written.map((write) => write.ids)).toEqual([[a.id, b.id], [b.id]]);
    await saver.flush();
    expect(written).toHaveLength(2);
  });

  it('tries again with everything if a write fails', async () => {
    const { rect, saver, written, failed, break: broken } = saving();
    const { id } = rect(0, 0);
    broken(true);
    await saver.flush();
    expect(failed).toHaveBeenCalledTimes(1);
    expect(saver.pending).toBe(true);
    broken(false);
    await vi.advanceTimersByTimeAsync(5001);
    expect(written.map((write) => write.ids)).toEqual([[id]]);
    expect(saver.pending).toBe(false);
  });
});

describe('the cost of a save (section 14.2)', () => {
  // The database here does no work, so what is timed is the part that the page's own thread must do: finding what
  // changed among 2,000 elements and putting it together. The browser writes it to disk on its own thread.
  it('is under 20 ms of the page thread for a change among 2,000 elements, and for fifty', async () => {
    vi.useRealTimers();
    const { rect, move, saver, engine } = saving();
    const ids = Array.from({ length: 2000 }, (_, i) => rect((i % 50) * 20, Math.floor(i / 50) * 20).id);
    await saver.flush();
    const timed = async (change: () => void) => {
      change();
      const started = performance.now();
      await saver.flush();
      return performance.now() - started;
    };
    // The first run warms the code up, as a page that has been open a while would have.
    await timed(() => move(ids[0]!));
    const one = await timed(() => move(ids[1]!));
    const fifty = await timed(() =>
      engine.dispatch({ type: 'moveElements', ids: ids.slice(100, 150), dx: 1, dy: 0 }),
    );
    expect(one).toBeLessThan(20);
    expect(fifty).toBeLessThan(20);
  });
});
