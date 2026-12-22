/**
 * The on-device database (section 12.1). Every change to its shape gets a new entry in `SCHEMA` with an
 * upgrade step, and a test that opens what each earlier version saved. Never drop user data.
 *
 * A version that rewrites what is already stored is marked `rewrites`. Before one is applied to a database that
 * holds an older version, `openDatabase` hands the old data over to be exported, so that a person can keep a
 * copy that no upgrade has touched (section 12.1). A version that only adds tables is not marked.
 */
import Dexie, { type Table, type Transaction } from 'dexie';
import type { Element } from '../engine/index.ts';
import type { AppState, BoardMeta, Picture } from '../files/board.ts';
import type { Notes } from '../files/notes.ts';
import type { TemplateRow } from '../files/template.ts';
import type { ReviewRecord } from '../review/record.ts';

export interface BoardRow {
  id: string;
  meta: BoardMeta;
  createdAt: number;
  updatedAt: number;
}

export interface SceneRow {
  boardId: string;
  /** Which tab's session may write to this board; see `writeChanges`. */
  owner: string;
  appState: AppState;
  /** Where the view was, or null to fit everything on opening. */
  viewport: { scrollX: number; scrollY: number; zoom: number } | null;
}

export type ReviewRow = ReviewRecord & { boardId: string };

/** One row for each element, so that saving writes only what changed. */
export interface ElementRow {
  boardId: string;
  id: string;
  element: Element;
}

export type FileRow = Picture & { boardId: string };

/** A small picture of a board for the home screen, kept as a `data:` address. Made again when stale. */
export interface ThumbnailRow {
  boardId: string;
  /** The board's `updatedAt` when this was drawn. */
  at: number;
  url: string;
}

/** What this device last wrote to, or read from, the folder for a board. */
export interface MirroredRow {
  boardId: string;
  name: string;
  /** The file's time then; a different one means that something else has changed it. */
  modified: number;
  updatedAt: number;
}

/** One step of the database's history. */
export interface SchemaVersion {
  version: number;
  stores: Record<string, string>;
  /** True when the step changes rows already stored, so that a copy is offered first. */
  rewrites?: boolean;
  upgrade?: (transaction: Transaction) => unknown;
}

export const SCHEMA: readonly SchemaVersion[] = [
  {
    version: 1,
    stores: {
      boards: 'id, updatedAt, meta.problem.id',
      scenes: 'boardId',
      elements: '[boardId+id], boardId',
      files: '[boardId+id], boardId',
      notes: 'boardId',
      reviews: 'id, boardId, [boardId+createdAt]',
      templates: 'id',
      settings: 'key',
    },
  },
  // Two new tables, so there is nothing to carry over.
  { version: 2, stores: { thumbnails: 'boardId', mirrored: 'boardId' } },
];

export class AakarDB extends Dexie {
  boards!: Table<BoardRow, string>;
  scenes!: Table<SceneRow, string>;
  elements!: Table<ElementRow, [string, string]>;
  files!: Table<FileRow, [string, string]>;
  notes!: Table<{ boardId: string; notes: Notes }, string>;
  settings!: Table<{ key: string; value: unknown }, string>;
  thumbnails!: Table<ThumbnailRow, string>;
  mirrored!: Table<MirroredRow, string>;
  templates!: Table<TemplateRow, string>;
  /** Made with the first version, and written to since reviews came. */
  reviews!: Table<ReviewRow, string>;

  /** `schema` is the whole history, or the part of it that a database already holds. */
  constructor(name = 'aakar', schema: readonly SchemaVersion[] = SCHEMA) {
    super(name);
    for (const { version, stores, upgrade } of schema) {
      const declared = this.version(version).stores(stores);
      if (upgrade) declared.upgrade(upgrade as (transaction: Transaction) => void);
    }
  }
}

/** The version a database is at now, or 0 where there is none. Looking creates nothing. */
export async function storedVersion(name: string): Promise<number> {
  if (!(await Dexie.exists(name))) return 0;
  const probe = new Dexie(name);
  try {
    await probe.open();
    return probe.verno;
  } finally {
    probe.close();
  }
}

/** Whether going from `stored` to the newest version in `schema` rewrites anything that is stored. */
export const rewritesFrom = (stored: number, schema: readonly SchemaVersion[] = SCHEMA): boolean =>
  stored > 0 && schema.some((step) => step.version > stored && step.rewrites);

/**
 * Opens the database at its newest version. Where that would rewrite what an older version stored, `backup` is
 * given the database as it still is (read it, nothing is changed) and is waited for first. If it throws, the
 * database is not upgraded and the error goes to the caller.
 */
export async function openDatabase(
  name: string | undefined,
  backup?: (old: AakarDB) => Promise<void>,
  schema: readonly SchemaVersion[] = SCHEMA,
): Promise<AakarDB> {
  const label = name ?? 'aakar';
  if (backup) {
    const stored = await storedVersion(label);
    if (rewritesFrom(stored, schema)) {
      const old = new AakarDB(
        label,
        schema.filter((step) => step.version <= stored),
      );
      try {
        await old.open();
        await backup(old);
      } finally {
        old.close();
      }
    }
  }
  const db = new AakarDB(label, schema);
  await db.open();
  return db;
}
