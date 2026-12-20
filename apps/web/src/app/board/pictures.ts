/**
 * Takes in pictures (section 4.12). The type is read from the bytes, never trusted from a name or
 * label; SVG is refused; and a new picture is drawn afresh, which drops anything else its file held,
 * such as where a photo was taken.
 */
import type { Editor } from '../../editor/editor';
import { fromBase64, IMAGE_LIMITS, type Clipboard, type FileData } from '../../engine';
import { imageSize, sha256, sniffImage } from '../../files/images';
import { logError } from '../../shared/logger';

export type Refusal = 'size' | 'type';

/** More than this many pixels would take too much memory to decode, however small the file. */
const MOST_PIXELS = 40_000_000;

type Bytes = Uint8Array<ArrayBuffer>;

async function encode(bitmap: ImageBitmap, scale: number, type: string): Promise<Bytes | null> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.9));
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}

/** `keep` stores a picture that already fits as it is, for one that this app wrote before. */
export async function readPicture(blob: Blob, keep = false): Promise<FileData | Refusal> {
  if (blob.size > IMAGE_LIMITS.bytes) return 'size';
  const original = new Uint8Array(await blob.arrayBuffer());
  const type = sniffImage(original);
  if (!type) return 'type';
  const size = imageSize(original);
  if (size && size.width * size.height > MOST_PIXELS) return 'size';
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([original], { type }));
  } catch {
    return 'type';
  }
  try {
    const scale = Math.min(1, IMAGE_LIMITS.edge / Math.max(bitmap.width, bitmap.height));
    let data: Bytes | null = keep && scale === 1 ? original : null;
    // A JPEG stays one; everything else keeps its transparency as PNG, unless that is too big.
    for (const format of type === 'image/jpeg' ? ['image/jpeg'] : ['image/png', 'image/webp', 'image/jpeg']) {
      if (data && data.length <= IMAGE_LIMITS.bytes) break;
      data = await encode(bitmap, scale, format);
    }
    const mimeType = data && sniffImage(data);
    if (!data || !mimeType || data.length > IMAGE_LIMITS.bytes) return 'size';
    return {
      id: await sha256(data),
      mimeType,
      data,
      width: Math.max(1, Math.round(bitmap.width * scale)),
      height: Math.max(1, Math.round(bitmap.height * scale)),
    };
  } finally {
    bitmap.close();
  }
}

/**
 * Takes in the pictures a clipboard or saved template carries, checking each as if it were a new
 * file. Returns the ids this board now knows them by.
 */
export async function adoptPictures(
  editor: Editor,
  files: Clipboard['files'],
  refuse: (why: Refusal) => void,
): Promise<Map<string, string>> {
  const renamed = new Map<string, string>();
  for (const { id, data } of files) {
    try {
      const picture = await readPicture(new Blob([fromBase64(data)]), true);
      if (typeof picture === 'string') refuse(picture);
      else {
        editor.engine.addFile(picture);
        renamed.set(id, picture.id);
      }
    } catch (error) {
      logError('pasted picture refused', error);
    }
  }
  return renamed;
}
