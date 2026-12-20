/**
 * Optional folder sync (section 12.3): each board is also written as a `.aakar` file into a folder the
 * user picks, so that it can be kept in git or a synced drive. A file that something else has changed
 * is never overwritten without asking.
 */
import { FILE_LIMIT, ImportError, readAakar, writeAakar } from '../files/aakar.ts';
import { fileName } from '../files/archive.ts';
import type { BoardData } from '../files/board.ts';
import { logError } from '../shared/logger.ts';
import { createBoard, readBoard } from './boards.ts';
import type { AakarDB } from './db.ts';

export const FOLDER_DELAY = 2000;

/** The folder the user picked, as much of it as this needs. */
export interface Folder {
  readonly name: string;
  /** Whether it may be read and written now, without asking. */
  granted(): Promise<boolean>;
  /** Asks the user; only works from a click. */
  ask(): Promise<boolean>;
  /** The `.aakar` files at the top of the folder. */
  list(): Promise<File[]>;
  /** Returns the time the file then has. */
  write(name: string, text: string): Promise<number>;
  remove(name: string): Promise<void>;
}

export interface FolderSystem {
  /** Shows the browser's folder picker; null if the user backs out. */
  pick(): Promise<unknown>;
  /** Makes a folder of a handle, either just picked or read back from the database. */
  open(handle: unknown): Folder;
}

export interface FolderState {
  /** `paused`: the browser wants to be asked again before the folder can be used. */
  status: 'unsupported' | 'off' | 'paused' | 'on';
  name: string;
  /** The last write did not work. */
  failed: boolean;
}

/** A board file in the folder that is not among the boards here. */
export interface FolderFile {
  name: string;
  modified: number;
}

const KEY = 'folder';

const idOf = (name: string): string | null => /-([\w-]{21})\.aakar$/.exec(name)?.[1] ?? null;

/** A board as text, leaving out the times, to tell whether two copies hold the same. */
const contentOf = (data: BoardData) => writeAakar({ ...data, createdAt: 0, updatedAt: 0 }, new Date(0));

async function readFile(file: File, now: number): Promise<BoardData> {
  if (file.size > FILE_LIMIT) throw new ImportError('size');
  return readAakar(await file.text(), now);
}

export interface FolderOptions {
  db: AakarDB;
  system: FolderSystem | undefined;
  now: () => number;
  id: () => string;
  changed: (state: FolderState) => void;
  /** Something else has changed the file of this board, and it differs from the copy here. */
  conflict: (boardId: string) => void;
  delay?: number;
}

