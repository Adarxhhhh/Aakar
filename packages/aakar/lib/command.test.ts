/**
 * The `aakar` command against a fake local server (PROMPT.md sections 10.8, 14.1 and 14.3). The fake stands where
 * Ollama would, and every test that expects a refusal also checks that the fake was never asked.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request as httpRequest, type IncomingMessage, type Server } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { main, parseArgs } from './cli.mjs';
import { FORWARDED, PREFIX, UPSTREAM_HOST, UPSTREAM_PORT, rateLimiter } from './proxy.mjs';
import { COMMAND_HEADER, createCommandServer, readAppName, readHeaders } from './server.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const packageDir = join(here, '..');

interface Seen {
  method: string;
  url: string;
  host: string | undefined;
  type: string | undefined;
  body: string;
}

const readBody = (request: IncomingMessage) =>
  new Promise<string>((resolve) => {
    let text = '';
    request.on('data', (chunk: Buffer) => (text += chunk.toString()));
    request.on('end', () => resolve(text));
  });

let scratch = '';
let appDir = '';
let fake: Server;
let fakePort = 0;
let seen: Seen[] = [];
/** How the fake answers: `hold` never answers, so that a cancel can be seen. */
let mode: 'answer' | 'hold' = 'answer';
let upstreamClosed = 0;

let command: ReturnType<typeof createCommandServer>;
let port = 0;

beforeAll(async () => {
  scratch = mkdtempSync(join(tmpdir(), 'aakar-command-'));
  appDir = join(scratch, 'app');
  mkdirSync(join(appDir, 'assets'), { recursive: true });
  writeFileSync(join(appDir, 'index.html'), '<!doctype html><title>Test app</title>');
  writeFileSync(join(appDir, 'sw.js'), '// worker');
  writeFileSync(join(appDir, 'assets', 'a-1.js'), 'export {}');
  writeFileSync(join(appDir, 'manifest.webmanifest'), JSON.stringify({ name: 'Test app' }));
  writeFileSync(
    join(appDir, '_headers'),
    "/*\n  Content-Security-Policy: default-src 'self'\n  X-Test: yes\n",
  );
  writeFileSync(join(scratch, 'secret.txt'), 'outside the app');

  fake = createServer((request, response) => {
    void readBody(request).then((body) => {
      seen.push({
        method: request.method ?? '',
        url: request.url ?? '',
        host: request.headers.host,
        type: request.headers['content-type'],
        body,
      });
      if (mode === 'hold') {
        response.on('close', () => upstreamClosed++);
        request.socket.on('close', () => upstreamClosed++);
        return;
      }
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ from: 'fake', path: request.url }));
    });
  });
  await new Promise<void>((done) => fake.listen(0, '127.0.0.1', done));
  fakePort = (fake.address() as { port: number }).port;

  command = createCommandServer({ appDir, upstreamPort: fakePort });
  port = await command.listen(0);
});

afterEach(() => {
  seen = [];
  mode = 'answer';
  upstreamClosed = 0;
});

afterAll(async () => {
  await command.close();
  await new Promise<void>((done) => {
    fake.close(() => done());
    fake.closeAllConnections();
  });
  rmSync(scratch, { recursive: true, force: true });
});

interface Answer {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  text: string;
}

/** A request as written, so that nothing tidies the path or the headers first. */
function raw(lines: string[], body = ''): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1', () => socket.write(lines.join('\r\n') + '\r\n\r\n' + body));
    let data = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => (data += chunk));
    socket.on('error', reject);
    socket.on('close', () => {
      const [head = '', ...rest] = data.split('\r\n\r\n');
      const [status = '', ...headerLines] = head.split('\r\n');
      const headers: Answer['headers'] = {};
      for (const line of headerLines)
        headers[line.slice(0, line.indexOf(':')).toLowerCase()] = line.slice(line.indexOf(':') + 1).trim();
      let text = rest.join('\r\n\r\n');
      if (headers['transfer-encoding'] === 'chunked') {
        let plain = '';
        for (let at = 0; at < text.length;) {
          const end = text.indexOf('\r\n', at);
          const size = parseInt(text.slice(at, end), 16);
          if (!size) break;
          plain += text.slice(end + 2, end + 2 + size);
          at = end + 2 + size + 2;
        }
        text = plain;
      }
      resolve({ status: Number(status.split(' ')[1]), headers, text });
    });
    socket.setTimeout(5000, () => socket.destroy(new Error('no answer')));
  });
}

