/**
 * The on-device database (section 12.1). Every change to its shape gets a new `version(n)` with an
 * upgrade step, and a test that opens what each earlier version saved. Never drop user data.
 */
import Dexie, { type Table } from 'dexie';
import type { Element } from '../engine/index.ts';
import type { AppState, BoardMeta, Picture } from '../files/board.ts';
import type { Notes } from '../files/notes.ts';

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

/** One row for each element, so that saving writes only what changed. */
export interface ElementRow {
  boardId: string;
  id: string;
  element: Element;
}

export type FileRow = Picture & { boardId: string };

export class AakarDB extends Dexie {
  boards!: Table<BoardRow, string>;
  scenes!: Table<SceneRow, string>;
  elements!: Table<ElementRow, [string, string]>;
  files!: Table<FileRow, [string, string]>;
  notes!: Table<{ boardId: string; notes: Notes }, string>;
  settings!: Table<{ key: string; value: unknown }, string>;

  constructor(name = 'aakar') {
    super(name);
    this.version(1).stores({
      boards: 'id, updatedAt, meta.problem.id',
      scenes: 'boardId',
      elements: '[boardId+id], boardId',
      files: '[boardId+id], boardId',
      notes: 'boardId',
      reviews: 'id, boardId, [boardId+createdAt]',
      templates: 'id',
      settings: 'key',
    });
  }
}
