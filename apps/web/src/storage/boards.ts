/** Reading and writing whole boards. */
import { parseFile, Scene, type Element } from '../engine/index.ts';
import {
  appStateSchema,
  DEFAULT_APP_STATE,
  metaSchema,
  worthKeeping,
  type BoardData,
  type Picture,
} from '../files/board.ts';
import type { Notes } from '../files/notes.ts';
import { byTime, readRecord, type ReviewRecord } from '../review/record.ts';
import { without } from '../serialize/tidy.ts';
import { logError } from '../shared/logger.ts';
import type { AakarDB, BoardRow, SceneRow } from './db.ts';

export type Viewport = NonNullable<SceneRow['viewport']>;

export interface StoredBoard extends BoardData {
  viewport: Viewport | null;
}

export interface BoardSummary {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
}

/** Most recently changed first. */
export async function listBoards(db: AakarDB): Promise<BoardSummary[]> {
  const rows = await db.boards.orderBy('updatedAt').reverse().toArray();
  return rows.map(({ id, meta, createdAt, updatedAt }) => ({ id, title: meta.title, createdAt, updatedAt }));
}

const tables = (db: AakarDB) => [db.boards, db.scenes, db.elements, db.files, db.notes, db.reviews];

export async function createBoard(db: AakarDB, id: string, data: BoardData): Promise<void> {
  const { meta, createdAt, updatedAt, elements, appState, files, notes, reviews = [] } = data;
  await db.transaction('rw', tables(db), async () => {
    await db.boards.add({ id, meta, createdAt, updatedAt });
    await db.scenes.add({ boardId: id, owner: '', appState, viewport: null });
    await db.elements.bulkAdd(elements.map((element) => ({ boardId: id, id: element.id, element })));
    await db.files.bulkAdd(files.map((file) => ({ ...file, boardId: id })));
    await db.notes.add({ boardId: id, notes });
    for (const review of reviews) {
      // A copy of a board that is already here brings reviews with names that are taken.
      const taken = (await db.reviews.get(review.id)) !== undefined;
      await db.reviews.add({
        ...review,
        id: taken ? `${id}-${review.id}`.slice(0, 64) : review.id,
        boardId: id,
      });
    }
  });
}

const everything = (db: AakarDB) => [...tables(db), db.thumbnails, db.mirrored];

/** The caller must hold the board's lock. */
export async function deleteBoard(db: AakarDB, id: string): Promise<void> {
  await db.transaction('rw', everything(db), async () => {
    await db.elements.where('boardId').equals(id).delete();
    await db.files.where('boardId').equals(id).delete();
    await db.reviews.where('boardId').equals(id).delete();
    for (const table of [db.boards, db.scenes, db.notes, db.thumbnails, db.mirrored]) {
      await table.delete(id);
    }
  });
}

/** Puts other contents in place of a board's own. The caller must hold the board's lock. */
export async function replaceBoard(db: AakarDB, id: string, data: BoardData): Promise<void> {
  await db.transaction('rw', everything(db), async () => {
    const record = await db.mirrored.get(id);
    // A file that has not seen some of the reviews here does not take them away.
    const kept = new Map((await readReviews(db, id)).map((review) => [review.id, review]));
    for (const review of data.reviews ?? []) kept.set(review.id, review);
    await deleteBoard(db, id);
    await createBoard(db, id, { ...data, reviews: [...kept.values()].sort(byTime) });
    if (record) await db.mirrored.put(record);
  });
}

const usableViewport = (viewport: Viewport | null | undefined): Viewport | null => {
  if (!viewport) return null;
  const { scrollX, scrollY, zoom } = viewport;
  return Number.isFinite(scrollX) && Number.isFinite(scrollY) && zoom >= 0.1 && zoom <= 30
    ? { scrollX, scrollY, zoom }
    : null;
};

const checkedPicture = ({ created, id, mimeType, data, width, height }: Picture): Picture[] => {
  try {
    return [{ ...parseFile({ id, mimeType, data, width, height }), created }];
  } catch (error) {
    // One unreadable picture leaves a gap, not an unreadable board.
    logError('stored picture skipped', error);
    return [];
  }
};

/** Oldest first. One that cannot be read is left where it is and not shown. */
export async function readReviews(db: AakarDB, boardId: string): Promise<ReviewRecord[]> {
  const rows = await db.reviews.where('boardId').equals(boardId).toArray();
  return rows
    .flatMap((row) => {
      try {
        return [readRecord(without(row, 'boardId'))];
      } catch (error) {
        logError('stored review skipped', error);
        return [];
      }
    })
    .sort(byTime);
}

/** The problems that have been submitted on some board. */
export async function submittedProblems(db: AakarDB): Promise<Set<string>> {
  const boards = (await db.reviews.orderBy('boardId').uniqueKeys()) as string[];
  const rows = await db.boards.bulkGet(boards);
  return new Set(rows.flatMap((row) => row?.meta.problem.id ?? []));
}

/**
 * Undefined if there is no such board. Throws if what is stored cannot be read, in which case nothing
 * of it is touched.
 */