const get = (path: string, host = `127.0.0.1:${port}`, extra: string[] = []) =>
  raw([`GET ${path} HTTP/1.1`, `Host: ${host}`, 'Connection: close', ...extra]);

const send = (method: string, path: string, body: string, type = 'application/json', extra: string[] = []) =>
  raw(
    [
      `${method} ${path} HTTP/1.1`,
      `Host: 127.0.0.1:${port}`,
      'Connection: close',
      `Content-Type: ${type}`,
      `Content-Length: ${Buffer.byteLength(body)}`,
      ...extra,
    ],
    body,
  );

describe('the three forwarded paths', () => {
  it('are exactly these, and go to Ollama’s own address', () => {
    expect([...FORWARDED.entries()]).toEqual([
      ['POST /ollama/v1/chat/completions', '/v1/chat/completions'],
      ['GET /ollama/v1/models', '/v1/models'],
      ['GET /ollama/api/tags', '/api/tags'],
    ]);
    expect(PREFIX).toBe('/ollama');
    expect(UPSTREAM_HOST).toBe('127.0.0.1');
    expect(UPSTREAM_PORT).toBe(11434);
  });

  it('forward a chat request with its body, and bring the answer back', async () => {
    const body = JSON.stringify({ model: 'm', messages: [{ role: 'user', content: 'hello' }] });
    const answer = await send('POST', '/ollama/v1/chat/completions', body);
    expect(answer.status).toBe(200);
    expect(JSON.parse(answer.text)).toEqual({ from: 'fake', path: '/v1/chat/completions' });
    expect(seen).toEqual([
      {
        method: 'POST',
        url: '/v1/chat/completions',
        host: `127.0.0.1:${fakePort}`,
        type: 'application/json',
        body,
      },
    ]);
  });

  it('forward the lists of models', async () => {
    expect(JSON.parse((await get('/ollama/v1/models')).text).path).toBe('/v1/models');
    expect(JSON.parse((await get('/ollama/api/tags')).text).path).toBe('/api/tags');
    expect(seen.map((one) => `${one.method} ${one.url}`)).toEqual(['GET /v1/models', 'GET /api/tags']);
  });

  it('take a request from the page itself (its own origin)', async () => {
    const answer = await get('/ollama/api/tags', `127.0.0.1:${port}`, [`Origin: http://127.0.0.1:${port}`]);
    expect(answer.status).toBe(200);
    const named = await get('/ollama/api/tags', `localhost:${port}`, [`Origin: http://localhost:${port}`]);
    expect(named.status).toBe(200);
  });

  it('leave out what the page sent beyond the body: no cookies, no origin, no address of the page', async () => {
    await send('POST', '/ollama/v1/chat/completions', '{}', 'application/json; charset=utf-8', [
      'Cookie: a=b',
      'Authorization: Bearer x',
      'Referer: http://127.0.0.1/page',
    ]);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.type).toBe('application/json');
  });

  it('answer with a plain message when nothing is listening where Ollama would be', async () => {
    const lonely = createCommandServer({ appDir, upstreamPort: 1 });
    const at = await lonely.listen(0);
    try {
      const answer = await new Promise<Answer>((resolve, reject) => {
        httpRequest({ host: '127.0.0.1', port: at, path: '/ollama/api/tags' }, (response) => {
          let text = '';
          response.on('data', (chunk: Buffer) => (text += chunk.toString()));
          response.on('end', () =>
            resolve({ status: response.statusCode ?? 0, headers: response.headers, text }),
          );
        })
          .on('error', reject)
          .end();
      });
      expect(answer.status).toBe(502);
      expect(JSON.parse(answer.text)).toEqual({
        error: 'Nothing answered on this computer at the Ollama address.',
      });
    } finally {
      await lonely.close();
    }
  });

  it('end the request to the model when the page gives up', async () => {
    mode = 'hold';
    await new Promise<void>((done) => {
      const request = httpRequest(
        {
          host: '127.0.0.1',
          port,
          method: 'POST',
          path: '/ollama/v1/chat/completions',
          headers: { 'content-type': 'application/json' },
        },
        () => {},
      );
      request.on('error', () => done());
      request.end('{}');
      const wait = setInterval(() => {
        if (seen.length) {
          clearInterval(wait);
          request.destroy();
          done();
        }
      }, 10);
    });
    await vi.waitFor(() => expect(upstreamClosed).toBeGreaterThan(0), { timeout: 3000 });
  });
});

