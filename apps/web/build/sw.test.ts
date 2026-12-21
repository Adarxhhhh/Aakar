/** What the service worker may touch (D99): its own caches and its own origin, so a local model's storage is safe from it. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const worker = readFileSync(new URL('./sw.template.js', import.meta.url), 'utf8');

describe('the service worker', () => {
  it('deletes only caches it made itself, so the in-browser model, which the library keeps in caches named webllm/…, is left alone', () => {
    const deleted =
      /keys\s*\.filter\(([\s\S]*?)\)\s*\.map\(\(k\) => caches\.delete\(k\)\)/.exec(worker)?.[1] ?? '';
    expect(deleted).toContain('k.startsWith(PREFIX)');
    expect(deleted).toContain('k.startsWith(MEANING_PREFIX)');
    expect(deleted).not.toMatch(/webllm|=> true|return true/);
    expect(worker).toContain("const PREFIX = 'aakar-shell-'");
    expect(worker).toContain("const MEANING_PREFIX = 'aakar-meaning-'");
  });

  it('leaves every request to another origin to the browser, which is where a model is downloaded from', () => {
    expect(worker).toMatch(/new URL\(request\.url\)\.origin !== self\.location\.origin\) return;/);
  });
});
