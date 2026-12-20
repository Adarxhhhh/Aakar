import { describe, expect, it } from 'vitest';
import { fromDisplayed, inTheDark, toDisplayed } from '../../render/darkMode.ts';
import type { Element } from '../../engine/index.ts';
import data from '../../data/components.json';
import { fromBase64 } from '../../engine/index.ts';
import { sniffImage } from '../../files/images.ts';
import { componentList } from './components.ts';

describe('component list', () => {
  it('is valid, with no kind twice', () => {
    expect(componentList.safeParse(data).success).toBe(true);
    expect(new Set(data.map((component) => component.kind)).size).toBe(data.length);
  });
});

describe('pictures', () => {
  const bytes = (text: string) => new TextEncoder().encode(text);

  it('are recognised by their bytes, and SVG is not one of them', () => {
    expect(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png');
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffImage(bytes('GIF89a'))).toBe('image/gif');
    expect(sniffImage(bytes('RIFF....WEBPVP8 '))).toBe('image/webp');
    expect(sniffImage(bytes('<svg onload="x">'))).toBeNull();
    expect(sniffImage(bytes('<!DOCTYPE html>'))).toBeNull();
    expect(fromBase64('R0lG')).toEqual(bytes('GIF'));
  });
});

describe('dark theme colours', () => {
  it('match the CSS filter, and lead back to the stored colour', () => {
    expect(toDisplayed('#1e1e1e')).toBe('#d3d3d3');
    expect(toDisplayed('#fff')).toBe('#121212');
    expect(toDisplayed('#ffffff80')).toBe('#12121280');
    expect(toDisplayed('transparent')).toBe('transparent');
    expect(fromDisplayed(toDisplayed('#868e96'))).toBe('#868e96');
  });

  it('are worked out once for each element', () => {
    const element = { strokeColor: '#1e1e1e', backgroundColor: 'transparent' } as Element;
    expect(inTheDark(element)).toBe(inTheDark(element));
    expect(element.strokeColor).toBe('#1e1e1e');
  });
});
