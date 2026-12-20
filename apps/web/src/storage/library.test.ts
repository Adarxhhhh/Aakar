/** Removing boards, opening pictures, thumbnails, and databases saved by earlier versions. */
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setup } from '../editor/testing.ts';
import { browserEnvironment } from '../engine/index.ts';
import { writeAakar } from '../files/aakar.ts';
import { addText, SCENE_KEY } from '../files/png.ts';
import { emptyPng, fullBoard } from '../files/testing.ts';
import { listBoards, readBoard } from './boards.ts';
import { AakarDB } from './db.ts';
import { Session } from './session.ts';

const env = browserEnvironment;
const sessions: Session[] = [];
let databases = 0;
const fresh = () => `library-${++databases}`;

afterEach(async () => {
  for (const session of sessions.splice(0)) await session.dispose();
});

async function tab(database: string) {
  const kit = setup();
  const session = new Session({
    editor: kit.editor,
    env,
    untitled: 'Untitled board',
    preferences: { read: () => ({}), apply: () => undefined },
    database,
  });
  sessions.push(session);
  await session.start();
  return { ...kit, session, database };
}

type Tab = Awaited<ReturnType<typeof tab>>;
const state = (open: Tab) => open.session.current();

/** How many rows each table holds for a board. */
async function rows(database: string, id: string) {
  const db = new AakarDB(database);
  const counts = await Promise.all([
    db.boards.where('id').equals(id).count(),
    db.scenes.where('boardId').equals(id).count(),
    db.elements.where('boardId').equals(id).count(),
    db.files.where('boardId').equals(id).count(),
    db.notes.where('boardId').equals(id).count(),
    db.thumbnails.where('boardId').equals(id).count(),
  ]);
  db.close();
  return counts.reduce((sum, count) => sum + count, 0);
}

describe('removing a board', () => {
  it('takes everything of it away, and opens another in its place', async () => {
    const name = fresh();
    const open = await tab(name);
    const first = state(open).boardId!;
    await open.session.newBoard();
    open.draw('r', [100, 100], [200, 180]);
    const second = state(open).boardId!;
    await open.session.keepThumbnail({ boardId: second, at: 1, url: '' });

    await open.session.remove(second);
    expect(state(open)).toMatchObject({ boardId: first, status: 'ready' });
    expect(await rows(name, second)).toBe(0);
  });

  it('starts a new board when the last one goes', async () => {
    const open = await tab(fresh());
    const only = state(open).boardId!;
    await open.session.remove(only);
    expect(state(open).status).toBe('ready');
    expect(state(open).boardId).not.toBe(only);
    expect(await open.session.boards()).toHaveLength(1);
  });

  it('is refused while another tab has the board', async () => {
    const name = fresh();
    const first = await tab(name);
    const id = state(first).boardId!;
    const second = await tab(name);
    expect(state(second).status).toBe('blocked');
    await second.session.newBoard();
    await second.session.remove(id);
    expect(state(second).notice).toEqual({ key: 'boards.inUse' });
    expect(await rows(name, id)).toBeGreaterThan(0);
  });
});

describe('a picture of a board', () => {
  it('carries only what was chosen', async () => {
    const open = await tab(fresh());
    open.draw('r', [100, 100], [200, 180]);
    open.draw('r', [300, 100], [400, 180]);
    const [first] = open.engine.elements();
    expect(open.session.drawing([first!.id]).elements).toEqual([first]);
    expect(open.session.drawing(null).elements).toHaveLength(2);
  });

  it('opens again as a board of its own', async () => {
    const open = await tab(fresh());
    const data = await fullBoard();
    const png = addText(emptyPng(), SCENE_KEY, writeAakar(data, new Date(0)));
    await open.session.importFile(new Blob([png]));
    expect(state(open)).toMatchObject({ title: 'URL shortener', notice: null });
    expect(open.engine.elements()).toEqual(data.elements);
    expect(await open.session.boards()).toHaveLength(2);
  });

  it('is refused when it holds no drawing, or one that was tampered with', async () => {
    const open = await tab(fresh());
    await open.session.importFile(new Blob([emptyPng()]));
    expect(state(open).notice).toEqual({ key: 'file.refused.type' });
    await open.session.importFile(new Blob([addText(emptyPng(), SCENE_KEY, '{"type":"aakar","version":1}')]));
    expect(state(open).notice).toEqual({ key: 'file.refused.invalid' });
    expect(await open.session.boards()).toHaveLength(1);
  });
});

describe('a database from before', () => {
  it('keeps its boards when the new tables are added', async () => {
    const name = fresh();
    // The tables as the first version made them.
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
    const { meta, elements, appState } = await fullBoard();
    await old.table('boards').add({ id: 'old', meta, createdAt: 100, updatedAt: 200 });
    await old.table('scenes').add({ boardId: 'old', owner: '', appState, viewport: null });
    await old
      .table('elements')
      .bulkAdd(elements.map((element) => ({ boardId: 'old', id: element.id, element })));
    old.close();

    const db = new AakarDB(name);
    await vi.waitFor(async () => expect(await listBoards(db)).toHaveLength(1));
    expect((await readBoard(db, 'old'))!.elements).toHaveLength(elements.length);
    expect(await db.thumbnails.count()).toBe(0);
    expect(await db.mirrored.count()).toBe(0);
    db.close();
  });
});
