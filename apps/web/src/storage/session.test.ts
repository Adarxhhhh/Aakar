import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { strToU8, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runCheck } from '../check/builtin.ts';
import { setup } from '../editor/testing.ts';
import { browserEnvironment } from '../engine/index.ts';
import type { Settings } from '../files/archive.ts';
import { fullBoard } from '../files/testing.ts';
import { recordOf } from '../review/build.ts';
import { buildReview } from '../serialize/reviewInput.ts';
import { claimBoard, createBoard, LostBoard, readBoard, replaceBoard, writeChanges } from './boards.ts';
import { AakarDB } from './db.ts';
import { Session, type SessionOptions } from './session.ts';

const env = browserEnvironment;
const sessions: Session[] = [];
let databases = 0;
const fresh = () => `test-${++databases}`;

afterEach(async () => {
  vi.restoreAllMocks();
  for (const session of sessions.splice(0)) await session.dispose();
});

/** One tab: an editor and its session. */
async function tab(database: string, extra: Partial<SessionOptions> = {}, wanted?: string) {
  const kit = setup();
  const applied: Settings[] = [];
  const session = new Session({
    editor: kit.editor,
    env,
    untitled: 'Untitled board',
    preferences: { read: () => ({ theme: 'dark' }), apply: (settings) => applied.push(settings) },
    database,
    ...extra,
  });
  sessions.push(session);
  await session.start(wanted);
  return { ...kit, session, applied };
}

type Tab = Awaited<ReturnType<typeof tab>>;

const close = async (open: Tab) => {
  sessions.splice(sessions.indexOf(open.session), 1);
  await open.session.dispose();
};

const state = (open: Tab) => open.session.current();
const becomes = (open: Tab, status: string) => vi.waitFor(() => expect(state(open).status).toBe(status));

async function stored(database: string, id: string) {
  const db = new AakarDB(database);
  const board = await readBoard(db, id);
  db.close();
  return board;
}

