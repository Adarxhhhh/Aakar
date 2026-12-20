/** One tab per board (section 12.2), with the Web Locks API. */

export interface Held {
  release(): void;
  /** Settles if another tab takes the board by force. */
  lost: Promise<void>;
}

const never = new Promise<void>(() => undefined);

/**
 * Null if another tab holds the board. A short wait covers a reload, where the old page may not have
 * let go yet. `steal` takes it from a tab that does not answer.
 */
export function holdBoard(id: string, { steal = false, wait = 500 } = {}): Promise<Held | null> {
  const locks = globalThis.navigator?.locks;
  if (!locks) return Promise.resolve({ release: () => undefined, lost: never });
  return new Promise((answer) => {
    let release!: () => void;
    const released = new Promise<void>((done) => (release = done));
    let lose!: () => void;
    const lost = new Promise<void>((done) => (lose = done));
    let taken = false;
    locks
      .request(`aakar.board.${id}`, steal ? { steal } : { signal: AbortSignal.timeout(wait) }, () => {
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
