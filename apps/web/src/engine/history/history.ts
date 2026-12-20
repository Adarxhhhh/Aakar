/** Undo and redo over deltas, never full snapshots (section 4.9 and architecture rule 3). */
export type Patch = Record<string, unknown>;

export interface Delta {
  before: Patch;
  after: Patch;
}

export interface Entry {
  label: string;
  deltas: Map<string, Delta>;
  selectionBefore: readonly string[];
  selectionAfter: readonly string[];
}

export const HISTORY_LIMIT = 500;

/** Folds a later change into an entry: the first `before` and the last `after` win. */
export function mergeDelta(deltas: Map<string, Delta>, id: string, next: Delta): void {
  const existing = deltas.get(id);
  if (!existing) {
    deltas.set(id, next);
    return;
  }
  existing.before = { ...next.before, ...existing.before };
  existing.after = { ...existing.after, ...next.after };
}

export class History {
  private readonly past: Entry[] = [];
  private future: Entry[] = [];

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  push(entry: Entry): void {
    this.past.push(entry);
    if (this.past.length > HISTORY_LIMIT) this.past.shift();
    this.future = [];
  }

  undo(): Entry | undefined {
    const entry = this.past.pop();
    if (entry) this.future.push(entry);
    return entry;
  }

  redo(): Entry | undefined {
    const entry = this.future.pop();
    if (entry) this.past.push(entry);
    return entry;
  }
}
