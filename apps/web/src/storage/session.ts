/**
 * Which board this tab has open, and everything about keeping it: loading, autosave, the tab lock,
 * import and export. No React, so it can be tested without a browser.
 */
import type { Editor } from '../editor/editor.ts';
import { copyOf, exportElements, GRID, Scene, type Environment } from '../engine/index.ts';
import { FILE_LIMIT, ImportError, readAakar, shownPictures, writeAakar } from '../files/aakar.ts';
import {
  ARCHIVE_LIMITS,
  fileName,
  isArchive,
  readArchive,
  writeArchive,
  type Settings,
} from '../files/archive.ts';
import { emptyBoard, newMeta, type BoardData, type BoardMeta } from '../files/board.ts';
import type { Notes } from '../files/notes.ts';
import { frameworkOf, stepOf } from '../interview/frameworks.ts';
import { byTime, type ReviewRecord } from '../review/record.ts';
import { isRunning, isUsed, leaveStep, pause, reopened, reset, start } from '../interview/timer.ts';
import { estimatesSchema, type Estimates } from '../palette/estimate.ts';
import { readTemplate, type SavedTemplate } from '../files/template.ts';
import type { Drawing } from '../files/drawing.ts';
import { isPng, readText, SCENE_KEY } from '../files/png.ts';
import { logError } from '../shared/logger.ts';
import {
  claimBoard,
  createBoard,
  deleteBoard,
  listBoards,
  readBoard,
  readReviews,
  replaceBoard,
  submittedProblems,
  writeMeta,
  writeNotes,
  writeReview,
  type BoardSummary,
  type StoredBoard,
} from './boards.ts';
import { openChannel, type Channel, type Message } from './channel.ts';
import { openDatabase, type AakarDB, type ThumbnailRow } from './db.ts';
import { FolderSync, type FolderFile, type FolderState, type FolderSystem } from './folder.ts';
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
  /** The open board's problem, level, framework, step and clock. */
  meta: BoardMeta;
  notes: Notes;
  /** False when the browser will not store anything; boards then last as long as the page. */
  storable: boolean;
  savedAt: number | null;
  failed: boolean;
  usage: { used: number; quota: number } | null;
  notice: Notice | null;
  /** Counts changes to the list of boards, so that anything showing it can look again. */
  listed: number;
  /** The same for the open board's reviews. */
  reviewed: number;
  folder: FolderState;
  /** The board whose file in the folder says something else, until the user chooses. */
  conflict: { boardId: string; title: string } | null;
}

export interface SessionOptions {
  editor: Editor;
  env: Environment;
  /** The name a new board gets. */
  untitled: string;
  preferences: { read(): Settings; apply(settings: Settings): void };
  database?: string;
  /**
   * Called before a database version that rewrites stored data is applied (section 12.1), with a way to
   * make the archive of everything as it now is. The upgrade waits for it. Without it, nothing is offered.
   */
  beforeRewrite?: (backup: () => Promise<{ name: string; blob: Blob }>) => Promise<void>;
  /** The browser's folders, where it has them. */
  folders?: FolderSystem;
  folderDelay?: number;
  storage?: Pick<StorageManager, 'estimate' | 'persist' | 'persisted'>;
  /** Told which board is open, so that a reload opens it again. */
  opened?: (id: string) => void;
}

/** What the New board dialog asks for (section 6.1). */
export interface BoardSetup {
  problem: BoardMeta['problem'];
  level: BoardMeta['level'];
  frameworkId: string;
  mode: BoardMeta['mode'];
  /** Null for an untimed session. */
  durationMin: number | null;
}

/** Above this share of the space the browser allows, the user is warned. */
export const NEARLY_FULL = 0.8;

