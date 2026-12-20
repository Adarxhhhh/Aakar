/**
 * Which board this tab has open, and everything about keeping it: loading, autosave, the tab lock,
 * import and export. No React, so it can be tested without a browser.
 */
import type { Editor } from '../editor/editor.ts';
import { GRID, type Environment } from '../engine/index.ts';
import { FILE_LIMIT, ImportError, readAakar, shownPictures, writeAakar } from '../files/aakar.ts';
import {
  ARCHIVE_LIMITS,
  fileName,
  isArchive,
  readArchive,
  writeArchive,
  type Settings,
} from '../files/archive.ts';
import { emptyBoard, type BoardData } from '../files/board.ts';
import { logError } from '../shared/logger.ts';
import {
  claimBoard,
  createBoard,
  listBoards,
  readBoard,
  renameBoard,
  type BoardSummary,
  type StoredBoard,
} from './boards.ts';
import { openChannel, type Channel, type Message } from './channel.ts';
import { AakarDB } from './db.ts';
import { Saver, type View } from './saver.ts';
import { holdBoard, type Held } from './tabLock.ts';

/** `blocked`: another tab has the board. `damaged`: what is stored cannot be read. */
export type Status = 'opening' | 'ready' | 'blocked' | 'readonly' | 'damaged';

/** Something to tell the user; `key` names a sentence in the locale file. */
export interface Notice {
  key: string;
  values?: Record<string, number | string>;
}

export interface SessionState {
  status: Status;
  boardId: string | null;
  title: string;
  /** False when the browser will not store anything; boards then last as long as the page. */
  storable: boolean;
  savedAt: number | null;
  failed: boolean;
  usage: { used: number; quota: number } | null;
  notice: Notice | null;
  /** Counts changes to the list of boards, so that anything showing it can look again. */
  listed: number;
}

export interface SessionOptions {
  editor: Editor;
  env: Environment;
  /** The name a new board gets. */
  untitled: string;
  preferences: { read(): Settings; apply(settings: Settings): void };
  database?: string;
  storage?: Pick<StorageManager, 'estimate' | 'persist' | 'persisted'>;
  /** Told which board is open, so that a reload opens it again. */
  opened?: (id: string) => void;
}

/** Above this share of the space the browser allows, the user is warned. */
export const NEARLY_FULL = 0.8;

export class Session {
  private state: SessionState = {
    status: 'opening',
    boardId: null,
    title: '',
    storable: true,
    savedAt: null,
    failed: false,
    usage: null,
    notice: null,
    listed: 0,
  };
  private readonly listeners = new Set<() => void>();
  private db: AakarDB | null = null;
  private channel: Channel | null = null;
  private saver: Saver | null = null;
  private lock: Held | null = null;
  /** The parts of the open board that the editor does not hold. */
  private board: BoardData;
  private stopWatching: (() => void) | null = null;
  private starting: Promise<void> | null = null;
  /** Opening, closing and importing happen one at a time. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: SessionOptions) {
    this.board = emptyBoard(options.untitled, 0);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  current = (): SessionState => this.state;

  /** Opens the wanted board, or else the last one, or a new one. Safe to call twice. */
  start(wanted?: string | null): Promise<void> {
    this.starting ??= this.inTurn(async () => {
      this.options.editor.setReadOnly(true);
      try {
        const db = new AakarDB(this.options.database);
        await db.open();
        this.db = db;
      } catch (error) {
        logError('storage unavailable', error);
        this.set({ storable: false });
        this.show(emptyBoard(this.options.untitled, this.options.env.now()), null);
        this.set({ status: 'ready', boardId: this.options.env.id() });
        return;
      }
      this.channel = openChannel(this.db.name, (message) => this.receive(message));
      try {
        await this.openBoard(await this.boardToStartWith(wanted));
      } catch (error) {
        // Better an unsaved board than none: the page must never sit waiting.
        logError('board could not be opened', error);
        this.db = null;
        this.set({ storable: false });
        this.show(emptyBoard(this.options.untitled, this.options.env.now()), null);
        this.set({ status: 'ready', boardId: this.options.env.id() });
      }
    });
    return this.starting;
  }

  open(id: string): Promise<void> {
    return this.inTurn(async () => {
      if (id !== this.state.boardId) await this.openBoard(id);
    });
  }

  newBoard(): Promise<void> {
    return this.inTurn(async () => {
      const data = emptyBoard(this.options.untitled, this.options.env.now());
      if (!this.db) {
        this.show(data, null);
        this.set({ boardId: this.options.env.id() });
        return;
      }
      const id = this.options.env.id();
      await createBoard(this.db, id, data);
      this.boardsChanged();
      await this.openBoard(id);
    });
  }