describe('keeping a board', () => {
  it('starts a board on the first visit and brings it back unchanged', async () => {
    const name = fresh();
    const first = await tab(name);
    expect(state(first)).toMatchObject({ status: 'ready', title: 'Untitled board', storable: true });
    first.draw('r', [100, 100], [200, 180]);
    first.draw('a', [200, 140], [400, 140]);
    const made = first.engine.elements();
    await close(first);

    const second = await tab(name);
    expect(state(second).boardId).toBe(state(first).boardId);
    // Ids and versions are the same, so nothing was rewritten.
    expect(second.engine.elements()).toEqual(made);
    expect(await second.session.boards()).toHaveLength(1);
  });

  it('writes what is outstanding as the page closes, without waiting', async () => {
    const name = fresh();
    const open = await tab(name);
    open.draw('r', [100, 100], [200, 180]);
    open.editor.pan(-5, -5);
    const before = (await stored(name, state(open).boardId!))!;
    open.session.closing();
    const after = (await stored(name, state(open).boardId!))!;
    expect(before.elements).toEqual([]);
    expect(after.elements).toEqual(open.engine.elements());
    expect(after.viewport).toEqual({ scrollX: -5, scrollY: -5, zoom: 1 });
    expect(after.updatedAt).toBeGreaterThanOrEqual(before.updatedAt);
  });

  it('saves by itself half a second after the last change', async () => {
    const name = fresh();
    const open = await tab(name);
    open.draw('r', [100, 100], [200, 180]);
    await vi.waitFor(
      async () => expect((await stored(name, state(open).boardId!))!.elements).toHaveLength(1),
      {
        timeout: 2000,
      },
    );
    expect(state(open).savedAt).not.toBeNull();
  });

  it('forgets deleted elements and unused pictures, and takes them back on undo', async () => {
    const name = fresh();
    const open = await tab(name);
    const [file] = (await fullBoard()).files;
    const { created, ...picture } = file!;
    expect(created).toBeDefined();
    open.editor.insertImage(picture);
    await open.session.flush();
    const id = state(open).boardId!;
    expect((await stored(name, id))!.files).toHaveLength(1);

    open.editor.deleteSelection();
    await open.session.flush();
    expect(await stored(name, id)).toMatchObject({ elements: [], files: [] });

    open.editor.undo();
    await open.session.flush();
    expect((await stored(name, id))!.files).toEqual([expect.objectContaining({ id: picture.id })]);
  });

  it('brings a picture back after a reload', async () => {
    const name = fresh();
    const first = await tab(name);
    const [file] = (await fullBoard()).files;
    const { id, mimeType, data, width, height } = file!;
    first.editor.insertImage({ id, mimeType, data, width, height });
    await close(first);
    const second = await tab(name);
    expect(state(second)).toMatchObject({ status: 'ready', notice: null });
    expect(second.engine.elements()).toHaveLength(1);
    expect(second.engine.file(id)?.data).toEqual(data);
    // And so does a second tab that only looks.
    const third = await tab(name);
    await third.session.openReadOnly();
    expect(third.engine.file(id)?.data).toEqual(data);
  });

  it('stays on a board whose changes cannot be written', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const open = await tab(fresh());
    const first = state(open).boardId!;
    await open.session.newBoard();
    const second = state(open).boardId!;
    vi.spyOn(AakarDB.prototype, 'transaction').mockRejectedValue(new Error('disk full'));
    open.draw('r', [100, 100], [200, 180]);
    await open.session.open(first);
    expect(state(open)).toMatchObject({ boardId: second, status: 'ready', failed: true });
    expect(state(open).notice).toEqual({ key: 'save.stuck' });
    expect(open.engine.elements()).toHaveLength(1);
    vi.restoreAllMocks();
    await open.session.open(first);
    expect(state(open).boardId).toBe(first);
    await open.session.open(second);
    expect(open.engine.elements()).toHaveLength(1);
  });

  it('keeps the view and the grid', async () => {
    const name = fresh();
    const first = await tab(name);
    first.draw('r', [100, 100], [200, 180]);
    first.editor.pan(-40, -30);
    first.editor.toggleGrid();
    await close(first);
    const second = await tab(name);
    expect(second.editor.viewport).toEqual({ scrollX: -40, scrollY: -30, zoom: 1 });
    expect(second.editor.grid).toBe(true);
  });

  it('keeps boards apart, and renames them', async () => {
    const name = fresh();
    const open = await tab(name);
    open.draw('r', [100, 100], [200, 180]);
    const first = state(open).boardId!;
    await open.session.newBoard();
    expect(open.engine.elements()).toEqual([]);
    expect(open.engine.canUndo).toBe(false);
    await open.session.rename('  Chat  ');
    await open.session.open(first);
    expect(open.engine.elements()).toHaveLength(1);
    expect((await open.session.boards()).map((board) => board.title).sort()).toEqual([
      'Chat',
      'Untitled board',
    ]);
  });

  it('exports a renamed board with the time it was renamed', async () => {
    const name = fresh();
    const open = await tab(name);
    await open.session.rename('Chat');
    const file = JSON.parse(await (await open.session.exportBoard()).blob.text()) as { board: object };
    expect(file.board).toMatchObject({
      title: 'Chat',
      updatedAt: (await stored(name, state(open).boardId!))!.updatedAt,
    });
  });

  it('leaves alone a board it cannot read', async () => {
    const name = fresh();
    const db = new AakarDB(name);
    await createBoard(db, 'bad', await fullBoard());
    await db.elements.put({ boardId: 'bad', id: 'x', element: { id: 'x', type: 'iframe' } as never });
    const rows = await db.elements.toArray();
    const open = await tab(name, {}, 'bad');
    expect(state(open).status).toBe('damaged');
    open.press('r');
    open.drag([100, 100], [200, 200]);
    await open.session.flush();
    expect(await db.elements.toArray()).toEqual(rows);
    db.close();
  });

  it('still works where nothing can be stored', async () => {
    vi.spyOn(AakarDB.prototype, 'open').mockRejectedValue(new Error('refused'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const open = await tab(fresh());
    expect(state(open)).toMatchObject({ status: 'ready', storable: false });
    open.draw('r', [100, 100], [200, 180]);
    expect(await (await open.session.exportBoard()).blob.text()).toContain('"rectangle"');
  });

  it('asks the browser to keep the boards after the first save, once', async () => {
    const storage = {
      persisted: vi.fn(async () => false),
      persist: vi.fn(async () => true),
      estimate: vi.fn(async () => ({ usage: 90, quota: 100 })),
    };
    const open = await tab(fresh(), { storage });
    open.draw('r', [100, 100], [200, 180]);
    await open.session.flush();
    await vi.waitFor(() => expect(storage.persist).toHaveBeenCalledTimes(1));
    expect(state(open).notice).toEqual({ key: 'save.persist' });
    open.draw('r', [300, 100], [400, 180]);
    await open.session.flush();
    expect(storage.persist).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(state(open).usage).toEqual({ used: 90, quota: 100 }));
  });
});