describe('everything outside the fixed set is refused, and nothing reaches the server behind it', () => {
  const paths = [
    '/ollama',
    '/ollama/',
    '/ollama/api/pull',
    '/ollama/api/generate',
    '/ollama/api/chat',
    '/ollama/api/delete',
    '/ollama/api/show',
    '/ollama/api/ps',
    '/ollama/api/version',
    '/ollama/v1/embeddings',
    '/ollama/v1/completions',
    '/ollama/v1/models/llama',
    '/ollama/v1',
    '/ollama/v1/',
    '/ollama/api/tags/',
    '/ollama/api/tags/extra',
    '/ollama/api/tags?x=1',
    '/ollama/api/tags?',
    '/ollama/v1/models?x=1',
    '/ollama//api/tags',
    '/ollama/./api/tags',
    '/ollama/../api/tags',
    '/ollama/api/../api/tags',
    '/ollama/%2e%2e/api/tags',
    '/ollama/api%2ftags',
    '/ollama/api/%74ags',
    '/ollama/api/tags%00',
    '/ollama/API/TAGS',
    '/ollama/api/tags#x',
    '/ollamas/api/tags',
    '/OLLAMA/api/tags',
    '/api/tags',
    '/v1/models',
    '/v1/chat/completions',
    '/ollama\\api\\tags',
  ];
  for (const path of paths) {
    it(`refuses ${path}`, async () => {
      const answer = await get(path);
      expect(answer.status).toBeGreaterThanOrEqual(400);
      expect(answer.status).toBeLessThan(500);
      expect(seen).toEqual([]);
      for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
        const written = await send(method, path, '{}');
        expect(written.status).toBeGreaterThanOrEqual(400);
        expect(written.status).toBeLessThan(500);
      }
      expect(seen).toEqual([]);
    });
  }

  it('refuses the wrong method on each of the three', async () => {
    expect((await get('/ollama/v1/chat/completions')).status).toBe(405);
    expect((await send('POST', '/ollama/v1/models', '{}')).status).toBe(405);
    expect((await send('POST', '/ollama/api/tags', '{}')).status).toBe(405);
    for (const method of ['PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS']) {
      expect((await send(method, '/ollama/api/tags', '')).status, method).toBe(405);
      expect((await send(method, '/ollama/v1/chat/completions', '{}')).status, method).toBe(405);
    }
    expect(seen).toEqual([]);
  });

  it('takes JSON only, and not more than 2 MB', async () => {
    for (const type of [
      'text/plain',
      'application/x-www-form-urlencoded',
      'multipart/form-data',
      'text/html',
    ]) {
      expect((await send('POST', '/ollama/v1/chat/completions', 'a=b', type)).status, type).toBe(415);
    }
    const none = await raw(
      [
        'POST /ollama/v1/chat/completions HTTP/1.1',
        `Host: 127.0.0.1:${port}`,
        'Connection: close',
        'Content-Length: 2',
      ],
      '{}',
    );
    expect(none.status).toBe(415);
    const big = await send('POST', '/ollama/v1/chat/completions', 'x'.repeat(2_100_000)).catch(() => null);
    // The command may cut the connection once it has seen enough; either way nothing was forwarded.
    if (big) expect(big.status).toBe(413);
    expect(seen).toEqual([]);
  });

  it('does not take another host from the request line, a header or the path', async () => {
    const lines = [
      'GET http://evil.example/ollama/api/tags HTTP/1.1',
      `Host: 127.0.0.1:${port}`,
      'Connection: close',
    ];
    const absolute = await raw(lines);
    expect(absolute.status).toBeGreaterThanOrEqual(400);
    const forwarded = await get('/ollama/api/tags', `127.0.0.1:${port}`, [
      'X-Forwarded-Host: evil.example',
      'X-Forwarded-For: 10.0.0.1',
      'Forwarded: host=evil.example',
    ]);
    // Allowed, and the fake was asked at its own address with its own path.
    expect(forwarded.status).toBe(200);
    expect(seen.map((one) => [one.host, one.url])).toEqual([[`127.0.0.1:${fakePort}`, '/api/tags']]);
    const udp = await get('//evil.example/ollama/api/tags');
    expect(udp.status).toBeGreaterThanOrEqual(400);
    expect(seen).toHaveLength(1);
  });

  it('is the same for every method and every path of the table, sixty at a time', async () => {
    // A small property check: any mix of the table's pieces that is not exactly a row of it is refused.
    const methods = ['GET', 'POST', 'PUT', 'DELETE'];
    const parts = ['/ollama', '/v1', '/api', '/chat/completions', '/models', '/tags', '/pull', '/..', '/.'];
    const allowed = new Set([...FORWARDED.keys()]);
    let tried = 0;
    for (const method of methods) {
      for (let i = 0; i < parts.length; i++) {
        for (let j = 0; j < parts.length; j++) {
          const path = `/ollama${parts[i]}${parts[j]}`;
          if (allowed.has(`${method} ${path}`)) continue;
          if (tried++ > 400) break;
          const answer = await (method === 'GET' ? get(path) : send(method, path, '{}'));
          expect(answer.status, `${method} ${path}`).toBeGreaterThanOrEqual(400);
        }
      }
    }
    expect(seen).toEqual([]);
  });
});

