/** One tab per board (section 12.2), with the Web Locks API. */

export interface Held {
  release(): void;
  /** Settles if another tab takes the board by force. */
  lost: Promise<void>;
}

const never = new Promise<void>(() => undefined);

type How = { steal?: boolean; ifAvailable?: boolean; signal?: AbortSignal };

function request(locks: LockManager, name: string, how: How): Promise<Held | null> {
  return new Promise((answer) => {
    let release!: () => void;
    const released = new Promise<void>((done) => (release = done));
    let lose!: () => void;
    const lost = new Promise<void>((done) => (lose = done));
    let taken = false;
    locks
      .request(name, how, (lock) => {
        // With `ifAvailable`, no lock means that somebody else has it.
        if (!lock) return answer(null);
        taken = true;
        answer({ release, lost });
        return released;
      })
      .catch(() => {
        if (taken) lose();
        else answer(null);
      });
  });
}

/**
 * Null if another tab holds the board. A short wait covers a reload, where the old page may not have
 * let go yet. `steal` takes it from a tab that does not answer.
 */
export async function holdBoard(id: string, { steal = false, wait = 500 } = {}): Promise<Held | null> {
  const locks = globalThis.navigator?.locks;
  if (!locks) return { release: () => undefined, lost: never };
  const name = `aakar.board.${id}`;
  if (steal) return request(locks, name, { steal });
  // A free board is taken without a timer, which a busy machine could let run out first.
  return (
    (await request(locks, name, { ifAvailable: true })) ??
    request(locks, name, { signal: AbortSignal.timeout(wait) })
  );
}
