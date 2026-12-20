/**
 * The `.aakar` file (section 12.4): versioned UTF-8 JSON. A file comes from a stranger as far as
 * this code is concerned, so every part of it is checked before any of it is used.
 */
import { z } from 'zod';
import {
  fromBase64,
  IMAGE_LIMITS,
  LIMITS,
  parseFile,
  Scene,
  toBase64,
  type Element,
} from '../engine/index.ts';
import { appStateSchema, metaSchema, worthKeeping, type BoardData, type Picture } from './board.ts';
import { imageSize, sha256, sniffImage } from './images.ts';
import { notesSchema } from './notes.ts';
import { byTime, EXPORTED_REVIEWS, readRecord } from '../review/record.ts';

/** Section 14.1. */
export const FILE_LIMIT = 50 * 1024 * 1024;
const VERSION = 1;

/** Why a file was turned away. The words shown for each are in the locale file. */
export type ImportProblem = 'size' | 'type' | 'version' | 'invalid' | 'picture' | 'storage';

export class ImportError extends Error {
  override name = 'ImportError';

  constructor(readonly problem: ImportProblem) {
    super(`File refused: ${problem}`);
  }
}

const time = z.number().int().min(0);

const fileSchema = z.strictObject({
  type: z.literal('aakar'),
  version: z.literal(VERSION),
  generator: z.literal('aakar'),
  exportedAt: z.string().max(40),
  board: metaSchema.extend({ createdAt: time.optional(), updatedAt: time.optional() }),
  elements: z.array(z.unknown()).max(LIMITS.elements),
  appState: appStateSchema,
  files: z.record(
    z.string().max(64),
    z.strictObject({ mime: z.string().max(32), dataURL: z.string(), created: time }),
  ),
  notes: notesSchema,
  // Written only when there are some, so that a board without them still opens in an earlier version.
  reviews: z.array(z.unknown()).max(EXPORTED_REVIEWS).optional(),
});

/** The pictures the elements show, in a fixed order. */
export const shownPictures = (elements: readonly Element[]): string[] =>
  [...new Set(elements.flatMap((element) => (element.type === 'image' ? [element.fileId] : [])))].sort(
    // By character code, so the order is the same whatever the language.
    (a, b) => Number(a > b) - Number(a < b),
  );

/** The same board always gives the same text, apart from the time of export. */
export function writeAakar(board: BoardData, exportedAt: Date): string {
  const files = new Map(board.files.map((file) => [file.id, file]));
  const shown = shownPictures(board.elements).flatMap((id) => files.get(id) ?? []);
  return JSON.stringify({
    type: 'aakar',
    version: VERSION,
    generator: 'aakar',
    exportedAt: exportedAt.toISOString(),
    board: { ...board.meta, createdAt: board.createdAt, updatedAt: board.updatedAt },
    elements: board.elements,
    appState: board.appState,
    files: Object.fromEntries(
      shown.map(({ id, mimeType, data, created }) => [
        id,
        { mime: mimeType, dataURL: `data:${mimeType};base64,${toBase64(data)}`, created },
      ]),
    ),
    notes: board.notes,
    ...(board.reviews?.length ? { reviews: board.reviews.slice(-EXPORTED_REVIEWS) } : {}),
  });
}

/** Checks a picture from its header, never decoding it, and that it is the one its id names. */
async function readPicture(
  id: string,
  { mime, dataURL, created }: { mime: string; dataURL: string; created: number },
): Promise<Picture> {
  const prefix = `data:${mime};base64,`;
  // Base64 takes four characters for three bytes.
  if (!dataURL.startsWith(prefix) || dataURL.length > prefix.length + (IMAGE_LIMITS.bytes * 4) / 3 + 4) {
    throw new ImportError('picture');
  }
  const data = fromBase64(dataURL.slice(prefix.length));
  const type = sniffImage(data);
  const size = imageSize(data);
  if (type !== mime || !size || (await sha256(data)) !== id) throw new ImportError('picture');
  return { ...parseFile({ id, mimeType: type, data, ...size }), created };
}

/** Says why a file that is not of this version's shape is refused. */
function refusal(json: unknown): ImportError {
  const { type, version } = (json ?? {}) as Record<string, unknown>;
  if (type !== 'aakar') return new ImportError('type');
  return new ImportError(typeof version === 'number' && version > VERSION ? 'version' : 'invalid');
}

async function parse(json: unknown, now: number): Promise<BoardData> {
  const result = fileSchema.safeParse(json);
  if (!result.success) throw refusal(json);
  const { board, appState, notes } = result.data;
  const { createdAt = now, updatedAt = now, ...meta } = board;
  const elements = Scene.from(result.data.elements.filter(worthKeeping)).all();
  const files: Picture[] = [];
  for (const id of shownPictures(elements)) {
    const file = result.data.files[id];
    if (file) files.push(await readPicture(id, file));
  }
  const reviews = (result.data.reviews ?? []).map(readRecord).sort(byTime);
  return {
    meta,
    createdAt,
    updatedAt,
    elements,
    appState,
    files,
    notes,
    ...(reviews.length ? { reviews } : {}),
  };
}

/** Throws an ImportError for anything that is not wholly a board this app can hold. */
export async function readAakar(text: string, now = Date.now()): Promise<BoardData> {
  if (text.length > FILE_LIMIT) throw new ImportError('size');
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ImportError('type');
  }
  try {
    return await parse(json, now);
  } catch (error) {
    // The engine's and the decoder's own errors all come to the same thing for the user.
    throw error instanceof ImportError ? error : new ImportError('invalid');
  }
}
