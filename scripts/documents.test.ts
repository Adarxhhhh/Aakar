/**
 * Section 15.4 item 17 (and sections 14.1 and 15.5): the documents a release needs are there, say what they must, and
 * keep to what the code does. A document that lists the hosts the app contacts is held to the list in the code.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import models from '../apps/web/src/data/local-models.json' with { type: 'json' };

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts;

const DOCUMENTS = [
  'LICENSE',
  'README.md',
  'PRIVACY.md',
  'SECURITY.md',
  'CONTRIBUTING.md',
  'CODE_OF_CONDUCT.md',
  'NOTICE.md',
  'docs/ROADMAP.md',
  'docs/USABILITY.md',
  'docs/RELEASE-CHECKLIST.md',
  'docs/RELEASE-NOTES.md',
  'docs/DECISIONS.md',
  'docs/COMMAND.md',
  'docs/LOCAL-MODELS.md',
  '.github/PULL_REQUEST_TEMPLATE.md',
  '.github/ISSUE_TEMPLATE/bug_report.md',
  '.github/ISSUE_TEMPLATE/feature_request.md',
  '.github/ISSUE_TEMPLATE/problem_idea.md',
  '.github/dependabot.yml',
];

describe('the documents of a release', () => {
  it.each(DOCUMENTS)('has %s, and it says something', (path) => {
    expect(existsSync(join(root, path)), path).toBe(true);
    expect(read(path).trim().length).toBeGreaterThan(100);
  });

  it('has the MIT licence', () => {
    expect(read('LICENSE')).toMatch(/^MIT License/);
    expect(read('LICENSE')).toMatch(/Permission is hereby granted, free of charge/);
  });

  it('ships the licence with the command', () => {
    expect(read('packages/aakar/package.json')).toContain('"LICENSE"');
  });
});

describe('PRIVACY.md', () => {
  const privacy = read('PRIVACY.md');

  it('names every host the page may connect to, and the local one', () => {
    for (const origin of models.allowedHosts) expect(privacy, origin).toContain(new URL(origin).hostname);
    expect(privacy).toContain('127.0.0.1');
  });

  it('names every preference the app keeps in the browser', () => {
    const keys = new Set<string>();
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.tsx?$/.test(name) && !/\.test\./.test(name)) {
          for (const [, key] of readFileSync(path, 'utf8').matchAll(/['"`](aakar\.[a-zA-Z]+)['"`]/g))
            keys.add(key!);
        }
      }
    };
    walk(join(root, 'apps/web/src'));
    expect(keys.size).toBeGreaterThan(5);
    for (const key of keys) expect(privacy, key).toContain(key);
  });

  it('says that nothing is sent without being asked, and how to delete everything', () => {
    expect(privacy).toMatch(/no telemetry/i);
    expect(privacy).toContain('Delete all my data');
    expect(privacy).toMatch(/only after you press \*\*Download\*\*/i);
  });
});

describe('SECURITY.md', () => {
  it('asks for private reports through GitHub’s security advisories', () => {
    const security = read('SECURITY.md');
    expect(security).toMatch(/private security advisories/i);
    expect(security).toContain('Report a vulnerability');
  });
});

describe('NOTICE.md', () => {
  const notice = read('NOTICE.md');

  it('carries the Apache-2.0 notice for the bundled embedding model', () => {
    expect(notice).toContain('all-MiniLM-L6-v2');
    expect(notice).toContain('Apache License, Version 2.0');
    expect(notice).toContain('https://www.apache.org/licenses/LICENSE-2.0');
  });

  it('links the licence of every chat model that can be downloaded, and says none is bundled', () => {
    for (const { licence } of models.models) expect(notice, licence.url).toContain(licence.url);
    expect(notice).toMatch(/No chat model is bundled/);
  });
});

describe('CONTRIBUTING.md', () => {
  it('explains how to add a problem, a framework preset and phrases, with the checks CI runs', () => {
    const contributing = read('CONTRIBUTING.md');
    for (const heading of [
      'Adding a problem',
      'Adding a framework preset',
      'Adding words the app recognises',
    ]) {
      expect(contributing).toContain(`## ${heading}`);
    }
    expect(contributing).toContain('pnpm check:problems');
  });

  it('only names pnpm scripts that exist', () => {
    const builtin = new Set(['install', 'exec', 'dev', 'test', 'format']);
    for (const path of ['CONTRIBUTING.md', 'README.md', 'docs/COMMAND.md', 'docs/RELEASE-CHECKLIST.md']) {
      for (const [, name] of read(path).matchAll(/\bpnpm (?!--)(?:run )?([a-z][a-z0-9:-]*)/g)) {
        expect(name! in scripts || builtin.has(name!), `${path}: pnpm ${name}`).toBe(true);
      }
    }
  });
});

describe('links between the documents', () => {
  const documents = [
    'README.md',
    'CONTRIBUTING.md',
    'SECURITY.md',
    'PRIVACY.md',
    'NOTICE.md',
    ...DOCUMENTS,
  ].filter((path) => path.endsWith('.md'));
  it.each([...new Set(documents)])('%s links only to files that are there', (path) => {
    const folder = join(root, path, '..');
    const missing = [...read(path).matchAll(/\]\((?!https?:|mailto:|#)([^)#\s]+)/g)]
      .map(([, target]) => target!)
      .filter((target) => !existsSync(join(folder, target)));
    expect(missing.map((target) => relative(root, join(folder, target)).split(sep).join('/'))).toEqual([]);
  });
});