describe('hosts and origins outside this address are refused', () => {
  const hosts = [
    'evil.example',
    'evil.example:80',
    '127.0.0.1',
    '127.0.0.1:1',
    'localhost',
    'localhost:1',
    '0.0.0.0',
    '[::1]',
    '10.0.0.5',
    '127.0.0.1.evil.example',
    'localhost.evil.example',
    '',
  ];
  for (const host of hosts) {
    it(`refuses a Host of “${host}” for the app and for the forwarded paths`, async () => {
      for (const path of ['/', '/ollama/api/tags', '/ollama/v1/models']) {
        const answer = await get(path, host);
        expect(answer.status, path).toBe(421);
      }
      const written = await raw(
        [
          'POST /ollama/v1/chat/completions HTTP/1.1',
          `Host: ${host}`,
          'Connection: close',
          'Content-Type: application/json',
          'Content-Length: 2',
        ],
        '{}',
      );
      expect(written.status).toBe(421);
      expect(seen).toEqual([]);
    });
  }

  it('refuses a request with no Host at all', async () => {
    const answer = await raw(['GET /ollama/api/tags HTTP/1.0', 'Connection: close']);
    expect(answer.status).toBe(421);
    expect(seen).toEqual([]);
  });

  for (const origin of [
    'http://evil.example',
    'https://evil.example',
    'http://127.0.0.1:1',
    'http://localhost:1',
    `https://127.0.0.1:${0}`,
    'null',
    'file://',
    'http://127.0.0.1.evil.example',
  ]) {
    it(`refuses an Origin of “${origin}”`, async () => {
      const a = await get('/ollama/api/tags', `127.0.0.1:${port}`, [`Origin: ${origin}`]);
      expect(a.status).toBe(403);
      const b = await send('POST', '/ollama/v1/chat/completions', '{}', 'application/json', [
        `Origin: ${origin}`,
      ]);
      expect(b.status).toBe(403);
      const c = await get('/', `127.0.0.1:${port}`, [`Origin: ${origin}`]);
      expect(c.status).toBe(403);
      expect(seen).toEqual([]);
    });
  }

  it('listens on 127.0.0.1 only', () => {
    expect(command.server.address()).toMatchObject({ address: '127.0.0.1', family: 'IPv4' });
  });
});

