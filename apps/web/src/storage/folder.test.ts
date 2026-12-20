import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setup } from '../editor/testing.ts';
import { browserEnvironment } from '../engine/index.ts';
import { readAakar, writeAakar } from '../files/aakar.ts';
import { fullBoard } from '../files/testing.ts';
import { AakarDB } from './db.ts';
import type { Folder, FolderSystem } from './folder.ts';
import { Session } from './session.ts';

const env = browserEnvironment;
const sessions: Session[] = [];
let databases = 0;

afterEach(async () => {
  for (const session of sessions.splice(0)) await session.dispose();
});

/** A folder in memory, whose clock only moves forwards. */
function memoryFolder() {
  let clock = Date.now();
  const files = new Map<string, { text: string; modified: number }>();
  const folder: Folder & {
    files: typeof files;
    allowed: boolean;
    broken: boolean;
    put(name: string, text: string): void;
    board(): Promise<{ name: string; data: Awaited<ReturnType<typeof readAakar>> }>;
  } = {
    files,
    allowed: true,
    broken: false,
    name: 'designs',
    granted: async () => folder.allowed,
    ask: async () => (folder.allowed = true),
    list: async () =>
      [...files]
        .filter(([name]) => name.endsWith('.aakar'))
        .map(([name, { text, modified }]) => new File([text], name, { lastModified: modified })),
    async write(name: string, text: string) {
      if (folder.broken || !folder.allowed) throw new Error('refused');
      files.set(name, { text, modified: ++clock });
      return clock;
    },
    remove: async (name: string) => void files.delete(name),
    /** As git or a synced drive would. */
    put: (name: string, text: string) => void files.set(name, { text, modified: ++clock }),
    /** The only file, read back. */
    async board() {
      const [name, file] = [...files][0]!;
      return { name, data: await readAakar(file.text) };
    },
  };
  return folder;
}

type Memory = ReturnType<typeof memoryFolder>;

const systemFor = (folder: Memory): FolderSystem => ({
  pick: async () => ({ name: folder.name }),
  open: () => folder,
});

async function tab(folder: Memory | undefined, database = `folder-${++databases}`) {
  const kit = setup();
  const session = new Session({
    editor: kit.editor,
    env,
    untitled: 'Untitled board',
    preferences: { read: () => ({}), apply: () => undefined },
    database,
    folders: folder && systemFor(folder),
    folderDelay: 5,
  });
  sessions.push(session);
  await session.start();
  return { ...kit, session, database };
}

type Tab = Awaited<ReturnType<typeof tab>>;
const state = (open: Tab) => open.session.current();

/** A tab with one shape on a board, saved to the folder. */
async function mirrored(folder = memoryFolder()) {
  const open = await tab(folder);
  open.draw('r', [100, 100], [200, 180]);
  await open.session.flush();
  await open.session.chooseFolder();
  return { open, folder };
}

/** The same file, with its board's name changed by something else. */
function edited(folder: Memory, title: string) {
  const [name, file] = [...folder.files][0]!;
  const json = JSON.parse(file.text) as { board: { title: string } };
  json.board.title = title;
  folder.put(name, JSON.stringify(json));
}

const writes = (folder: Memory, check: (folder: Memory) => Promise<void> | void) =>
  vi.waitFor(() => check(folder));

