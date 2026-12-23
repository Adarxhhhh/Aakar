/**
 * Section 15.4 item 23: the app's name is written once, as `APP_NAME`. This reads every file that a person could see
 * a word of, and fails on a second spelling of it.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import i18n from '../app/i18n.ts';
import en from '../locales/en.json';
import { APP_NAME } from './appName.ts';

const root = fileURLToPath(new URL('../../../../', import.meta.url));

const SKIP = new Set(['node_modules', 'dist', 'dist-bench', 'models', 'ort', 'vectors', 'icons', 'fixtures']);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (SKIP.has(name)) return [];
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

/** Where words reach a person: the app, its page, its build, the command and the scripts that print. Documents are
 * written by hand and are not read here. */
const shown = [
  ...files(join(root, 'apps/web/src')),
  ...files(join(root, 'apps/web/build')),
  join(root, 'apps/web/index.html'),
  // The built copy of the app inside the package is made from the files above.
  ...files(join(root, 'packages/aakar')).filter((path) => !path.includes(`${sep}aakar${sep}app${sep}`)),
  ...files(join(root, 'scripts')),
].filter(
  (path) =>
    /\.(tsx?|mjs|js|json|html|css)$/.test(path) &&
    !/\.test\.tsx?$/.test(path) &&
    !/\.testing\.ts$/.test(path) &&
    !path.includes(`${sep}problems${sep}`) &&
    !path.includes(`${sep}prompts${sep}`) &&
    // The maintainer's tooling for building phases unattended: its words go to the maintainer and to the sessions
    // it starts, who must be told what the app is called, not to the people who use the app.
    !path.includes(`${sep}scripts${sep}orchestrate${sep}`),
);

const name = (path: string) => relative(root, path).split(sep).join('/');

/** Spellings of the name that are mistakes, whatever their case. */
const MISSPELT = new Set(['aakaar', 'akaar', 'akar', 'aakkar', 'aaakar']);

/**
 * The lines that write the name as a word other than the constant: `Aakar` or `AAKAR` typed out, or a misspelling.
 * The lowercase `aakar` is the command's name and the start of machine identifiers (`aakar.theme`, `.aakar`), and
 * names that run into other letters (`AakarDB`, `readAakar`) are code, not words a person reads. A web address is an
 * address, spelt as the place that holds it spells it (the repository in `package.json`), and is not read as words.
 */
export function strayLines(text: string): string[] {
  return text.split('\n').filter((line) =>
    (line.replace(/(?:git\+)?https?:\/\/\S+/g, '').match(/[A-Za-z]+/g) ?? []).some((word) => {
      const lower = word.toLowerCase();
      return (lower === 'aakar' && word !== 'aakar') || MISSPELT.has(lower);
    }),
  );
}

describe('the app’s name', () => {
  it('is one constant', () => {
    expect(APP_NAME).toBe('Aakar');
    expect(readFileSync(join(root, 'apps/web/src/shared/appName.ts'), 'utf8').trim()).toBe(
      `export const APP_NAME = '${APP_NAME}';`,
    );
  });

  it('is written nowhere else in the app, its page, its build, the command or the scripts', () => {
    const found = shown
      .filter((path) => name(path) !== 'apps/web/src/shared/appName.ts')
      .flatMap((path) =>
        strayLines(readFileSync(path, 'utf8')).map((line) => `${name(path)}: ${line.trim().slice(0, 100)}`),
      );
    expect(found).toEqual([]);
    expect(shown.length).toBeGreaterThan(100);
  });

  it('is put into the sentences by the translator, so that the strings hold no name', () => {
    expect(JSON.stringify(en)).toContain('{{appName}}');
    expect(i18n.t('save.persist')).toContain(`${APP_NAME} has asked`);
  });

  it('is told apart from a stray spelling', () => {
    expect(strayLines('Aakar keeps boards')).toEqual(['Aakar keeps boards']);
    expect(strayLines('AAKAR keeps boards')).toEqual(['AAKAR keeps boards']);
    expect(strayLines('Aakaar keeps boards')).toEqual(['Aakaar keeps boards']);
    expect(strayLines('Aakar-bound')).toEqual(['Aakar-bound']);
    expect(strayLines('the akar board')).toEqual(['the akar board']);
    expect(strayLines("aakar's boards")).toEqual([]);
    expect(strayLines("const KEY = 'aakar.theme'; await readAakar(text); new AakarDB()")).toEqual([]);
    // An address is not words, but the words around it are.
    expect(strayLines('"url": "git+https://github.com/Someone/Aakar.git",')).toEqual([]);
    expect(strayLines('See https://github.com/Someone/Aakar for Aakar')).toEqual([
      'See https://github.com/Someone/Aakar for Aakar',
    ]);
  });
});
