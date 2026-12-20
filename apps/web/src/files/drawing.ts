/** The drawing that travels inside an exported PNG: the board's shapes and pictures, and nothing else. */
import type { Element } from '../engine/index.ts';
import { FILE_LIMIT, writeAakar } from './aakar.ts';
import { emptyBoard, type AppState, type Picture } from './board.ts';
import { isPng, readText, SCENE_KEY } from './png.ts';

export interface Drawing {
  title: string;
  /** Bottom first. */
  elements: readonly Element[];
  files: readonly Picture[];
  appState: AppState;
}

/** A `.aakar` file with no notes, brief or timer, since a picture is made to be handed round. */
export const writeDrawing = ({ title, elements, files, appState }: Drawing, at: Date): string =>
  writeAakar({ ...emptyBoard(title, at.getTime()), elements, files, appState }, at);

/** The `.aakar` text inside a PNG, unchecked, or null if there is none. */
export async function drawingIn(file: Blob): Promise<string | null> {
  if (file.size > FILE_LIMIT) return null;
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  return isPng(head) ? readText(new Uint8Array(await file.arrayBuffer()), SCENE_KEY) : null;
}