describe('two tabs', () => {
  it('lets one tab write a board; the other may look, or take over', async () => {
    const name = fresh();
    const first = await tab(name);
    first.draw('r', [100, 100], [200, 180]);
    await first.session.flush();

    const second = await tab(name);
    expect(state(second)).toMatchObject({ status: 'blocked', boardId: state(first).boardId });
    expect(second.engine.elements()).toEqual([]);

    await second.session.openReadOnly();
    expect(state(second).status).toBe('readonly');
    expect(second.engine.elements()).toHaveLength(1);
    second.press('r');
    second.drag([300, 300], [400, 400]);
    second.press('a', { mod: true });
    second.press('Delete');
    second.editor.paste(second.engine.elements());
    second.editor.undo();
    expect(second.engine.elements()).toHaveLength(1);

    // It follows what the other tab saves.
    first.draw('r', [300, 100], [400, 180]);
    await first.session.flush();
    await vi.waitFor(() => expect(second.engine.elements()).toHaveLength(2));

    // An unsaved change is written before the board is handed over.
    first.draw('r', [500, 100], [600, 180]);
    await second.session.takeOver();
    expect(state(second).status).toBe('ready');
    await becomes(first, 'blocked');
    expect(second.engine.elements()).toHaveLength(3);
    first.press('r');
    first.drag([100, 300], [200, 400]);
    expect(first.engine.elements()).toHaveLength(3);
  });

  it('refuses the writes of a session that has been replaced', async () => {
    const name = fresh();
    const db = new AakarDB(name);
    await createBoard(db, 'b', await fullBoard());
    await claimBoard(db, 'b', 'old');
    await claimBoard(db, 'b', 'new');
    const before = await readBoard(db, 'b');
    const changes = {
      put: [],
      remove: before!.elements.map((element) => element.id),
      addFiles: [],
      removeFiles: before!.files.map((file) => file.id),
      view: { appState: before!.appState, viewport: null },
      updatedAt: 999,
    };
    await expect(writeChanges(db, 'b', 'old', changes)).rejects.toThrow(LostBoard);
    expect(await readBoard(db, 'b')).toEqual(before);
    db.close();
  });
});

describe('files', () => {
  it('imports an exported board as a new one, the same in every part', async () => {
    const name = fresh();
    const open = await tab(name);
    open.draw('r', [100, 100], [200, 180]);
    open.draw('a', [200, 140], [400, 140]);
    const original = state(open).boardId!;
    const { blob, name: file } = await open.session.exportBoard();
    expect(file).toBe(`untitled-board-${original}.aakar`);

    await open.session.importFile(blob);
    const copy = state(open).boardId!;
    expect(copy).not.toBe(original);
    const [was, is] = await Promise.all([stored(name, original), stored(name, copy)]);
    expect({ ...is, viewport: null }).toEqual({ ...was, viewport: null });
  });

  it('says why a file is refused, and changes nothing', async () => {
    const open = await tab(fresh());
    const id = state(open).boardId;
    await open.session.importFile(new Blob(['not a board']));
    expect(state(open).notice).toEqual({ key: 'file.refused.type' });
    expect(state(open).boardId).toBe(id);
    expect(await open.session.boards()).toHaveLength(1);
    open.session.dismissNotice();
    expect(state(open).notice).toBeNull();
  });

  it('restores everything into an empty browser, and nothing twice', async () => {
    const open = await tab(fresh());
    open.draw('r', [100, 100], [200, 180]);
    await open.session.rename('One');
    await open.session.newBoard();
    open.draw('o', [100, 100], [200, 180]);
    await open.session.rename('Two');
    const { blob } = await open.session.exportAll();

    const name = fresh();
    const other = await tab(name);
    await other.session.importFile(blob);
    expect(state(other).notice).toEqual({ key: 'file.restored', values: { added: 2, same: 0, refused: 0 } });
    expect(other.applied).toEqual([{ theme: 'dark' }]);
    const titles = (await other.session.boards()).map((board) => board.title);
    expect(titles.sort()).toEqual(['One', 'Two', 'Untitled board']);

    await other.session.importFile(blob);
    expect(state(other).notice).toEqual({ key: 'file.restored', values: { added: 0, same: 2, refused: 0 } });

    // A board changed since it was exported is kept, and the exported one added beside it.
    await open.session.rename('Two, changed');
    await open.session.importFile(blob);
    expect(state(open).notice).toEqual({ key: 'file.restored', values: { added: 1, same: 1, refused: 0 } });
    expect(await open.session.boards()).toHaveLength(3);
  });

  it('restores the boards it can read, and counts the ones it cannot', async () => {
    const open = await tab(fresh());
    open.draw('r', [100, 100], [200, 180]);
    const { blob } = await open.session.exportBoard();
    const zip = zipSync({
      'good.aakar': new Uint8Array(await blob.arrayBuffer()),
      'bad.aakar': strToU8('not a board'),
    });

    const other = await tab(fresh());
    await other.session.importFile(new Blob([zip.slice()]));
    expect(state(other).notice).toEqual({
      key: 'file.restoredSome',
      values: { added: 1, same: 0, refused: 1 },
    });
  });
});