export async function readBoard(db: AakarDB, id: string): Promise<StoredBoard | undefined> {
  const [row, scene, elements, files, notes, reviews] = await db.transaction('r', tables(db), () =>
    Promise.all([
      db.boards.get(id),
      db.scenes.get(id),
      db.elements.where('boardId').equals(id).toArray(),
      db.files.where('boardId').equals(id).toArray(),
      db.notes.get(id),
      readReviews(db, id),
    ]),
  );
  if (!row) return undefined;
  const appState = appStateSchema.safeParse(scene?.appState);
  return {
    meta: metaSchema.parse(row.meta),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    elements: Scene.from(elements.map((entry): Element => entry.element).filter(worthKeeping)).all(),
    appState: appState.success ? appState.data : DEFAULT_APP_STATE,
    viewport: usableViewport(scene?.viewport),
    files: files.flatMap(checkedPicture),
    notes: notes?.notes ?? {},
    ...(reviews.length ? { reviews } : {}),
  };
}

/** Marks this session as the one writing the board, which stops any earlier one from doing so. */
export async function claimBoard(db: AakarDB, id: string, owner: string): Promise<void> {
  await db.transaction('rw', db.scenes, async () => {
    if (!(await db.scenes.update(id, { owner }))) {
      await db.scenes.add({ boardId: id, owner, appState: DEFAULT_APP_STATE, viewport: null });
    }
  });
}

/** Another session has claimed the board since this one did. */
export class LostBoard extends Error {
  override name = 'LostBoard';
}

export interface Changes {
  put: readonly Element[];
  remove: readonly string[];
  addFiles: readonly Picture[];
  removeFiles: readonly string[];
  view: Pick<SceneRow, 'appState' | 'viewport'>;
  /** When the content changed; null if only the view did. */
  updatedAt: number | null;
}

/** Writes one batch of changes, all or nothing, if this session still owns the board. */
export async function writeChanges(
  db: AakarDB,
  boardId: string,
  owner: string,
  changes: Changes,
): Promise<void> {
  const { put, remove, addFiles, removeFiles, view, updatedAt } = changes;
  const keys = (ids: readonly string[]) => ids.map((id): [string, string] => [boardId, id]);
  await db.transaction('rw', tables(db), () =>
    Promise.all([
      db.scenes.get(boardId).then((scene) => {
        if (scene?.owner !== owner) throw new LostBoard();
      }),
      db.elements.bulkPut(put.map((element) => ({ boardId, id: element.id, element }))),
      db.elements.bulkDelete(keys(remove)),
      db.files.bulkPut(addFiles.map((file) => ({ ...file, boardId }))),
      db.files.bulkDelete(keys(removeFiles)),
      db.scenes.update(boardId, view),
      updatedAt === null ? undefined : db.boards.update(boardId, { updatedAt }),
    ]),
  );
}

/**
 * The same as the page closes. A closing page hears no answers, so nothing is read first: every
 * request is made at once and the transaction committed. The caller must still hold the board's lock.
 */
export function writeOnClose(db: AakarDB, board: BoardRow, owner: string, changes: Changes): void {
  const { put, remove, addFiles, removeFiles, view, updatedAt } = changes;
  const transaction = db.backendDB().transaction(['boards', 'scenes', 'elements', 'files'], 'readwrite');
  const store = (name: string) => transaction.objectStore(name);
  const boardId = board.id;
  for (const element of put) store('elements').put({ boardId, id: element.id, element });
  for (const id of remove) store('elements').delete([boardId, id]);
  for (const file of addFiles) store('files').put({ ...file, boardId });
  for (const id of removeFiles) store('files').delete([boardId, id]);
  store('scenes').put({ boardId, owner, ...view });
  if (updatedAt !== null) store('boards').put({ ...board, updatedAt });
  transaction.commit?.();
}

/** Adds a review, or writes one again, if this session still owns the board. */
export async function writeReview(
  db: AakarDB,
  boardId: string,
  owner: string,
  review: ReviewRecord,
  updatedAt: number,
): Promise<void> {
  await db.transaction('rw', db.scenes, db.reviews, db.boards, async () => {
    if ((await db.scenes.get(boardId))?.owner !== owner) throw new LostBoard();
    await db.reviews.put({ ...review, boardId });
    await db.boards.update(boardId, { updatedAt });
  });
}

/** Writes a board's notes, if this session still owns the board. */
export async function writeNotes(
  db: AakarDB,
  boardId: string,
  owner: string,
  notes: Notes,
  updatedAt: number,
): Promise<void> {
  await db.transaction('rw', db.scenes, db.notes, db.boards, async () => {
    if ((await db.scenes.get(boardId))?.owner !== owner) throw new LostBoard();
    await db.notes.put({ boardId, notes });
    await db.boards.update(boardId, { updatedAt });
  });
}

/** Writes what a board is about and where its interview has got to, if this session still owns it. */
export async function writeMeta(
  db: AakarDB,
  boardId: string,
  owner: string,
  meta: BoardData['meta'],
  updatedAt: number,
): Promise<void> {
  await db.transaction('rw', db.scenes, db.boards, async () => {
    if ((await db.scenes.get(boardId))?.owner !== owner) throw new LostBoard();
    await db.boards.update(boardId, { meta, updatedAt });
  });
}