export class FolderSync {
  private state: FolderState;
  private folder: Folder | null = null;
  private readonly waiting = new Map<string, ReturnType<typeof setTimeout>>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: FolderOptions) {
    this.state = { status: options.system ? 'off' : 'unsupported', name: '', failed: false };
  }

  current = (): FolderState => this.state;

  /** Picks up the folder chosen before. */
  async restore(): Promise<void> {
    const { db, system } = this.options;
    const handle = (await db.settings.get(KEY))?.value;
    if (!system || !handle) return this.set({});
    this.folder = system.open(handle);
    const granted = await this.folder.granted();
    this.set({ status: granted ? 'on' : 'paused', name: this.folder.name });
    if (granted) await this.syncAll();
  }

  async choose(): Promise<void> {
    const { db, system } = this.options;
    const handle = await system?.pick();
    if (!system || !handle) return;
    await this.inTurn(async () => {
      // What was known of another folder's files says nothing about this one.
      await db.mirrored.clear();
      await db.settings.put({ key: KEY, value: handle });
      this.folder = system.open(handle);
      this.set({ status: 'on', name: this.folder.name, failed: false });
    });
    await this.syncAll();
  }

  async reconnect(): Promise<void> {
    if (!this.folder || !(await this.folder.ask())) return;
    this.set({ status: 'on', failed: false });
    await this.syncAll();
  }

  /** Stops writing to the folder. The files already there stay. */
  async forget(): Promise<void> {
    this.stop();
    await this.inTurn(async () => {
      this.folder = null;
      await this.options.db.mirrored.clear();
      await this.options.db.settings.delete(KEY);
      this.set({ status: 'off', name: '', failed: false });
    });
  }

  /** A board was changed; its file is written a little later. */
  touch(boardId: string): void {
    if (this.state.status !== 'on') return;
    clearTimeout(this.waiting.get(boardId));
    const timer = setTimeout(() => {
      this.waiting.delete(boardId);
      void this.sync(boardId);
    }, this.options.delay ?? FOLDER_DELAY);
    this.waiting.set(boardId, timer);
  }

  /** Writes whatever is waiting, without the delay. */
  async flush(): Promise<void> {
    const ids = [...this.waiting.keys()];
    this.stop();
    await Promise.all(ids.map((id) => this.sync(id)));
  }

  stop(): void {
    for (const timer of this.waiting.values()) clearTimeout(timer);
    this.waiting.clear();
  }

  /** Brings the folder up to date with one board, or says that the two have gone different ways. */
  sync(boardId: string): Promise<void> {
    return this.inTurn(async () => {
      const { db } = this.options;
      const folder = this.folder;
      if (!folder || this.state.status !== 'on') return;
      const data = await readBoard(db, boardId);
      if (!data) return;
      const record = await db.mirrored.get(boardId);
      const found = await this.find(folder, boardId, record?.name);
      const untouched = found !== null && found.lastModified === record?.modified;
      if (found && !untouched && !(await this.same(found, data))) {
        this.options.conflict(boardId);
        return;
      }
      // A file the user named is written under that name; ours follow the board's.
      const name = record && idOf(record.name) !== boardId ? record.name : fileName(data.meta.title, boardId);
      if (untouched && record.updatedAt === data.updatedAt && found.name === name) return;
      const modified = await folder.write(name, writeAakar(data, new Date(this.options.now())));
      // Only a file this app wrote is ever removed, when the board's new name has taken its place.
      if (found && found.name !== name && found.name === record?.name) await folder.remove(found.name);
      await db.mirrored.put({ boardId, name, modified, updatedAt: data.updatedAt });
    });
  }

  /**
   * Gives the folder's copy, checked like any import, to replace the board here. Nothing is written to
   * the folder meanwhile, so the copy chosen cannot be written over by the one it replaces.
   */
  adopt(boardId: string, replace: (data: BoardData) => Promise<void>): Promise<void> {
    return this.alone(async () => {
      const { db, now } = this.options;
      if (!this.folder) return;
      const found = await this.find(this.folder, boardId, (await db.mirrored.get(boardId))?.name);
      if (!found) return;
      const data = await readFile(found, now());
      await replace(data);
      const { name, lastModified: modified } = found;
      await db.mirrored.put({ boardId, name, modified, updatedAt: data.updatedAt });
    });
  }

  /** Writes the copy here over the one in the folder, which the user has chosen to give up. */
  async keep(boardId: string): Promise<void> {
    const { db } = this.options;
    if (!this.folder) return;
    const found = await this.find(this.folder, boardId, (await db.mirrored.get(boardId))?.name);
    if (found) {
      await db.mirrored.put({ boardId, name: found.name, modified: found.lastModified, updatedAt: -1 });
    }
    await this.sync(boardId);
  }

  /** The board files in the folder that are not boards here yet. */
  async others(): Promise<FolderFile[]> {
    const { db } = this.options;
    if (!this.folder || this.state.status !== 'on') return [];
    const files = await this.folder.list();
    const known = new Set(await db.boards.toCollection().primaryKeys());
    const written = new Set((await db.mirrored.toArray()).map(({ name }) => name));
    return files
      .filter(({ name }) => !written.has(name) && !known.has(idOf(name) ?? ''))
      .map(({ name, lastModified }) => ({ name, modified: lastModified }))
      .sort((a, b) => b.modified - a.modified);
  }

  /** Takes a file from the folder into the boards here, and returns its id. */
  async take(name: string): Promise<string | null> {
    const { db, now, id } = this.options;
    const file = (await this.folder?.list())?.find((candidate) => candidate.name === name);
    if (!file) return null;
    const data = await readFile(file, now());
    const named = idOf(name);
    const boardId = named && !(await db.boards.get(named)) ? named : id();
    await createBoard(db, boardId, data);
    // A copy of a board that is already here gets a file of its own, and leaves this one be.
    if (boardId === named || named === null) {
      await db.mirrored.put({ boardId, name, modified: file.lastModified, updatedAt: data.updatedAt });
    }
    return boardId;
  }

  private async syncAll(): Promise<void> {
    for (const boardId of await this.options.db.boards.toCollection().primaryKeys()) {
      await this.sync(boardId);
    }
  }

  /** The file last written for a board, or failing that the newest one that bears its id. */
  private async find(folder: Folder, boardId: string, known?: string): Promise<File | null> {
    const files = await folder.list();
    const recorded = files.find(({ name }) => name === known);
    if (recorded) return recorded;
    const matches = files.filter(({ name }) => idOf(name) === boardId);
    matches.sort((a, b) => b.lastModified - a.lastModified);
    return matches[0] ?? null;
  }

  private async same(file: File, data: BoardData): Promise<boolean> {
    try {
      return contentOf(await readFile(file, this.options.now())) === contentOf(data);
    } catch {
      // Half written by something else, or damaged: not to be written over unasked.
      return false;
    }
  }

  /** One thing at a time, here and across tabs. */
  private alone(work: () => Promise<void>): Promise<void> {
    const locked = async (): Promise<void> => {
      if (typeof navigator === 'object' && navigator.locks) {
        await navigator.locks.request('aakar-folder', work);
      } else await work();
    };
    const next = this.queue.then(locked);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** The same for writing, where a failure is shown rather than thrown. */
  private inTurn(work: () => Promise<void>): Promise<void> {
    return this.alone(work).then(
      () => {
        if (this.state.failed) this.set({ failed: false });
      },
      async (error: unknown) => {
        logError('folder sync failed', error);
        const granted = await this.folder?.granted().catch(() => false);
        this.set(granted === false ? { status: 'paused' } : { failed: true });
      },
    );
  }

  private set(patch: Partial<FolderState>): void {
    this.state = { ...this.state, ...patch };
    this.options.changed(this.state);
  }
}
