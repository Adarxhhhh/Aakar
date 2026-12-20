/**
 * Autosave (section 12.2): 500 ms after the last change, at least every 5 seconds while changes keep
 * coming, in one transaction, in idle time. Only elements whose version changed are written.
 */
import type { Element, Engine } from '../engine/index.ts';
import { shownPictures } from '../files/aakar.ts';
import type { AppState, Picture } from '../files/board.ts';
import { LostBoard, writeChanges, writeOnClose, type Changes, type Viewport } from './boards.ts';
import type { AakarDB, BoardRow } from './db.ts';

export const SAVE_TIMING = { quiet: 500, longest: 5000, idle: 200, retry: 5000 } as const;

export interface View {
  appState: AppState;
  viewport: Viewport;
}

export interface SaverOptions {
  db: AakarDB;
  /** The board's own row, as it now is. */
  board: () => BoardRow;
  owner: string;
  engine: Engine;
  view: () => View;
  /** The pictures already stored, with when each was added. */
  stored: readonly Picture[];
  now: () => number;
  /** `content` is false when only the view was written. */
  saved: (at: number, content: boolean) => void;
  failed: (error: unknown) => void;
  /** Another tab has taken the board. */
  lost: () => void;
}

const stampOf = (element: Element) => `${element.version}:${element.versionNonce}`;

/** Runs when the browser has a moment, or soon anyway. */
const whenIdle = (work: () => void): void => {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(work, { timeout: SAVE_TIMING.idle });
  else setTimeout(work, 0);
};

export class Saver {
  private readonly dirty = new Set<string>();
  private readonly written = new Map<string, string>();
  private readonly pictures: Map<string, number>;
  private view: string;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** When the oldest unsaved change was made. */
  private since: number | null = null;
  private stopped = false;
  private last: Promise<void> = Promise.resolve();
  /** How to take back each write that has not yet been confirmed. */
  private readonly unconfirmed = new Set<() => void>();
  private readonly unsubscribe: () => void;

  constructor(private readonly options: SaverOptions) {
    const { engine, stored } = options;
    this.pictures = new Map(stored.map((picture) => [picture.id, picture.created]));
    this.view = JSON.stringify(options.view());
    for (const element of engine.elements()) this.written.set(element.id, stampOf(element));
    this.unsubscribe = engine.subscribe(({ changed }) => {
      if (!changed.size) return;
      for (const id of changed) this.dirty.add(id);
      this.schedule();
    });
  }

  /** When a stored picture was added. */
  addedAt(id: string): number | undefined {
    return this.pictures.get(id);
  }

  /** Call when the view may have moved. */
  viewChanged(): void {
    if (JSON.stringify(this.options.view()) !== this.view) this.schedule();
  }

  get pending(): boolean {
    return this.dirty.size > 0 || JSON.stringify(this.options.view()) !== this.view;
  }

  /** Saves what is outstanding now, without waiting for a quiet moment. */
  flush(): Promise<void> {
    this.clearTimer();
    this.since = null;
    if (!this.stopped && this.pending) this.last = this.write();
    return this.last;
  }

  /** For a page that is closing: writes, without waiting, all that is not known to be stored. */
  closing(): void {
    if (this.stopped) return;
    // A write still under way may die with the page, so it is made again.
    for (const undo of this.unconfirmed) undo();
    this.unconfirmed.clear();
    this.clearTimer();
    this.since = null;
    if (!this.pending) return;
    const { db, board, owner } = this.options;
    const { changes, undo } = this.collect();
    try {
      writeOnClose(db, board(), owner, changes);
      this.options.saved(changes.updatedAt ?? this.options.now(), changes.updatedAt !== null);
    } catch (error) {
      undo();
      this.options.failed(error);
    }
  }

  stop(): void {
    this.stopped = true;
    this.clearTimer();
    this.unsubscribe();
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private schedule(delay?: number): void {
    if (this.stopped) return;
    const now = this.options.now();
    this.since ??= now;
    const latest = this.since + SAVE_TIMING.longest - SAVE_TIMING.idle - now;
    this.clearTimer();
    this.timer = setTimeout(
      () => whenIdle(() => void this.flush()),
      delay ?? Math.max(0, Math.min(SAVE_TIMING.quiet, latest)),
    );
  }

  /** The changed elements, as those to write and those to remove. */
  private collectElements(ids: readonly string[]): { put: Element[]; remove: string[]; images: boolean } {
    const put: Element[] = [];
    const remove: string[] = [];
    let images = false;
    for (const id of ids) {
      const element = this.options.engine.get(id);
      if (!element) continue;
      images ||= element.type === 'image';
      if (element.isDeleted) {
        this.written.delete(id);
        remove.push(id);
      } else if (this.written.get(id) !== stampOf(element)) {
        this.written.set(id, stampOf(element));
        put.push(element);
      }
    }
    return { put, remove, images };
  }

  /** The pictures now shown that are not stored, and the stored ones no longer shown. */
  private collectPictures(): { addFiles: Picture[]; removeFiles: string[] } {
    const { engine, now } = this.options;
    const addFiles: Picture[] = [];
    const removeFiles: string[] = [];
    const shown = new Set(shownPictures(engine.elements()));
    for (const id of shown) {
      const file = this.pictures.has(id) ? undefined : engine.file(id);
      if (file) addFiles.push({ ...file, created: now() });
    }
    for (const id of this.pictures.keys()) if (!shown.has(id)) removeFiles.push(id);
    return { addFiles, removeFiles };
  }

  private collect(): { changes: Changes; undo: () => void } {
    const { now } = this.options;
    const ids = [...this.dirty];
    const { put, remove, images } = this.collectElements(ids);
    this.dirty.clear();
    const { addFiles, removeFiles } = images ? this.collectPictures() : { addFiles: [], removeFiles: [] };
    const dropped = removeFiles.map((id) => [id, this.pictures.get(id)!] as const);
    for (const file of addFiles) this.pictures.set(file.id, file.created);
    for (const id of removeFiles) this.pictures.delete(id);

    const current = this.options.view();
    const before = this.view;
    this.view = JSON.stringify(current);
    const content = put.length + remove.length > 0;

    return {
      changes: { put, remove, addFiles, removeFiles, view: current, updatedAt: content ? now() : null },
      /** Puts it all back to be tried again. */
      undo: () => {
        for (const id of ids) {
          this.written.delete(id);
          this.dirty.add(id);
        }
        for (const file of addFiles) this.pictures.delete(file.id);
        for (const [id, created] of dropped) this.pictures.set(id, created);
        this.view = before;
      },
    };
  }

  private async write(): Promise<void> {
    const { db, board, owner } = this.options;
    const { changes, undo } = this.collect();
    this.unconfirmed.add(undo);
    try {
      await writeChanges(db, board().id, owner, changes);
      this.unconfirmed.delete(undo);
      this.options.saved(changes.updatedAt ?? this.options.now(), changes.updatedAt !== null);
    } catch (error) {
      this.unconfirmed.delete(undo);
      undo();
      if (error instanceof LostBoard) {
        this.stop();
        this.options.lost();
      } else {
        this.options.failed(error);
        this.schedule(SAVE_TIMING.retry);
      }
    }
  }
}