describe('schema versions', () => {
  it('opens what version 1 saved', async () => {
    const name = fresh();
    // Written out again here on purpose: this must stay as version 1 was.
    const old = new Dexie(name);
    old.version(1).stores({
      boards: 'id, updatedAt, meta.problem.id',
      scenes: 'boardId',
      elements: '[boardId+id], boardId',
      files: '[boardId+id], boardId',
      notes: 'boardId',
      reviews: 'id, boardId, [boardId+createdAt]',
      templates: 'id',
      settings: 'key',
    });
    const board = await fullBoard();
    const { meta, createdAt, updatedAt, appState, notes } = board;
    await old.table('boards').add({ id: 'v1', meta, createdAt, updatedAt });
    await old.table('scenes').add({ boardId: 'v1', owner: '', appState, viewport: null });
    await old
      .table('elements')
      .bulkAdd(board.elements.map((element) => ({ boardId: 'v1', id: element.id, element })));
    await old.table('files').bulkAdd(board.files.map((file) => ({ ...file, boardId: 'v1' })));
    await old.table('notes').add({ boardId: 'v1', notes });
    old.close();
    expect(await stored(name, 'v1')).toEqual({ ...board, viewport: null });
  });
});

describe('estimates and templates', () => {
  it('keeps the calculator in the requirements notes, and carries it in the board file', async () => {
    const name = fresh();
    const first = await tab(name);
    expect(first.session.estimates()).toBeUndefined();
    await first.session.saveEstimates({ dau: 1000, readWriteRatio: '10:1' });
    const id = state(first).boardId!;
    expect((await stored(name, id))!.notes.requirements).toMatchObject({
      functional: [],
      estimates: { dau: 1000, readWriteRatio: '10:1' },
    });
    const { blob } = await first.session.exportBoard();
    expect(await blob.text()).toContain('"estimates":{"dau":1000');
    await close(first);
    const second = await tab(name);
    expect(second.session.estimates()).toEqual({ dau: 1000, readWriteRatio: '10:1' });
  });

  it('saves the selection as a template, and brings it back from an archive', async () => {
    const name = fresh();
    const open = await tab(name);
    expect(await open.session.saveTemplate('Nothing selected')).toBe(false);
    open.editor.placeComponent('cache');
    expect(await open.session.saveTemplate('  My cache  ')).toBe(true);
    const [saved] = await open.session.templates();
    expect(saved).toMatchObject({ name: 'My cache' });
    expect(saved!.clipboard.elements).toHaveLength(2);
    const archive = await open.session.exportAll();

    const other = await tab(fresh());
    await other.session.importFile(archive.blob);
    await other.session.importFile(archive.blob);
    expect((await other.session.templates()).map((template) => template.id)).toEqual([saved!.id]);
    await other.session.removeTemplate(saved!.id);
    expect(await other.session.templates()).toEqual([]);
  });

  it('leaves out a stored template that does not hold up', async () => {
    const name = fresh();
    const open = await tab(name);
    const db = new AakarDB(name);
    await db.templates.add({ id: 'bad', name: 'Bad', createdAt: 1, json: '{"type":"other"}' });
    db.close();
    expect(await open.session.templates()).toEqual([]);
  });
});

