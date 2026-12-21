/**
 * Section 15.4 item 11 and section 14.1, Secrets in logs: the app has nowhere to put a secret, so none is stored, and
 * what it logs is masked as a safety net. This reads the code for the places a secret could come in, and the browser
 * test `e2e/secrets.spec.ts` looks at what a real session stores, logs and sends.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loopbackBase } from '../localai/routes/server.ts';
import { mask } from './logger.ts';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const SKIP = new Set(['node_modules', 'dist', 'dist-bench', 'models', 'ort', 'vectors', 'icons', 'app']);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory())
      return SKIP.has(name) && !path.endsWith(`web${sep}src${sep}app`) ? [] : files(path);
    return [path];
  });
}

/** What the app and the command are made of, less the tests, the 52 problems (which are words about systems), and prompts. */
const code = [
  ...files(join(root, 'apps/web/src')),
  ...files(join(root, 'packages/aakar/lib')),
  ...files(join(root, 'packages/aakar/bin')),
  join(root, 'apps/web/index.html'),
].filter(
  (path) =>
    /\.(tsx?|mjs|js|json|html|css)$/.test(path) &&
    !/\.test\.tsx?$/.test(path) &&
    !path.includes(`${sep}problems${sep}`) &&
    !path.includes(`${sep}prompts${sep}`),
);

const name = (path: string) => relative(root, path).split(sep).join('/');

/** The only two places that name a secret: the logger that hides one, and the address check that refuses one. */
const MAY_NAME = new Set(['apps/web/src/shared/logger.ts', 'apps/web/src/localai/routes/server.ts']);

describe('the places a secret could come in', () => {
  it('reads the app, its settings and the command', () => {
    const read = code.map(name);
    for (const one of [
      'apps/web/src/app/App.tsx',
      'apps/web/src/app/settings/SettingsDialog.tsx',
      'packages/aakar/lib/server.mjs',
    ]) {
      expect(read).toContain(one);
    }
  });

  it('has no field for a password', () => {
    const found = code.filter((path) =>
      /type=["']password["']|autocomplete=["'](current|new)-password/.test(readFileSync(path, 'utf8')),
    );
    expect(found.map(name)).toEqual([]);
  });

  it('never names an API key, a password or an authorisation header, but to hide or refuse one', () => {
    const word = /api[ _-]?key|password|passwd|\bbearer\b|authorization|x-api-key|client[_-]?secret/i;
    const found = code.filter((path) => word.test(readFileSync(path, 'utf8')) && !MAY_NAME.has(name(path)));
    expect(found.map(name)).toEqual([]);
  });

  it('sends no cookie or credentials with a request', () => {
    const found = code.filter((path) =>
      /credentials\s*:\s*["'](include|same-origin)["']/.test(readFileSync(path, 'utf8')),
    );
    expect(found.map(name)).toEqual([]);
  });

  it('refuses an address with a name and password in it', () => {
    expect(loopbackBase('http://user:secret@127.0.0.1:11434/v1')).toBeNull();
    expect(loopbackBase('http://127.0.0.1:11434/v1?key=abc')).toBeNull();
    expect(loopbackBase('http://127.0.0.1:11434/v1')).toBe('http://127.0.0.1:11434/v1');
  });
});

describe('what is logged', () => {
  it('is masked where it looks like a secret', () => {
    expect(mask('Authorization failed for Bearer abcdef0123456789')).not.toContain('abcdef0123456789');
    expect(mask('key sk-abcdefghijklmnop')).not.toContain('abcdefghijklmnop');
    expect(mask('password=hunter2hunter2')).toBe('password=[hidden]');
    expect(mask('a token eyJhbGciOi.eyJzdWIiOiIx.c2lnbmF0dXJl')).not.toContain('eyJhbGciOi');
  });

  it('leaves ordinary words alone', () => {
    expect(mask('board could not be opened - Error: quota')).toBe('board could not be opened - Error: quota');
  });
});