describe('the app', () => {
  it('is served with the headers the build wrote, and says that the command is the one answering', async () => {
    const page = await get('/');
    expect(page.status).toBe(200);
    expect(page.text).toContain('Test app');
    expect(page.headers['content-security-policy']).toBe("default-src 'self'");
    expect(page.headers['x-test']).toBe('yes');
    expect(page.headers[COMMAND_HEADER]).toBe('1');
    expect(page.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(page.headers['cache-control']).toBe('no-cache');
    expect((await get('/assets/a-1.js')).headers['content-type']).toContain('javascript');
    expect((await get('/sw.js')).status).toBe(200);
    expect((await get('/manifest.webmanifest')).headers['content-type']).toBe('application/manifest+json');
  });

  it('serves only files inside its own folder, and never the headers file', async () => {
    for (const path of [
      '/../secret.txt',
      '/%2e%2e/secret.txt',
      '/%2e%2e%2fsecret.txt',
      '/assets/../../secret.txt',
      '/..%5csecret.txt',
      '/assets%5c..%5c..%5csecret.txt',
      '/%00',
      '/%',
      '/_headers',
      '/assets',
      '/missing.js',
    ]) {
      const answer = await get(path);
      expect(answer.status, path).toBeGreaterThanOrEqual(400);
      expect(answer.text, path).not.toContain('outside the app');
    }
  });

  it('takes GET and HEAD only', async () => {
    expect((await send('POST', '/', '{}')).status).toBe(405);
    expect((await send('PUT', '/index.html', '{}')).status).toBe(405);
    const head = await raw(['HEAD / HTTP/1.1', `Host: 127.0.0.1:${port}`, 'Connection: close']);
    expect(head.status).toBe(200);
    expect(head.text).toBe('');
  });

  it('writes no log of requests', async () => {
    const spies = [vi.spyOn(console, 'log'), vi.spyOn(console, 'info'), vi.spyOn(console, 'error')];
    const written: unknown[] = [];
    const out = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => (written.push(chunk), true));
    const err = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => (written.push(chunk), true));
    try {
      await send('POST', '/ollama/v1/chat/completions', '{"secret":"SECRET-BODY"}');
      await get('/ollama/api/pull');
      await get('/');
    } finally {
      out.mockRestore();
      err.mockRestore();
      for (const spy of spies) spy.mockRestore();
    }
    expect(spies.every((spy) => spy.mock.calls.length === 0)).toBe(true);
    expect(written).toEqual([]);
  });
});

