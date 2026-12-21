import { describe, expect, it } from 'vitest';
import { initialScripts, LIBRARY_CHUNK, scanText } from './bundle-rules.mjs';
import { findViolations, isAllowed } from './license-policy.mjs';

const pkg = (name: string) => [{ name }];

describe('licence policy', () => {
  it('reads dual and combined expressions', () => {
    expect(isAllowed('(MPL-2.0 OR Apache-2.0)')).toBe(true);
    expect(isAllowed('MIT AND GPL-3.0')).toBe(false);
    expect(isAllowed('Unknown')).toBe(false);
  });
  it('fails on a copyleft dependency', () => {
    expect(findViolations({}, { 'GPL-3.0': pkg('bad') })).toEqual(['bad: GPL-3.0 (development)']);
  });
  it('allows a named development tool', () => {
    expect(findViolations({}, { 'MPL-2.0': pkg('axe-core') })).toEqual([]);
  });
  it('fails if that tool starts shipping', () => {
    const listing = { 'MPL-2.0': pkg('axe-core') };
    expect(findViolations(listing, listing)).toEqual(['axe-core: MPL-2.0 (ships to users)']);
  });
});

describe('the first page’s JavaScript', () => {
  const html = [
    '<script type="module" crossorigin src="./assets/index.js"></script>',
    '<link rel="modulepreload" crossorigin href="./assets/shared.js">',
    '<link rel="stylesheet" href="./assets/index.css">',
  ].join('\n');
  const files: Record<string, string> = {
    'assets/index.js': 'import{a}from"./shared.js";import"./side.js";const b=()=>import("./later.js");',
    'assets/shared.js': 'export{c}from"./deep.js";',
    'assets/side.js': '',
    'assets/deep.js': '',
  };

  it('is what the page names and imports at the top, and not what is fetched later', () => {
    expect(initialScripts(html, (path: string) => files[path]!).sort()).toEqual([
      'assets/deep.js',
      'assets/index.js',
      'assets/shared.js',
      'assets/side.js',
    ]);
  });
});

describe('bundle rules', () => {
  it.each([
    'fetch("https://api.openai.com/v1")',
    'headers["x-api-key"]',
    'const k="sk-abcdefghijklmnopqrstuv"',
    'src="https://cdn.example.com/a.js"',
    'Object.assign(window,{aakarBench:editor})',
  ])('rejects %s', (text) => {
    expect(scanText(text).length).toBeGreaterThan(0);
  });
  it('allows a named help link, and nothing else at the same shortener', () => {
    expect(scanText('See http://bit.ly/2kdckMn`')).toEqual([]);
    expect(scanText('"https://bit.ly/other"')).toEqual(['unexpected host bit.ly']);
    expect(scanText('"http://bit.ly/2kdckMnX"')).toEqual(['unexpected host bit.ly']);
  });
  it('accepts namespace and loopback addresses', () => {
    expect(scanText('"http://www.w3.org/2000/svg" http://127.0.0.1:11434')).toEqual([]);
  });

  it('lets the sentence-model library name its own default hosts, and no other file', () => {
    const text = '"https://huggingface.co" "https://cdn.jsdelivr.net/npm/x"';
    expect(scanText(text)).toEqual(['unexpected host huggingface.co', 'unexpected host cdn.jsdelivr.net']);
    expect(scanText(text, { library: true })).toEqual([]);
    expect(scanText('"https://example.org"', { library: true })).toEqual(['unexpected host example.org']);
    expect(scanText('"https://api.openai.com/v1"', { library: true })).toContain('AI vendor host');
    expect(LIBRARY_CHUNK.test('/x/dist/assets/meaningWorker-ArwU8IzG.js')).toBe(true);
    expect(LIBRARY_CHUNK.test('/x/dist/assets/index-ArwU8IzG.js')).toBe(false);
  });
});
