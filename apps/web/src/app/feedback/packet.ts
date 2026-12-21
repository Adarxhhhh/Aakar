/** Saves the folder for a chat window (see `review/packet.ts`), to a folder the person picks or as a `.zip`. */
import { zipSync, type Zippable } from 'fflate';
import type { BoardData } from '../../files/board';
import { packetFiles, packetFolder, type PacketFile } from '../../review/packet';
import { COMPACT_TOKENS } from '../../serialize/compact';
import type { PreviousReview } from '../../serialize/digest';
import { buildReview } from '../../serialize/reviewInput';
import { download } from '../download';
import { boardPictures, pngOf } from './pictures';

/** The parts of the File System Access API that this needs. */
type Directory = FileSystemDirectoryHandle;
type Picker = (options: { id: string; mode: 'readwrite' }) => Promise<Directory>;

const picker = (): Picker | undefined => (window as { showDirectoryPicker?: Picker }).showDirectoryPicker;

export const canPickFolder = (): boolean => picker() !== undefined;

/** Nothing on the board: nothing to take anywhere. */
export async function makePacket(
  board: BoardData,
  now: number,
  previous?: PreviousReview,
): Promise<PacketFile[]> {
  if (!board.elements.some((element) => !element.isDeleted)) return [];
  const images = await boardPictures(board);
  const { input } = buildReview(board, { now, compactTo: COMPACT_TOKENS, previous });
  return packetFiles(input, images, images.map(pngOf));
}

/** A folder name that nothing in `parent` has yet. */
async function freeName(parent: Directory, wanted: string): Promise<string> {
  for (let n = 1; ; n++) {
    const name = n === 1 ? wanted : `${wanted}-${n}`;
    try {
      await parent.getDirectoryHandle(name);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'NotFoundError') return name;
      throw error;
    }
  }
}

async function put(folder: Directory, path: string, bytes: Uint8Array): Promise<void> {
  const parts = path.split('/');
  let at = folder;
  for (const part of parts.slice(0, -1)) at = await at.getDirectoryHandle(part, { create: true });
  const file = await at.getFileHandle(parts.at(-1)!, { create: true });
  const writer = await file.createWritable();
  await writer.write(bytes as Uint8Array<ArrayBuffer>);
  await writer.close();
}

/**
 * Asks for a folder, then makes the packet and writes it into a new folder of its own inside. The
 * folder is asked for first, because the browser only allows that straight after a click.
 * Returns the folder's name, or null if the person backed out or there was nothing to save.
 */
export async function saveToFolder(
  board: BoardData,
  now: number,
  previous?: PreviousReview,
): Promise<string | null> {
  const pick = picker();
  if (!pick) return null;
  let parent: Directory;
  try {
    parent = await pick.call(window, { id: 'aakar-review', mode: 'readwrite' });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return null;
    throw error;
  }
  const files = await makePacket(board, now, previous);
  if (!files.length) return null;
  const name = await freeName(parent, packetFolder(board.meta.title, new Date(now)));
  const folder = await parent.getDirectoryHandle(name, { create: true });
  for (const { path, bytes } of files) await put(folder, path, bytes);
  return name;
}

/** Where a folder cannot be picked, or the person prefers one file. */
export async function saveAsZip(
  board: BoardData,
  now: number,
  previous?: PreviousReview,
): Promise<string | null> {
  const files = await makePacket(board, now, previous);
  if (!files.length) return null;
  const name = packetFolder(board.meta.title, new Date(now));
  const zippable: Zippable = {};
  for (const { path, bytes } of files)
    zippable[`${name}/${path}`] = [bytes, { level: path.endsWith('.png') ? 0 : 6 }];
  const blob = new Blob([new Uint8Array(zipSync(zippable))], { type: 'application/zip' });
  download({ name: `${name}.zip`, blob });
  return `${name}.zip`;
}
