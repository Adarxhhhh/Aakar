/**
 * The drawing carried inside an exported PNG, so that the picture can be opened again (section 12.5).
 * It is an uncompressed `iTXt` chunk: nothing has to be unpacked to read it, so a small file cannot
 * turn into a huge one.
 */
const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The name of the chunk that holds a drawing. */
export const SCENE_KEY = 'aakar';

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export const isPng = (bytes: Uint8Array) => SIGNATURE.every((byte, i) => bytes[i] === byte);
const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

interface Chunk {
  type: string;
  /** Where the chunk starts, and what it holds. */
  at: number;
  data: Uint8Array;
}

/** Stops at the first chunk that claims to run past the end. */
function* chunks(png: Uint8Array): Iterable<Chunk> {
  let at = SIGNATURE.length;
  while (at + 12 <= png.length) {
    const length = view(png).getUint32(at);
    if (length > png.length - at - 12) return;
    const type = String.fromCodePoint(...png.subarray(at + 4, at + 8));
    yield { type, at, data: png.subarray(at + 8, at + 8 + length) };
    at += length + 12;
  }
}

/** A copy of the PNG with the text added just before its end. */
export function addText(png: Uint8Array, key: string, text: string): Uint8Array<ArrayBuffer> {
  const end = [...chunks(png)].find((chunk) => chunk.type === 'IEND');
  if (!isPng(png) || !end) throw new Error('Not a PNG');
  const encoder = new TextEncoder();
  // Keyword, then: not compressed, no language, no translated keyword.
  const head = encoder.encode(`${key}\0\0\0\0\0`);
  const body = encoder.encode(text);
  const chunk = new Uint8Array(12 + head.length + body.length);
  view(chunk).setUint32(0, head.length + body.length);
  chunk.set(encoder.encode('iTXt'), 4);
  chunk.set(head, 8);
  chunk.set(body, 8 + head.length);
  view(chunk).setUint32(chunk.length - 4, crc32(chunk.subarray(4, chunk.length - 4)));

  const result = new Uint8Array(png.length + chunk.length);
  result.set(png.subarray(0, end.at));
  result.set(chunk, end.at);
  result.set(png.subarray(end.at), end.at + chunk.length);
  return result;
}

/** The text stored under a key by `addText`, or null. */
export function readText(png: Uint8Array, key: string): string | null {
  if (!isPng(png)) return null;
  const head = new TextEncoder().encode(`${key}\0\0\0\0\0`);
  for (const { type, data } of chunks(png)) {
    if (type === 'iTXt' && data.length >= head.length && head.every((byte, i) => data[i] === byte)) {
      return new TextDecoder().decode(data.subarray(head.length));
    }
  }
  return null;
}
