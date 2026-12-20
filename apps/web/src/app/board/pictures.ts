/**
 * Takes in pictures (section 4.12). The type is read from the bytes, never trusted from a name or
 * label; SVG is refused; and a new picture is drawn afresh, which drops anything else its file held,
 * such as where a photo was taken.
 */
import { IMAGE_LIMITS, type FileData, type ImageType } from '../../engine';

export type Refusal = 'size' | 'type';

export function sniffImage(bytes: Uint8Array): ImageType | null {
  const starts = (at: number, ...expected: number[]) => expected.every((byte, i) => bytes[at + i] === byte);
  if (starts(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (starts(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0, 0x47, 0x49, 0x46, 0x38)) return 'image/gif';
  if (starts(0, 0x52, 0x49, 0x46, 0x46) && starts(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  return null;
}

export async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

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

export const fromBase64 = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(text), (character) => character.codePointAt(0)!);
