import { describe, expect, it } from 'vitest';
import { addText, crc32, readText, SCENE_KEY } from './png.ts';
import { emptyPng } from './testing.ts';

const bytesOf = (text: string) => new TextEncoder().encode(text);

describe('text inside a PNG', () => {
  it('uses the checksum PNG readers expect', () => {
    expect(crc32(bytesOf('123456789'))).toBe(0xcbf43926);
  });

  it('comes back as it went in, and leaves the picture around it alone', () => {
    const png = emptyPng();
    const text = '{"title":"Zürich → cache 🚀"}';
    const marked = addText(png, SCENE_KEY, text);
    expect(readText(marked, SCENE_KEY)).toBe(text);
    expect(readText(marked, 'other')).toBeNull();
    expect(marked.subarray(0, png.length - 12)).toEqual(png.subarray(0, png.length - 12));
    expect(marked.subarray(-12)).toEqual(png.subarray(-12));
  });

  it('finds nothing in a PNG without any, or in something else', () => {
    expect(readText(emptyPng(), SCENE_KEY)).toBeNull();
    expect(readText(bytesOf('not a picture at all'), SCENE_KEY)).toBeNull();
    expect(readText(new Uint8Array(), SCENE_KEY)).toBeNull();
  });

  it('stops at a chunk that claims to be longer than the file', () => {
    const marked = addText(emptyPng(), SCENE_KEY, 'hello');
    for (let end = 8; end < marked.length - 12; end++) {
      expect(readText(marked.subarray(0, end), SCENE_KEY)).toBeNull();
    }
    const lying = emptyPng().slice();
    new DataView(lying.buffer).setUint32(8, 0xffffffff);
    expect(readText(lying, SCENE_KEY)).toBeNull();
    expect(() => addText(lying, SCENE_KEY, 'x')).toThrow('Not a PNG');
  });
});
