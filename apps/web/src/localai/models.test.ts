/** The list of local models is whole, and agrees with the library and the page's policy (section 10.11). */
import { readFileSync } from 'node:fs';
import { prebuiltAppConfig, modelVersion } from '@mlc-ai/web-llm';
import { describe, expect, it } from 'vitest';
import { connectSources, headerCsp } from '../../build/csp.ts';
import {
  ALLOWED_HOSTS,
  LIBRARY_VERSION,
  LOCAL_MODELS,
  libraryRecord,
  nextSmaller,
  suggestSize,
} from './models.ts';

describe('the list of local models', () => {
  it('is the pinned library, at the version that is installed', () => {
    const installed = JSON.parse(
      readFileSync(new URL('../../node_modules/@mlc-ai/web-llm/package.json', import.meta.url), 'utf8'),
    ) as { version: string };
    const wanted = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
      dependencies: Record<string, string>;
    };
    expect(installed.version).toBe(LIBRARY_VERSION);
    // An exact version, with no range in front of it.
    expect(wanted.dependencies['@mlc-ai/web-llm']).toBe(LIBRARY_VERSION);
  });

  it('names only models, and compiled libraries, that the installed library has', () => {
    for (const model of LOCAL_MODELS) {
      const own = prebuiltAppConfig.model_list.find((one) => one.model_id === model.id);
      expect(own, `${model.id} is not in the library`).toBeDefined();
      expect(own!.model).toBe(`https://huggingface.co/${model.repo}`);
      expect(own!.model_lib.endsWith(`/${modelVersion}/${model.lib.split('/').slice(-1)[0]}`)).toBe(true);
      expect(model.lib).toContain(modelVersion);
      // The memory the picker shows is the library's own figure.
      expect(own!.vram_required_MB).toBe(model.memoryMB);
    }
  });

  it('offers three sizes, smallest first, and never a model that thinks aloud by default without saying so', () => {
    expect(LOCAL_MODELS.map((model) => model.size)).toEqual(['tiny', 'light', 'standard']);
    expect(LOCAL_MODELS.map((model) => model.downloadMB)).toEqual(
      [...LOCAL_MODELS.map((model) => model.downloadMB)].sort((a, b) => a - b),
    );
    for (const model of LOCAL_MODELS.filter((one) => one.id.startsWith('Qwen')))
      expect(model.thinking).toBe(true);
  });

  it('shows a licence name and link for each, and fetches at pinned revisions with hashes', () => {
    for (const model of LOCAL_MODELS) {
      expect(model.licence.name).not.toBe('');
      expect(model.licence.url).toMatch(/^https:\/\//);
      const record = libraryRecord(model, { overrides: { context_window_size: 4096 } });
      expect(record.model).toBe(`https://huggingface.co/${model.repo}/resolve/${model.revision}`);
      expect(record.model_lib).toMatch(
        /^https:\/\/raw\.githubusercontent\.com\/mlc-ai\/binary-mlc-llm-libs\/[0-9a-f]{40}\//,
      );
      expect(record.integrity.onFailure).toBe('error');
      expect(record.overrides).toEqual({ context_window_size: 4096 });
    }
  });

  it('has every address the files are fetched from on the list of allowed hosts', () => {
    const hosts = new Set(ALLOWED_HOSTS);
    for (const model of LOCAL_MODELS) {
      const record = libraryRecord(model, {});
      expect(hosts.has(new URL(record.model).origin)).toBe(true);
      expect(hosts.has(new URL(record.model_lib).origin)).toBe(true);
    }
  });

  it('is exactly what the content security policy lets the page connect to, besides itself and the loopback address', () => {
    const policy = headerCsp()
      .split('; ')
      .find((part) => part.startsWith('connect-src '))!;
    expect(policy.split(' ').slice(1)).toEqual([...connectSources()]);
    expect(connectSources()).toEqual(["'self'", 'http://127.0.0.1:*', ...ALLOWED_HOSTS]);
  });
});

describe('suggesting a size', () => {
  it('suggests Tiny at 4 GB or less and Light otherwise, and never Standard', () => {
    expect(suggestSize(2)).toBe('tiny');
    expect(suggestSize(4)).toBe('tiny');
    expect(suggestSize(8)).toBe('light');
    expect(suggestSize(undefined)).toBe('light');
  });

  it('does not suggest a size that failed here, but the next smaller one', () => {
    expect(suggestSize(8, ['light'])).toBe('tiny');
    expect(nextSmaller('standard', [])).toBe('light');
    expect(nextSmaller('standard', ['light'])).toBe('tiny');
    expect(nextSmaller('tiny', [])).toBeNull();
  });
});

describe('the document about local models', () => {
  const text = readFileSync(new URL('../../../../docs/LOCAL-MODELS.md', import.meta.url), 'utf8');

  it('lists every model, its licence and every host it is fetched from', () => {
    for (const model of LOCAL_MODELS) {
      expect(text).toContain(model.id);
      expect(text).toContain(model.licence.name);
      expect(text).toContain(model.licence.url);
    }
    for (const host of ALLOWED_HOSTS) expect(text).toContain(host);
  });
});
