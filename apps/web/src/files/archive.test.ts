import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { FILE_LIMIT, ImportError } from './aakar.ts';
import { fileName, isArchive, readArchive, slug, writeArchive } from './archive.ts';

const ID = 'abcdefghij_-012345678';

describe('the archive of everything', () => {
  it('holds a file per board and the preferences', () => {
    const zip = writeArchive([{ id: ID, title: 'URL shortener', text: '{"a":1}' }], { theme: 'dark' });
    expect(isArchive(zip)).toBe(true);
    expect(readArchive(zip)).toEqual({
      boards: [{ id: ID, title: `url-shortener-${ID}.aakar`, text: '{"a":1}' }],
      settings: { theme: 'dark' },
      templates: [],
    });
  });

  it('names files so that no title can reach outside them', () => {
    expect(slug('../../etc/passwd')).toBe('etc-passwd');
    expect(slug('  Café <b>  ')).toBe('cafe-b');
    expect(slug('数据')).toBe('board');
    expect(slug('x'.repeat(100))).toHaveLength(40);
    expect(fileName('A', ID)).toBe(`a-${ID}.aakar`);
  });

  it('ignores other files and unreadable preferences', () => {
    const zip = zipSync({
      'notes.txt': strToU8('hello'),
      'mine.aakar': strToU8('{}'),
      'settings.json': strToU8('{"type":"aakar-settings","version":1,"theme":"neon"}'),
    });
    expect(readArchive(zip)).toEqual({
      boards: [{ id: null, title: 'mine.aakar', text: '{}' }],
      settings: {},
      templates: [],
    });
  });

  it('is refused if it is not a zip of boards, or would unpack too large', () => {
    expect(() => readArchive(strToU8('PK nonsense'))).toThrow(new ImportError('type'));
    expect(() => readArchive(zipSync({ 'a.txt': strToU8('x') }))).toThrow(new ImportError('type'));
    const huge = zipSync({ 'big.aakar': new Uint8Array(FILE_LIMIT + 1) }, { level: 1 });
    expect(() => readArchive(huge)).toThrow(new ImportError('size'));
  });
});
