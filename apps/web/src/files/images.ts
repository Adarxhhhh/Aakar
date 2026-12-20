/** What can be told about a picture from its bytes, without decoding it. */
import type { ImageType } from '../engine/index.ts';

export function sniffImage(bytes: Uint8Array): ImageType | null {
  const starts = (at: number, ...expected: number[]) => expected.every((byte, i) => bytes[at + i] === byte);
  if (starts(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (starts(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0, 0x47, 0x49, 0x46, 0x38)) return 'image/gif';
  if (starts(0, 0x52, 0x49, 0x46, 0x46) && starts(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  return null;
}

export interface Size {
  width: number;
  height: number;
}

/** Bytes as a number, most significant first. Past the end reads as zero. */
const big = (bytes: Uint8Array, at: number, count: number): number => {
  let value = 0;
  for (let i = 0; i < count; i++) value = value * 256 + (bytes[at + i] ?? 0);
  return value;
};
const little = (bytes: Uint8Array, at: number, count: number): number => {
  let value = 0;
  for (let i = count - 1; i >= 0; i--) value = value * 256 + (bytes[at + i] ?? 0);
  return value;
};
const tag = (bytes: Uint8Array, at: number): string => String.fromCodePoint(...bytes.subarray(at, at + 4));

/** The frame header markers, which are the ones that give the size. */
const startsFrame = (marker: number) =>
  marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;

/** A JPEG is a run of segments; the size is in the one that starts the frame. */
function jpegSize(bytes: Uint8Array): Size | null {
  let at = 2;
  while (at + 9 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1]!;
    if (marker === 0xff) at += 1;
    else if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) at += 2;
    else if (startsFrame(marker)) return { height: big(bytes, at + 5, 2), width: big(bytes, at + 7, 2) };
    else if (marker === 0xda || marker === 0xd9) return null;
    else at += 2 + big(bytes, at + 2, 2);
  }
  return null;
}

function webpSize(bytes: Uint8Array): Size | null {
  const kind = tag(bytes, 12);
  if (kind === 'VP8X') return { width: little(bytes, 24, 3) + 1, height: little(bytes, 27, 3) + 1 };
  if (kind === 'VP8 ') {
    return { width: little(bytes, 26, 2) & 0x3fff, height: little(bytes, 28, 2) & 0x3fff };
  }
  if (kind !== 'VP8L') return null;
  const bits = little(bytes, 21, 4);
  return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
}

const SIZES: Record<ImageType, (bytes: Uint8Array) => Size | null> = {
  'image/png': (bytes) =>
    tag(bytes, 12) === 'IHDR' ? { width: big(bytes, 16, 4), height: big(bytes, 20, 4) } : null,
  'image/gif': (bytes) => ({ width: little(bytes, 6, 2), height: little(bytes, 8, 2) }),
  'image/jpeg': jpegSize,
  'image/webp': webpSize,
};

/** The size the header gives, or null if it gives none. */
export function imageSize(bytes: Uint8Array): Size | null {
  const type = sniffImage(bytes);
  const size = type && SIZES[type](bytes);
  return size && size.width > 0 && size.height > 0 ? size : null;
}

export async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