describe('reviews', () => {
  const review = async (open: Tab, id: string) => {
    const built = buildReview(open.session.reviewBoard());
    return recordOf(built, runCheck(built.input), { id, now: env.now(), engine: 'builtin' });
  };
  const shapes = async (database: string) => {
    const open = await tab(database);
    open.draw('r', [100, 100], [200, 180]);
    return open;
  };

  it('are kept with their board, and read again after a reload', async () => {
    const name = fresh();
    const first = await shapes(name);
    const before = state(first).reviewed;
    expect(await first.session.saveReview(state(first).boardId!, await review(first, 'one'))).toBe(true);
    expect(state(first).reviewed).toBeGreaterThan(before);
    await close(first);

    const second = await tab(name);
    const [kept] = await second.session.reviews();
    expect(kept).toMatchObject({ id: 'one', engine: 'builtin' });
  });

  it('go into the board file and come back with it, beside the board already here', async () => {
    const open = await shapes(fresh());
    await open.session.saveReview(state(open).boardId!, await review(open, 'one'));
    const { blob } = await open.session.exportBoard();
    const first = state(open).boardId;
    await open.session.importFile(blob);
    expect(state(open).boardId).not.toBe(first);
    const copied = await open.session.reviews();
    expect(copied).toHaveLength(1);
    // The same file again brings another board, and neither takes the other's review.
    await open.session.importFile(blob);
    expect(await open.session.reviews()).toHaveLength(1);
    await open.session.open(first!);
    expect(await open.session.reviews()).toHaveLength(1);
  });

  it('are part of exporting everything, and a board restored unchanged is skipped', async () => {
    const open = await shapes(fresh());
    await open.session.saveReview(state(open).boardId!, await review(open, 'one'));
    const { blob } = await open.session.exportAll();
    await open.session.importFile(blob);
    expect(state(open).notice).toMatchObject({ values: { added: 0, same: 1 } });

    const other = await tab(fresh());
    await other.session.importFile(blob);
    const [board] = await other.session.boards();
    expect(board).toBeDefined();
    const boards = await other.session.boards();
    const counts = [];
    for (const { id } of boards) {
      await other.session.open(id);
      counts.push((await other.session.reviews()).length);
    }
    expect(counts.sort()).toEqual([0, 1]);
  });

  it('are removed with their board', async () => {
    const name = fresh();
    const open = await shapes(name);
    const id = state(open).boardId!;
    await open.session.saveReview(id, await review(open, 'one'));
    await open.session.remove(id);
    const db = new AakarDB(name);
    expect(await db.reviews.count()).toBe(0);
    db.close();
  });

  it('come back with their board when a removal is undone', async () => {
    const name = fresh();
    const open = await shapes(name);
    const id = state(open).boardId!;
    await open.session.saveReview(id, await review(open, 'one'));
    const undo = await open.session.removeWithUndo(id);
    expect(undo).not.toBeNull();
    expect((await open.session.boards()).map((board) => board.id)).not.toContain(id);
    await undo!();
    expect((await open.session.boards()).map((board) => board.id)).toContain(id);
    await open.session.open(id);
    expect((await open.session.reviews()).map((one) => one.id)).toEqual(['one']);
    expect(state(open).meta.title).toBeTruthy();
    // Undoing twice puts nothing back a second time.
    await undo!();
    expect((await open.session.boards()).filter((board) => board.id === id)).toHaveLength(1);
  });

  it('are not written by a tab that is only looking', async () => {
    const name = fresh();
    const first = await shapes(name);
    await first.session.flush();
    const second = await tab(name);
    await becomes(second, 'blocked');
    await second.session.openReadOnly();
    const built = await review(second, 'two');
    expect(await second.session.saveReview(state(second).boardId!, built)).toBe(false);
    expect(await second.session.reviews()).toEqual([]);
  });

  it('name the problems that have been submitted', async () => {
    const open = await tab(fresh());
    const problem = { id: 'bitly', title: 'Bitly', summary: 'Short links' };
    await open.session.newBoard({
      problem,
      level: 'mid',
      frameworkId: 'standard-v1',
      mode: 'practice',
      durationMin: null,
    });
    open.draw('r', [100, 100], [200, 180]);
    expect(await open.session.submitted()).toEqual(new Set());
    await open.session.saveReview(state(open).boardId!, await review(open, 'one'));
    expect(await open.session.submitted()).toEqual(new Set(['bitly']));
  });
});

describe('replacing a board with its file', () => {
  it('keeps the reviews the file has not seen', async () => {
    const name = fresh();
    const open = await tab(name);
    open.draw('r', [100, 100], [200, 180]);
    const id = state(open).boardId!;
    const built = buildReview(open.session.reviewBoard());
    const record = await recordOf(built, runCheck(built.input), {
      id: 'here',
      now: env.now(),
      engine: 'builtin',
    });
    await open.session.saveReview(id, record);
    const db = new AakarDB(name);
    const data = (await readBoard(db, id))!;
    await replaceBoard(db, id, { ...data, reviews: [{ ...record, id: 'there' }] });
    expect((await readBoard(db, id))!.reviews!.map((review) => review.id)).toEqual(['here', 'there']);
    db.close();
  });
});