  async boards(): Promise<BoardSummary[]> {
    return this.db ? listBoards(this.db) : [];
  }

  async rename(title: string): Promise<void> {
    const { boardId, status } = this.state;
    const name = title.trim().slice(0, 200) || this.options.untitled;
    if (status !== 'ready' || !boardId || name === this.board.meta.title) return;
    const updatedAt = this.options.env.now();
    this.board = { ...this.board, updatedAt, meta: { ...this.board.meta, title: name } };
    this.set({ title: name });
    if (!this.db) return;
    await renameBoard(this.db, boardId, name, updatedAt);
    this.boardsChanged();
  }

  /** The open board as a `.aakar` file. */
  async exportBoard(): Promise<{ name: string; blob: Blob }> {
    const { editor, env } = this.options;
    editor.finish();
    await this.flush();
    const text = writeAakar(this.snapshot(), new Date(env.now()));
    const blob = new Blob([text], { type: 'application/json' });
    if (blob.size > FILE_LIMIT) this.set({ notice: { key: 'file.tooBigToImport' } });
    return { name: fileName(this.board.meta.title, this.state.boardId ?? env.id()), blob };
  }

  /** Every board, and the preferences, as one `.zip`. */
  async exportAll(): Promise<{ name: string; blob: Blob }> {
    const { editor, env, preferences } = this.options;
    editor.finish();
    await this.flush();
    const boards: { id: string; title: string; text: string }[] = [];
    let unreadable = 0;
    const date = new Date(env.now());
    for (const { id, title } of await this.boards()) {
      try {
        const data = await readBoard(this.db!, id);
        if (data) boards.push({ id, title, text: writeAakar(data, date) });
      } catch (error) {
        logError('board left out of export', error);
        unreadable += 1;
      }
    }
    if (unreadable) this.set({ notice: { key: 'file.leftOut', values: { count: unreadable } } });
    const zip = writeArchive(boards, preferences.read());
    return {
      name: `aakar-${date.toISOString().slice(0, 10)}.zip`,
      blob: new Blob([zip], { type: 'application/zip' }),
    };
  }

  /** Takes in a `.aakar` file as a new board, or a `.zip` of everything. Nothing is overwritten. */
  importFile(file: Blob): Promise<void> {
    return this.inTurn(async () => {
      this.set({ notice: null });
      try {
        const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
        if (isArchive(head)) await this.importArchive(file);
        else await this.importBoard(file);
      } catch (error) {
        if (!(error instanceof ImportError)) logError('import failed', error);
        const problem = error instanceof ImportError ? error.problem : 'failed';
        this.set({ notice: { key: `file.refused.${problem}` } });
      }
    });
  }

  /** Asks the tab that has the board to give it up, and takes it. */
  takeOver(): Promise<void> {
    return this.inTurn(async () => {
      const id = this.state.boardId;
      if (!id || (this.state.status !== 'blocked' && this.state.status !== 'readonly')) return;
      this.channel?.post({ type: 'release', boardId: id });
      // A tab that is frozen or stuck cannot answer, so after a while the board is taken anyway.
      const held = (await holdBoard(id, { wait: 1500 })) ?? (await holdBoard(id, { steal: true }));
      if (held) await this.loadHeld(id, held);
    });
  }

  openReadOnly(): Promise<void> {
    return this.inTurn(async () => {
      if (this.state.status !== 'blocked') return;
      await this.look(this.state.boardId!);
    });
  }

  dismissNotice(): void {
    this.set({ notice: null });
  }

  /** Saves anything outstanding now. */
  flush(): Promise<void> {
    return this.saver?.flush() ?? Promise.resolve();
  }

  /** Saves as the page closes, when there is no time to wait for anything. */
  closing(): void {
    this.saver?.closing();
  }

  async dispose(): Promise<void> {
    await this.queue;
    await this.close();
    this.channel?.close();
    this.db?.close();
  }

  private inTurn(work: () => Promise<void>): Promise<void> {
    const next = this.queue.then(work).catch((error: unknown) => {
      logError('storage operation failed', error);
      this.set({ notice: { key: 'save.failed' }, failed: true });
    });
    this.queue = next;
    return next;
  }

