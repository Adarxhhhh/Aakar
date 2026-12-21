import { afterEach, describe, expect, it, vi } from 'vitest';
import { commandBase, findCommand, listServerModels, loopbackBase } from './server.ts';

afterEach(() => vi.unstubAllGlobals());

const answer = (body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status: 200, headers });

describe('the command’s same-origin path', () => {
  it('is on the page’s own origin', () => {
    expect(commandBase('http://127.0.0.1:5757')).toBe('http://127.0.0.1:5757/ollama/v1');
  });

  it('is kept as it is on the page’s own origin, and is not read as a loopback address elsewhere', () => {
    const own = 'http://localhost:5757';
    expect(loopbackBase('http://localhost:5757/ollama/v1', own)).toBe('http://localhost:5757/ollama/v1');
    // Without the page’s own origin the old rule stands: localhost is 127.0.0.1.
    expect(loopbackBase('http://localhost:5757/ollama/v1')).toBe('http://127.0.0.1:5757/ollama/v1');
    // The page's origin is no licence for any other address.
    expect(loopbackBase('http://localhost:6000/v1', own)).toBe('http://127.0.0.1:6000/v1');
    expect(loopbackBase('https://example.com/ollama/v1', own)).toBeNull();
    expect(loopbackBase('http://192.168.0.2:5757/ollama/v1', 'http://192.168.0.2:5757')).toBeNull();
  });

  it('is found by its header, on the page’s own origin only', async () => {
    const fetched: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      fetched.push(url);
      // The command answers even when Ollama is not running; its answer says so.
      return Promise.resolve(
        new Response('{"error":"Nothing answered on this computer at the Ollama address."}', {
          status: 502,
          headers: { 'x-aakar-command': '1' },
        }),
      );
    });
    expect(await findCommand('http://127.0.0.1:5757', new AbortController().signal)).toBe(
      'http://127.0.0.1:5757/ollama/v1',
    );
    expect(fetched).toEqual(['http://127.0.0.1:5757/ollama/api/tags']);
  });

  it('is not found on a page that something else served, or when nothing answers', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('<!doctype html>', { status: 200 })));
    expect(await findCommand('http://127.0.0.1:4173', new AbortController().signal)).toBeNull();
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('failed')));
    expect(await findCommand('http://127.0.0.1:4173', new AbortController().signal)).toBeNull();
  });
});

describe('the list of models', () => {
  it('is read from Ollama’s own list beside the base, whether that is Ollama or the command', async () => {
    const fetched: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      fetched.push(url);
      return Promise.resolve(answer({ models: [{ name: 'qwen3:4b' }] }));
    });
    const signal = new AbortController().signal;
    expect(await listServerModels('http://127.0.0.1:11434/v1', signal)).toEqual(['qwen3:4b']);
    expect(await listServerModels('http://127.0.0.1:5757/ollama/v1', signal)).toEqual(['qwen3:4b']);
    expect(fetched).toEqual(['http://127.0.0.1:11434/api/tags', 'http://127.0.0.1:5757/ollama/api/tags']);
  });

  it('falls back to the OpenAI-style list at the base', async () => {
    const fetched: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      fetched.push(url);
      return Promise.resolve(
        url.endsWith('/api/tags') ? new Response('', { status: 404 }) : answer({ data: [{ id: 'm1' }] }),
      );
    });
    expect(await listServerModels('http://127.0.0.1:5757/ollama/v1', new AbortController().signal)).toEqual([
      'm1',
    ]);
    expect(fetched).toEqual([
      'http://127.0.0.1:5757/ollama/api/tags',
      'http://127.0.0.1:5757/ollama/v1/models',
    ]);
  });
});