describe('folder sync', () => {
  it('is not offered where the browser has no folders', async () => {
    const open = await tab(undefined);
    await vi.waitFor(() => expect(state(open).folder.status).toBe('unsupported'));
    await open.session.chooseFolder();
    expect(state(open).folder.status).toBe('unsupported');
  });

  it('writes every board to the folder chosen, and each change after a pause', async () => {
    const { open, folder } = await mirrored();
    expect(state(open).folder).toEqual({ status: 'on', name: 'designs', failed: false });
    expect((await folder.board()).name).toMatch(/^untitled-board-[\w-]{21}\.aakar$/);
    open.draw('r', [300, 100], [400, 180]);
    await open.session.flush();
    await writes(folder, async (f) => expect((await f.board()).data.elements).toHaveLength(2));
  });

  it('renames the file with the board, leaving no copy behind', async () => {
    const { open, folder } = await mirrored();
    await open.session.rename('URL shortener');
    await writes(folder, (f) =>
      expect([...f.files.keys()]).toEqual([expect.stringMatching(/^url-shortener-/)]),
    );
  });

  it('never removes a copy the user made of a board file', async () => {
    const { open, folder } = await mirrored();
    const [name, file] = [...folder.files][0]!;
    const copy = `backup-${name.slice(name.indexOf('-board-') + 7)}`;
    folder.put(copy, file.text);
    await open.session.rename('URL shortener');
    await writes(folder, (f) =>
      expect([...f.files.keys()].sort()).toEqual([copy, expect.stringMatching(/^url-/)]),
    );
    expect(state(open).conflict).toBeNull();
  });

  it('remembers the folder, and catches up on what was not written', async () => {
    const { open, folder } = await mirrored();
    open.draw('r', [300, 100], [400, 180]);
    // Saved to the database, but the page goes before the folder's pause is over.
    await open.session.flush();
    sessions.splice(0);
    await open.session.dispose();
    const again = await tab(folder, open.database);
    await vi.waitFor(() => expect(state(again).folder.status).toBe('on'));
    await writes(folder, async (f) => expect((await f.board()).data.elements).toHaveLength(2));
    expect(state(again).conflict).toBeNull();
  });

  it('never writes over a file that something else changed, without asking', async () => {
    const { open, folder } = await mirrored();
    edited(folder, 'From another machine');
    open.draw('r', [300, 100], [400, 180]);
    await open.session.flush();
    await vi.waitFor(() => expect(state(open).conflict).not.toBeNull());
    await open.session.hidden();
    expect((await folder.board()).data.meta.title).toBe('From another machine');

    await open.session.settleConflict('keep');
    expect(state(open).conflict).toBeNull();
    const kept = await folder.board();
    expect(kept.data.meta.title).toBe('Untitled board');
    expect(kept.data.elements).toHaveLength(2);
  });

  it('asks when a board with a newer file is opened, and takes the file if told to', async () => {
    const { open, folder } = await mirrored();
    const id = state(open).boardId!;
    await open.session.newBoard();
    const [name, file] = [...folder.files].find(([n]) => n.includes(id))!;
    const data = await readAakar(file.text);
    const [first] = data.elements;
    folder.put(name, writeAakar({ ...data, elements: [{ ...first!, x: 999 }] }, new Date()));

    await open.session.open(id);
    await vi.waitFor(() => expect(state(open).conflict).toEqual({ boardId: id, title: 'Untitled board' }));
    await open.session.settleConflict('file');
    expect(state(open)).toMatchObject({ boardId: id, status: 'ready', conflict: null });
    expect(open.engine.elements()[0]!.x).toBe(999);
    // Nothing more to ask about.
    await open.session.hidden();
    expect(state(open).conflict).toBeNull();
  });

  it('leaves a damaged file alone and says why it cannot be used', async () => {
    const { open, folder } = await mirrored();
    const [name] = [...folder.files.keys()];
    folder.put(name!, 'half writ');
    open.draw('r', [300, 100], [400, 180]);
    await open.session.flush();
    await vi.waitFor(() => expect(state(open).conflict).not.toBeNull());
    await open.session.settleConflict('file');
    expect(state(open).notice).toEqual({ key: 'file.refused.type' });
    expect(folder.files.get(name!)!.text).toBe('half writ');
    expect(open.engine.elements()).toHaveLength(2);
  });

  it('opens a board that only the folder has, under the name it came with', async () => {
    const { open, folder } = await mirrored();
    const data = await fullBoard();
    folder.put('shared-design.aakar', writeAakar(data, new Date()));
    folder.put('notes.txt', 'not a board');
    expect((await open.session.folderFiles()).map((f) => f.name)).toEqual(['shared-design.aakar']);

    await open.session.openFromFolder('shared-design.aakar');
    expect(state(open).title).toBe('URL shortener');
    expect(open.engine.elements()).toEqual(data.elements);
    expect(await open.session.folderFiles()).toEqual([]);
    await open.session.rename('Mine now');
    // A name the user gave the file stays.
    await writes(folder, async (f) =>
      expect((await readAakar(f.files.get('shared-design.aakar')!.text)).meta.title).toBe('Mine now'),
    );
  });

  it('refuses a board file from the folder that is not one', async () => {
    const { open, folder } = await mirrored();
    folder.put('bad.aakar', '{"type":"aakar","version":1}');
    await open.session.openFromFolder('bad.aakar');
    expect(state(open).notice).toEqual({ key: 'file.refused.invalid' });
    expect(await open.session.boards()).toHaveLength(1);
  });

  it('keeps the file of a board that is removed, and offers it again', async () => {
    const { open, folder } = await mirrored();
    await open.session.remove(state(open).boardId!);
    expect(folder.files.size).toBeGreaterThanOrEqual(1);
    expect((await open.session.folderFiles()).length).toBe(1);
  });

  it('waits to be allowed again, and says when a write fails', async () => {
    const { open, folder } = await mirrored();
    folder.broken = true;
    await open.session.rename('Broken');
    await vi.waitFor(() => expect(state(open).folder.failed).toBe(true));
    folder.broken = false;
    folder.allowed = false;
    await open.session.rename('Unallowed');
    await vi.waitFor(() => expect(state(open).folder.status).toBe('paused'));
    await open.session.reconnectFolder();
    expect(state(open).folder).toMatchObject({ status: 'on', failed: false });
    expect((await folder.board()).data.meta.title).toBe('Unallowed');
  });

  it('stops writing once told to, and leaves the files', async () => {
    const { open, folder } = await mirrored();
    await open.session.forgetFolder();
    expect(state(open).folder.status).toBe('off');
    await open.session.rename('Elsewhere');
    await open.session.hidden();
    expect((await folder.board()).data.meta.title).toBe('Untitled board');
    const db = new AakarDB(open.database);
    expect(await db.settings.get('folder')).toBeUndefined();
    db.close();
  });
});