  private set(patch: Partial<SessionState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  private boardsChanged(): void {
    this.set({ listed: this.state.listed + 1 });
    this.channel?.post({ type: 'boards' });
  }

  private async boardToStartWith(wanted?: string | null): Promise<string> {
    const db = this.db!;
    const last = (await db.settings.get('lastBoard'))?.value;
    for (const id of [wanted, last]) {
      if (typeof id === 'string' && (await db.boards.get(id))) return id;
    }
    const [newest] = await listBoards(db);
    if (newest) return newest.id;
    // In one transaction, so that two tabs opening for the first time share one board.
    return db.transaction('rw', [db.boards, db.scenes, db.elements, db.files, db.notes], async () => {
      const [made] = await listBoards(db);
      if (made) return made.id;
      const id = this.options.env.id();
      await createBoard(db, id, emptyBoard(this.options.untitled, this.options.env.now()));
      return id;
    });
  }

  /** Saves and lets go of the board that is open. */
  private async close(): Promise<void> {
    await this.saver?.flush();
    this.stopWatching?.();
    this.stopWatching = null;
    this.saver?.stop();
    this.saver = null;
    this.lock?.release();
    this.lock = null;
  }

  private async openBoard(id: string): Promise<void> {
    const { editor } = this.options;
    editor.finish();
    await this.saver?.flush();
    // Leaving now would lose what could not be written, so the board stays where it is.
    if (this.saver?.pending) {
      this.set({ notice: { key: 'save.stuck' }, failed: true });
      return;
    }
    editor.setReadOnly(true);
    this.set({ status: 'opening' });
    await this.close();
    const held = await holdBoard(id);
    if (held) {
      await this.loadHeld(id, held);
    } else {
      const row = await this.db!.boards.get(id);
      this.show(emptyBoard(row?.meta.title ?? this.options.untitled, 0), null);
      this.arrived(id, 'blocked');
    }
  }

  /** Loads a board this tab now holds, and starts saving it. */
  private async loadHeld(id: string, held: Held): Promise<void> {
    const { editor, env } = this.options;
    const db = this.db!;
    this.lock = held;
    void held.lost.then(() => {
      if (this.lock === held) this.gaveUp();
    });
    const owner = env.id();
    let data: StoredBoard | undefined;
    try {
      await claimBoard(db, id, owner);
      data = await readBoard(db, id);
      if (!data) throw new Error('No such board');
      this.show(data, data.viewport);
    } catch (error) {
      logError('board could not be read', error);
      this.lock = null;
      held.release();
      this.show(emptyBoard(this.options.untitled, 0), null);
      this.arrived(id, 'damaged');
      return;
    }
    editor.setReadOnly(false);
    const saver = new Saver({
      db,
      board: () => {
        const { meta, createdAt, updatedAt } = this.board;
        return { id, meta, createdAt, updatedAt };
      },
      owner,
      engine: editor.engine,
      view: () => this.view(),
      stored: data.files,
      now: () => env.now(),
      saved: (at, content) => this.saved(id, at, content),
      failed: (error) => {
        logError('save failed', error);
        this.set({ failed: true });
      },
      lost: () => this.gaveUp(),
    });
    this.saver = saver;
    this.stopWatching = editor.subscribe(() => saver.viewChanged());
    this.arrived(id, 'ready');
    await db.settings.put({ key: 'lastBoard', value: id });
    void this.measure();
  }

  /** Shows a board another tab holds, to look at only. */
  private async look(id: string, keepView = false): Promise<void> {
    const data = await readBoard(this.db!, id);
    if (!data) return;
    const { editor } = this.options;
    this.show(data, keepView ? editor.viewport : data.viewport);
    this.set({ status: 'readonly' });
  }

  private arrived(id: string, status: Status): void {
    this.set({ boardId: id, status, savedAt: null, failed: false });
    this.options.opened?.(id);
  }

  private show(data: BoardData, viewport: StoredBoard['viewport']): void {
    this.board = data;
    // The engine knows nothing of when a picture was added.
    const pictures = data.files.map(({ id, mimeType, data: bytes, width, height }) => {
      return { id, mimeType, data: bytes, width, height };
    });
    this.options.editor.open(data.elements, pictures, {
      viewport,
      grid: data.appState.gridSize !== null,
    });
    // With nowhere to save, the board is still there to be drawn on.
    if (!this.db) this.options.editor.setReadOnly(false);
    this.set({ title: data.meta.title });
  }

  private view(): View {
    const { grid, viewport } = this.options.editor;
    const { appState } = this.board;
    const gridSize = grid ? (appState.gridSize ?? GRID) : null;
    return { appState: { ...appState, gridSize }, viewport: { ...viewport } };
  }

  /** The open board as it is on screen. */
  private snapshot(): BoardData {
    const { engine } = this.options.editor;
    const elements = engine.elements().filter((e) => e.type !== 'text' || e.originalText.trim());
    const added = new Map(this.board.files.map((file) => [file.id, file.created]));
    const files = shownPictures(elements).flatMap((id) => {
      const file = engine.file(id);
      const created = this.saver?.addedAt(id) ?? added.get(id) ?? this.options.env.now();
      return file ? [{ ...file, created }] : [];
    });
    return { ...this.board, elements, files, appState: this.view().appState };
  }

  private saved(boardId: string, at: number, content: boolean): void {
    if (content) {
      this.board = { ...this.board, updatedAt: at };
      this.set({ savedAt: at, failed: false });
      this.boardsChanged();
      void this.askToPersist();
      void this.measure();
    } else if (this.state.failed) this.set({ failed: false });
    this.channel?.post({ type: 'saved', boardId });
  }

  /** Once, after the first save: ask the browser to keep the boards, and say why. */
  private async askToPersist(): Promise<void> {
    const { storage } = this.options;
    if (!storage || !this.db || (await this.db.settings.get('askedToPersist'))) return;
    await this.db.settings.put({ key: 'askedToPersist', value: true });
    try {
      if (await storage.persisted()) return;
      this.set({ notice: { key: 'save.persist' } });
      await storage.persist();
    } catch (error) {
      logError('persist refused', error);
    }
  }

  private async measure(): Promise<void> {
    try {
      const { usage, quota } = (await this.options.storage?.estimate()) ?? {};
      if (usage !== undefined && quota) this.set({ usage: { used: usage, quota } });
    } catch (error) {
      logError('storage estimate failed', error);
    }
  }

  /** Another tab has the board now: stop writing and stop editing. */
  private gaveUp(): void {
    this.stopWatching?.();
    this.stopWatching = null;
    this.saver?.stop();
    this.saver = null;
    this.lock?.release();
    this.lock = null;
    this.options.editor.setReadOnly(true);
    this.set({ status: 'blocked' });
  }

  private receive(message: Message): void {
    if (message.type === 'boards') {
      this.set({ listed: this.state.listed + 1 });
      return;
    }
    if (message.boardId !== this.state.boardId) return;
    if (message.type === 'release') {
      void this.inTurn(async () => {
        if (!this.lock) return;
        this.options.editor.finish();
        await this.flush();
        this.gaveUp();
      });
    } else if (this.state.status === 'readonly') {
      void this.inTurn(() => this.look(message.boardId, true));
    }
  }

  private async importBoard(file: Blob): Promise<void> {
    if (file.size > FILE_LIMIT) throw new ImportError('size');
    const data = await readAakar(await file.text(), this.options.env.now());
    if (!this.db) {
      this.show(data, null);
      this.set({ boardId: this.options.env.id() });
      return;
    }
    const id = this.options.env.id();
    await createBoard(this.db, id, data);
    this.boardsChanged();
    await this.openBoard(id);
  }

  /** A board that is already here unchanged is skipped; a different one keeps both. */
  private async importArchive(file: Blob): Promise<void> {
    const db = this.db;
    if (!db) throw new ImportError('storage');
    if (file.size > ARCHIVE_LIMITS.bytes) throw new ImportError('size');
    const { boards, settings } = readArchive(new Uint8Array(await file.arrayBuffer()));
    const { env, preferences } = this.options;
    await this.flush();
    const count = { added: 0, same: 0, refused: 0 };
    for (const entry of boards) {
      try {
        const data = await readAakar(entry.text, env.now());
        const taken = entry.id !== null && (await db.boards.get(entry.id)) !== undefined;
        if (taken && (await this.holds(entry.id!, data))) {
          count.same += 1;
          continue;
        }
        await createBoard(db, entry.id === null || taken ? env.id() : entry.id, data);
        count.added += 1;
      } catch (error) {
        if (!(error instanceof ImportError)) throw error;
        count.refused += 1;
      }
    }
    preferences.apply(settings);
    this.boardsChanged();
    this.set({ notice: { key: count.refused ? 'file.restoredSome' : 'file.restored', values: count } });
  }

  private async holds(id: string, data: BoardData): Promise<boolean> {
    try {
      const stored = await readBoard(this.db!, id);
      const date = new Date(0);
      return stored !== undefined && writeAakar(stored, date) === writeAakar(data, date);
    } catch {
      // What cannot be read is not the same as anything.
      return false;
    }
  }
}