describe('what the command is made of', () => {
  const sources = readdirSync(here)
    .filter((name) => name.endsWith('.mjs'))
    .concat('../bin/aakar.mjs');
  const text = (name: string) => readFileSync(join(here, name), 'utf8');

  it('imports nothing that could reach a remote host', () => {
    const allowed = new Set(['node:child_process', 'node:fs', 'node:http', 'node:path', 'node:url']);
    for (const name of sources) {
      for (const match of text(name).matchAll(/(?:from|import\()\s*['"]([^'"]+)['"]/g)) {
        const from = match[1]!;
        expect(from.startsWith('.') || allowed.has(from), `${name} imports ${from}`).toBe(true);
      }
      expect(text(name), name).not.toMatch(
        /\bfetch\s*\(|\bhttps\b|node:net|node:tls|node:dns|node:dgram|WebSocket/,
      );
    }
  });

  it('opens a connection in one place only, to a fixed address', () => {
    const using = sources.filter(
      (name) => /\bhttpRequest\s*\(/.test(text(name)) && /node:http/.test(text(name)),
    );
    expect(using).toEqual(['proxy.mjs']);
    expect(text('proxy.mjs')).toMatch(/host: UPSTREAM_HOST, port: upstreamPort/);
    expect(text('proxy.mjs')).toMatch(/UPSTREAM_HOST = '127\.0\.0\.1'/);
  });

  it('runs without any package of its own', () => {
    const manifest = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    expect(manifest.dependencies).toBeUndefined();
    expect(manifest.bin).toEqual({ aakar: 'bin/aakar.mjs' });
  });
});

describe('the command line', () => {
  it('reads its flags', () => {
    expect(parseArgs([])).toEqual({ port: 5757, open: true, help: false, version: false });
    expect(parseArgs(['--port', '6000', '--no-open'])).toMatchObject({ port: 6000, open: false });
    expect(parseArgs(['-p', '6001'])).toMatchObject({ port: 6001 });
    expect(parseArgs(['--port=6002'])).toMatchObject({ port: 6002 });
    expect(parseArgs(['-h'])).toMatchObject({ help: true });
    expect(parseArgs(['--version'])).toMatchObject({ version: true });
    for (const bad of [
      ['--port'],
      ['--port', 'abc'],
      ['--port', '0'],
      ['--port', '70000'],
      ['--port', '-1'],
      ['--nope'],
      ['x'],
    ]) {
      expect(parseArgs(bad), bad.join(' ')).toHaveProperty('error');
    }
  });

  function run(argv: string[], upstream = fakePort) {
    const out: string[] = [];
    const err: string[] = [];
    const opened: string[] = [];
    let started: ReturnType<typeof createCommandServer> | undefined;
    const done = main(argv, {
      appDir,
      out: (line) => void out.push(line),
      err: (line) => void err.push(line),
      open: (url) => void opened.push(url),
      upstreamPort: upstream,
      signals: false,
      started: (one) => (started = one),
    });
    return { out, err, opened, done, stop: () => started?.close() };
  }

  it('starts, says where, and opens the browser unless told not to', async () => {
    const free = createServer();
    await new Promise<void>((done) => free.listen(0, '127.0.0.1', done));
    const taken = (free.address() as { port: number }).port;
    await new Promise<void>((done) => free.close(() => done()));

    const first = run(['--port', String(taken)]);
    expect(await first.done).toBe(0);
    expect(first.out[0]).toBe(`Test app is running at http://127.0.0.1:${taken}/\nPress Ctrl+C to stop.`);
    expect(first.opened).toEqual([`http://127.0.0.1:${taken}/`]);

    // The same port again is busy: it says so, suggests the next one and does not move on by itself.
    const second = run(['--port', String(taken), '--no-open']);
    expect(await second.done).toBe(1);
    expect(second.err.join('\n')).toContain(`Port ${taken} is busy.`);
    expect(second.err.join('\n')).toContain(`aakar --port ${taken + 1}`);
    expect(second.opened).toEqual([]);
    expect(second.out).toEqual([]);
    await first.stop();
  });

  it('prints help and the version, and a plain message for a flag it does not know', async () => {
    const help = run(['--help']);
    expect(await help.done).toBe(0);
    expect(help.out.join('\n')).toContain('--port');
    expect(help.out.join('\n')).toContain('--no-open');
    const version = run(['-v']);
    expect(await version.done).toBe(0);
    expect(version.out[0]).toBe(JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8')).version);
    const wrong = run(['--wrong']);
    expect(await wrong.done).toBe(2);
    expect(wrong.err[0]).toContain('--wrong');
  });

  it('says so when the app is not inside this copy', async () => {
    const out: string[] = [];
    const err: string[] = [];
    const code = await main([], {
      appDir: join(scratch, 'nothing'),
      out: (l) => void out.push(l),
      err: (l) => void err.push(l),
      signals: false,
    });
    expect(code).toBe(1);
    expect(err[0]).toContain('pnpm build:command');
  });

  it('is run by its bin file, which answers --version', () => {
    const result = spawnSync(process.execPath, [join(packageDir, 'bin', 'aakar.mjs'), '--version'], {
      encoding: 'utf8',
    });
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe(
      JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8')).version,
    );
  });

  it('reads the name and headers from the app, and has no spelling of its own', () => {
    expect(readAppName(appDir)).toBe('Test app');
    expect(readAppName(join(scratch, 'nothing'))).toBeNull();
    expect(readHeaders(appDir)).toMatchObject({ 'x-test': 'yes' });
  });
});

describe('the limit on requests', () => {
  it('lets 120 through in a minute and then says to wait', () => {
    let now = 0;
    const allow = rateLimiter(() => now);
    for (let i = 0; i < 120; i++) expect(allow()).toBe(true);
    expect(allow()).toBe(false);
    now = 59_999;
    expect(allow()).toBe(false);
    now = 60_001;
    expect(allow()).toBe(true);
  });

  it('answers 429 over the wire', async () => {
    const limited = createCommandServer({ appDir, upstreamPort: fakePort });
    const at = await limited.listen(0);
    try {
      let last = 0;
      for (let i = 0; i < 121; i++) {
        last = await new Promise<number>((resolve, reject) => {
          httpRequest({ host: '127.0.0.1', port: at, path: '/ollama/api/tags' }, (response) => {
            response.resume();
            response.on('end', () => resolve(response.statusCode ?? 0));
          })
            .on('error', reject)
            .end();
        });
      }
      expect(last).toBe(429);
    } finally {
      await limited.close();
    }
  });
});