export class Session {
  private state: SessionState = {
    status: 'opening',
    boardId: null,
    title: '',
    meta: newMeta(''),
    notes: {},
    storable: true,
    savedAt: null,
    failed: false,
    usage: null,
    notice: null,
    listed: 0,
    reviewed: 0,
    folder: { status: 'unsupported', name: '', failed: false },
    conflict: null,
  };
  private readonly listeners = new Set<() => void>();
  private db: AakarDB | null = null;
  private channel: Channel | null = null;
  private saver: Saver | null = null;
  private folder: FolderSync | null = null;
  private lock: Held | null = null;
  /** Says that this session is the one writing the open board. */
  private owner = '';
  /** The parts of the open board that the editor does not hold. */
  private board: BoardData;
  /** Where the browser stores nothing, the reviews of the board on screen. */
  private unstored: ReviewRecord[] = [];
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
        const { beforeRewrite } = this.options;
        this.db = await openDatabase(
          this.options.database,
          beforeRewrite && ((old) => beforeRewrite(() => this.archiveOf(old))),
        );
      } catch (error) {
        logError('storage unavailable', error);
        this.set({ storable: false });
        this.show(emptyBoard(this.options.untitled, this.options.env.now()), null);
        this.set({ status: 'ready', boardId: this.options.env.id() });
        return;
      }
      this.channel = openChannel(this.db.name, (message) => this.receive(message));
      this.folder = new FolderSync({
        db: this.db,
        system: this.options.folders,
        now: () => this.options.env.now(),
        id: () => this.options.env.id(),
        delay: this.options.folderDelay,
        changed: (folder) => this.set({ folder }),
        conflict: (boardId) => {
          if (boardId === this.state.boardId && this.state.status === 'ready') {
            this.set({ conflict: { boardId, title: this.board.meta.title } });
          }
        },
      });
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
    }).then(() => {
      // Not waited for: the board is usable while the folder is read.
      void this.folder?.restore().catch((error: unknown) => logError('folder not restored', error));
    });
    return this.starting;
  }

  open(id: string): Promise<void> {
    return this.inTurn(async () => {
      if (id !== this.state.boardId) await this.openBoard(id);
    });
  }

  newBoard(setup?: BoardSetup): Promise<void> {
    return this.inTurn(async () => {
      const data = this.fresh(setup);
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
    const name = title.trim().slice(0, 200) || this.options.untitled;
    if (name !== this.board.meta.title) await this.updateMeta((meta) => ({ ...meta, title: name }));
  }

  /** Changes what the open board is about. Does nothing to a board only being looked at. */
  async updateMeta(change: (meta: BoardMeta) => BoardMeta): Promise<void> {
    const { boardId, status } = this.state;
    if (status !== 'ready' || !boardId) return;
    const meta = change(this.board.meta);
    if (meta === this.board.meta) return;
    const updatedAt = this.options.env.now();
    this.board = { ...this.board, meta, updatedAt };
    this.set({ meta, title: meta.title });
    await this.persist(boardId, updatedAt, (db, owner) => writeMeta(db, boardId, owner, meta, updatedAt));
  }

  /** Changes the open board's notes. Each change is saved as it is made. */
  async updateNotes(change: (notes: Notes) => Notes): Promise<void> {
    const { boardId, status } = this.state;
    if (status !== 'ready' || !boardId) return;
    const notes = change(this.board.notes);
    if (notes === this.board.notes) return;
    const updatedAt = this.options.env.now();
    this.board = { ...this.board, notes, updatedAt };
    this.set({ notes });
    await this.persist(boardId, updatedAt, (db, owner) => writeNotes(db, boardId, owner, notes, updatedAt));
  }

  /** The open board as it stands, for a check to be made of. */
  reviewBoard(): BoardData {
    this.options.editor.finish();
    return this.snapshot();
  }

  /** The open board's reviews, oldest first. */
  async reviews(): Promise<ReviewRecord[]> {
    const { boardId } = this.state;
    if (!this.db) return [...this.unstored].sort(byTime);
    return boardId ? readReviews(this.db, boardId) : [];
  }

  /** Keeps a review. False if the board is only being looked at, or it could not be written. */
  async saveReview(boardId: string, review: ReviewRecord): Promise<boolean> {
    if (this.state.status !== 'ready' || boardId !== this.state.boardId) return false;
    if (!this.db) {
      this.unstored = [...this.unstored.filter(({ id }) => id !== review.id), review];
      this.set({ reviewed: this.state.reviewed + 1 });
      return true;
    }
    const updatedAt = this.options.env.now();
    this.board = { ...this.board, updatedAt };
    let written = false;
    await this.persist(boardId, updatedAt, async (db, owner) => {
      await writeReview(db, boardId, owner, review, updatedAt);
      written = true;
    });
    this.set({ reviewed: this.state.reviewed + 1 });
    return written;
  }

  /** The problems submitted at least once, on any board. */
  async submitted(): Promise<Set<string>> {
    return this.db ? submittedProblems(this.db) : new Set();
  }

  /** Makes a step the one being worked on: what is drawn and timed from now on belongs to it. */
  async setStep(stepId: string): Promise<void> {
    const { meta } = this.state;
    const step = stepOf(frameworkOf(meta.frameworkId), stepId);
    if (step.id !== stepId || step.id === meta.activeStepId) return;
    if (this.state.status === 'ready') this.options.editor.setStep(step.id);
    await this.updateMeta((now) => ({
      ...now,
      activeStepId: step.id,
      timer: leaveStep(now.timer, now.activeStepId, this.options.env.now()),
    }));
  }

  startTimer(): Promise<void> {
    return this.updateMeta((meta) => {
      const timer = start(meta.timer, this.options.env.now());
      return timer === meta.timer ? meta : { ...meta, timer };
    });
  }

  pauseTimer(): Promise<void> {
    return this.updateMeta((meta) => {
      const timer = pause(meta.timer, meta.activeStepId, this.options.env.now());
      return timer === meta.timer ? meta : { ...meta, timer };
    });
  }

  /**
   * Stops the clock and clears the time counted on every step. Returns a way to put the times back, stopped, or
   * null when there was nothing to clear. It does nothing if the clock has been used again since.
   */
  async resetTimer(): Promise<(() => Promise<void>) | null> {
    const cleared: { was?: ReturnType<typeof reset> } = {};
    await this.updateMeta((meta) => {
      if (!isUsed(meta.timer)) return meta;
      cleared.was = pause(meta.timer, meta.activeStepId, this.options.env.now());
      return { ...meta, timer: reset(meta.timer) };
    });
    const { was } = cleared;
    if (!was) return null;
    return () => this.updateMeta((meta) => (isUsed(meta.timer) ? meta : { ...meta, timer: was }));
  }

  /**
   * Removes a board, and returns a way to bring it back as it was, or null if it could not be read first. The way
   * back is good for as long as the page is open and nothing else has taken the board's name.
   */
  async removeWithUndo(id: string): Promise<(() => Promise<void>) | null> {
    let data: BoardData | undefined;
    try {
      await this.flush();
      data = this.db ? await readBoard(this.db, id) : undefined;
    } catch (error) {
      logError('board not read before removing', error);
    }
    await this.remove(id);
    const db = this.db;
    if (!data || !db) return null;
    const saved = data;
    return () =>
      this.inTurn(async () => {
        if (await db.boards.get(id)) return;
        await createBoard(db, id, saved);
        this.boardsChanged();
      });
  }

  /** Removes a board for good. A copy of it in the folder stays there. */
  remove(id: string): Promise<void> {
    return this.inTurn(async () => {
      const db = this.db;
      if (!db) return;
      const open = id === this.state.boardId;
      if (open) {
        this.options.editor.finish();
        this.options.editor.setReadOnly(true);
        await this.close();
      }
      const held = await holdBoard(id);
      if (held) {
        await deleteBoard(db, id);
        held.release();
        this.boardsChanged();
      } else this.set({ notice: { key: 'boards.inUse' } });
      if (open) await this.openBoard(await this.boardToStartWith());
    });
  }

  thumbnails(): Promise<ThumbnailRow[]> {
    return this.db ? this.db.thumbnails.toArray() : Promise.resolve([]);
  }

  async keepThumbnail(row: ThumbnailRow): Promise<void> {
    await this.db?.thumbnails.put(row);
  }

  /** A board as a picture of it needs it, whether or not it is the one open. */
  async drawingOf(id: string): Promise<Drawing | null> {
    if (id === this.state.boardId && this.state.status === 'ready') return this.drawing(null);
    const data = this.db && (await readBoard(this.db, id));
    if (!data) return null;
    const { meta, elements, files, appState } = data;
    return { title: meta.title, elements, files, appState };
  }

  /** The calculator's inputs and results, as kept in the Requirements notes. */
  estimates(): Estimates | undefined {
    const stored = estimatesSchema.safeParse(this.board.notes.requirements?.estimates);
    return stored.success ? stored.data : undefined;
  }

  async saveEstimates(estimates: Estimates): Promise<void> {
    // Whatever is not set is left out, rather than kept as undefined.
    const set = Object.entries(estimates).filter(([, value]) => value !== undefined);
    const kept = Object.fromEntries(set) as Record<string, never>;
    await this.updateNotes((notes) => {
      const requirements = notes.requirements ?? {
        functional: [],
        nonFunctional: [],
        outOfScope: [],
        assumptions: [],
        clarifyingQs: [],
      };
      return { ...notes, requirements: { ...requirements, estimates: kept } };
    });
  }

  /** Saved templates, newest last. One that cannot be read is left where it is and not offered. */
  async templates(): Promise<SavedTemplate[]> {
    const rows = this.db ? await this.db.templates.toArray() : [];
    return rows.flatMap((row) => readTemplate(row) ?? []).sort((a, b) => a.createdAt - b.createdAt);
  }

  /** Keeps the selection as a template. False if there was nothing to keep, or nowhere to keep it. */
  async saveTemplate(name: string): Promise<boolean> {
    const { editor, env } = this.options;
    editor.finish();
    const copied = copyOf(editor.engine, editor.engine.selection);
    const title = name.trim().slice(0, 60);
    if (!this.db || !copied || !title) return false;
    await this.db.templates.add({ id: env.id(), name: title, createdAt: env.now(), json: copied.json });
    return true;
  }

  async removeTemplate(id: string): Promise<void> {
    await this.db?.templates.delete(id);
  }

  chooseFolder(): Promise<void> {
    return this.folder?.choose() ?? Promise.resolve();
  }

  reconnectFolder(): Promise<void> {
    return this.folder?.reconnect() ?? Promise.resolve();
  }

  forgetFolder(): Promise<void> {
    this.set({ conflict: null });
    return this.folder?.forget() ?? Promise.resolve();
  }

  async folderFiles(): Promise<FolderFile[]> {
    return this.folder ? this.folder.others() : [];
  }

  openFromFolder(name: string): Promise<void> {
    return this.inTurn(async () => {
      this.set({ notice: null });
      let id: string | null;
      try {
        id = (await this.folder?.take(name)) ?? null;
      } catch (error) {
        if (!(error instanceof ImportError)) throw error;
        this.set({ notice: { key: `file.refused.${error.problem}` } });
        return;
      }
      if (!id) return;
      this.boardsChanged();
      await this.openBoard(id);
    });
  }

  /** `file` takes the folder's copy in place of this one; `keep` writes this one over it. */
  settleConflict(choice: 'file' | 'keep'): Promise<void> {
    return this.inTurn(async () => {
      const { conflict } = this.state;
      const { folder, db } = this;
      if (!conflict || !folder || !db) return;
      const { boardId } = conflict;
      this.set({ conflict: null });
      if (boardId !== this.state.boardId || this.state.status !== 'ready') return;
      this.options.editor.finish();
      await this.flush();
      if (choice === 'keep') return folder.keep(boardId);
      let closed = false;
      try {
        await folder.adopt(boardId, async (data) => {
          this.options.editor.setReadOnly(true);
          await this.close();
          closed = true;
          await replaceBoard(db, boardId, data);
        });
      } catch (error) {
        if (!(error instanceof ImportError)) throw error;
        this.set({ notice: { key: `file.refused.${error.problem}` } });
      } finally {
        // Whether or not the replacing worked, the board is opened again from what is stored.
        if (closed) {
          this.boardsChanged();
          await this.openBoard(boardId);
        }
      }
    });
  }

  /** The open board, or the chosen part of it, as it goes into a picture. */
  drawing(ids: readonly string[] | null): Drawing {
    this.options.editor.finish();
    const { meta, elements, files, appState } = this.snapshot();
    const chosen = Scene.from(exportElements(elements, ids)).all();
    const shown = new Set(shownPictures(chosen));
    return { title: meta.title, elements: chosen, files: files.filter(({ id }) => shown.has(id)), appState };
  }

  /** The open board as a `.aakar` file. */
  async exportBoard(): Promise<{ name: string; blob: Blob }> {
    const { editor, env } = this.options;
    editor.finish();
    await this.flush();
    const text = writeAakar({ ...this.snapshot(), reviews: await this.reviews() }, new Date(env.now()));
    const blob = new Blob([text], { type: 'application/json' });
    if (blob.size > FILE_LIMIT) this.set({ notice: { key: 'file.tooBigToImport' } });
    return { name: fileName(this.board.meta.title, this.state.boardId ?? env.id()), blob };
  }

  /** Every board, and the preferences, as one `.zip`. */
  async exportAll(): Promise<{ name: string; blob: Blob }> {
    this.options.editor.finish();
    await this.flush();
    return this.archiveOf(this.db);
  }

  /** The archive of every board in `db`, which may be an older version of the database than the one in use. */
  private async archiveOf(db: AakarDB | null): Promise<{ name: string; blob: Blob }> {
    const { env, preferences } = this.options;
    const boards: { id: string; title: string; text: string }[] = [];
    let unreadable = 0;
    const date = new Date(env.now());
    for (const { id, title } of db ? await listBoards(db) : []) {
      try {
        const data = await readBoard(db!, id);
        if (data) boards.push({ id, title, text: writeAakar(data, date) });
      } catch (error) {
        logError('board left out of export', error);
        unreadable += 1;
      }
    }
    if (unreadable) this.set({ notice: { key: 'file.leftOut', values: { count: unreadable } } });
    const templates = (await db?.templates.toArray()) ?? [];
    const zip = writeArchive(
      boards,
      preferences.read(),
      templates.filter((row) => readTemplate(row)),
    );
    return {
      name: `aakar-${date.toISOString().slice(0, 10)}.zip`,
      blob: new Blob([zip], { type: 'application/zip' }),
    };
  }

  /**
   * Takes in a `.aakar` file or a PNG that holds a drawing as a new board, or a `.zip` of everything.
   * Nothing is overwritten.
   */
  importFile(file: Blob): Promise<void> {
    return this.inTurn(async () => {
      this.set({ notice: null });
      try {
        const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
        if (isArchive(head)) await this.importArchive(file);
        else await this.importBoard(isPng(head) ? await this.sceneInside(file) : file);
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

  notify(notice: Notice): void {
    this.set({ notice });
  }

  dismissNotice(): void {
    this.set({ notice: null });
  }

  /** Saves anything outstanding now. */
  flush(): Promise<void> {
    return this.saver?.flush() ?? Promise.resolve();
  }

  /** The tab has been put out of sight: save, and write the folder's files without waiting. */
  async hidden(): Promise<void> {
    await this.flush();
    await this.folder?.flush();
  }

  /** Saves as the page closes, when there is no time to wait for anything. */
  closing(): void {
    this.saver?.closing();
  }

  async dispose(): Promise<void> {
    await this.queue;
    await this.close();
    this.folder?.stop();
    this.channel?.close();
    this.db?.close();
  }

  /** Writes something the editor does not hold, and tells whoever keeps copies of the board. */
  private async persist(
    boardId: string,
    at: number,
    write: (db: AakarDB, owner: string) => Promise<void>,
  ): Promise<void> {
    if (!this.db) return;
    try {
      await write(this.db, this.owner);
    } catch (error) {
      logError('board details not saved', error);
      this.set({ failed: true });
      return;
    }
    this.set({ savedAt: at, failed: false });
    this.boardsChanged();
    this.folder?.touch(boardId);
    this.channel?.post({ type: 'saved', boardId });
  }

  /** An empty board, set up as asked. */
  private fresh(setup?: BoardSetup): BoardData {
    const { env, untitled } = this.options;
    const now = env.now();
    if (!setup) return emptyBoard(untitled, now);
    const { problem, level, frameworkId, mode, durationMin } = setup;
    const framework = frameworkOf(frameworkId);
    const title = problem.title.trim().slice(0, 200);
    const timer = { elapsedByStepSec: {}, startedAt: null, pausedAt: null, durationMin };
    const meta: BoardMeta = {
      title: title || untitled,
      problem: { ...problem, title },
      level,
      frameworkId: framework.id,
      mode,
      activeStepId: framework.steps[0]!.id,
      // A mock interview is timed from the start (section 6.4).
      timer: mode === 'mock' ? start(timer, now) : timer,
    };
    return { ...emptyBoard(meta.title, now), meta };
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
    return db.transaction(
      'rw',
      [db.boards, db.scenes, db.elements, db.files, db.notes, db.reviews],
      async () => {
        const [made] = await listBoards(db);
        if (made) return made.id;
        const id = this.options.env.id();
        await createBoard(db, id, emptyBoard(this.options.untitled, this.options.env.now()));
        return id;
      },
    );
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
    // A board left behind stops its clock. Without the lock, it is not this tab's to stop.
    if (this.lock && isRunning(this.board.meta.timer)) await this.pauseTimer();
    editor.setReadOnly(true);
    this.set({ status: 'opening', conflict: null });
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
    this.owner = owner;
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
    void this.folder?.sync(id);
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
    // A file may name a step its framework has not got; a clock may have been left running.
    const framework = frameworkOf(data.meta.frameworkId);
    const step = stepOf(framework, data.meta.activeStepId);
    const timer = reopened(data.meta.timer, this.options.env.now());
    // Reviews are read from the database when wanted, and only kept here when there is none.
    const { reviews = [], ...rest } = data;
    this.unstored = this.db ? [] : [...reviews];
    this.board = { ...rest, meta: { ...data.meta, activeStepId: step.id, timer } };
    this.options.editor.setStep(
      step.id,
      framework.steps.map(({ id }) => id),
    );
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
    const { reviewed } = this.state;
    this.set({
      title: data.meta.title,
      meta: this.board.meta,
      notes: this.board.notes,
      reviewed: reviewed + 1,
    });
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
      this.folder?.touch(boardId);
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
      void this.inTurn(() => this.leaveIfRemoved());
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

  /** A board being looked at may be removed by the tab that has it. */
  private async leaveIfRemoved(): Promise<void> {
    const { boardId, status } = this.state;
    if (!this.db || !boardId || (status !== 'blocked' && status !== 'readonly')) return;
    if (!(await this.db.boards.get(boardId))) await this.openBoard(await this.boardToStartWith());
  }

  private async sceneInside(picture: Blob): Promise<Blob> {
    if (picture.size > FILE_LIMIT) throw new ImportError('size');
    const text = readText(new Uint8Array(await picture.arrayBuffer()), SCENE_KEY);
    if (text === null) throw new ImportError('type');
    return new Blob([text]);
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
    const { boards, settings, templates } = readArchive(new Uint8Array(await file.arrayBuffer()));
    const { preferences } = this.options;
    await this.flush();
    const count = { added: 0, same: 0, refused: 0 };
    for (const entry of boards) count[await this.restoreBoard(db, entry)] += 1;
    // As with boards, nothing already here is written over.
    for (const row of templates) if (!(await db.templates.get(row.id))) await db.templates.add(row);
    preferences.apply(settings);
    this.boardsChanged();
    this.set({ notice: { key: count.refused ? 'file.restoredSome' : 'file.restored', values: count } });
  }

  /** Brings back one board of an archive, and says what became of it. */
  private async restoreBoard(
    db: AakarDB,
    entry: ReturnType<typeof readArchive>['boards'][number],
  ): Promise<'added' | 'same' | 'refused'> {
    const { env } = this.options;
    try {
      const data = await readAakar(entry.text, env.now());
      const taken = entry.id !== null && (await db.boards.get(entry.id)) !== undefined;
      if (taken && (await this.holds(entry.id!, data))) return 'same';
      await createBoard(db, entry.id === null || taken ? env.id() : entry.id, data);
      return 'added';
    } catch (error) {
      if (!(error instanceof ImportError)) throw error;
      return 'refused';
    }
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
