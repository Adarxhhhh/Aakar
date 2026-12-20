import { describe, expect, it } from 'vitest';
import { imageSize } from './images.ts';
import { png } from './testing.ts';

const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(
    parts.flatMap((part) => (typeof part === 'string' ? [...part].map((c) => c.charCodeAt(0)) : part)),
  );
const zeros = (count: number) => Array.from({ length: count }, () => 0);

describe('picture size from the header', () => {
  it('reads PNG and GIF', () => {
    expect(imageSize(png(300, 200))).toEqual({ width: 300, height: 200 });
    expect(imageSize(bytes('GIF89a', [0x2c, 1, 0xc8, 0]))).toEqual({ width: 300, height: 200 });
  });

  it('reads JPEG, past the segments before the frame', () => {
    const app = [0xff, 0xe0, 0, 4, 1, 2];
    const tables = [0xff, 0xc4, 0, 3, 0];
    const frame = [0xff, 0xc2, 0, 17, 8, 0, 200, 1, 0x2c, 3, ...zeros(9)];
    expect(imageSize(bytes([0xff, 0xd8], app, tables, frame))).toEqual({ width: 300, height: 200 });
  });

  it('reads each kind of WebP', () => {
    const riff = (kind: string, ...rest: number[]) => bytes('RIFF', zeros(4), 'WEBP', kind, zeros(4), rest);
    expect(imageSize(riff('VP8X', 0, 0, 0, 0, 0x2b, 1, 0, 199, 0, 0))).toEqual({ width: 300, height: 200 });
    expect(imageSize(riff('VP8 ', 0, 0, 0, 0x9d, 1, 0x2a, 0x2c, 1, 200, 0))).toEqual({
      width: 300,
      height: 200,
    });
    // 14 bits of width less one, then 14 of height less one.
    expect(imageSize(riff('VP8L', 0x2f, 0x2b, 0xc1, 0x31, 0))).toEqual({ width: 300, height: 200 });
  });

  it('gives nothing for a header that is cut short or missing', () => {
    expect(imageSize(png(0, 10))).toBeNull();
    expect(imageSize(bytes([0xff, 0xd8, 0xff, 0xda, 0, 2], zeros(20)))).toBeNull();
    expect(imageSize(bytes([0xff, 0xd8, 0xff]))).toBeNull();
    expect(imageSize(bytes('RIFF', zeros(4), 'WEBPJUNK', zeros(20)))).toBeNull();
    expect(imageSize(bytes('<svg width="1">'))).toBeNull();
  });
});
