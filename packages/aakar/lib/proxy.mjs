/**
 * The only thing the command forwards (PROMPT.md sections 10.8 and 14.1): three paths, to Ollama on this computer.
 * The upstream address is a constant and the upstream path comes from the table below, never from the request, so
 * there is no way to make this reach another host or another path.
 */
import { request as httpRequest } from 'node:http';

export const PREFIX = '/ollama';
export const UPSTREAM_HOST = '127.0.0.1';
export const UPSTREAM_PORT = 11434;

/** `method path` of the page's request, to the path Ollama is asked for. */
export const FORWARDED = new Map([
  ['POST /ollama/v1/chat/completions', '/v1/chat/completions'],
  ['GET /ollama/v1/models', '/v1/models'],
  ['GET /ollama/api/tags', '/api/tags'],
]);

const BODY_LIMIT = 2_000_000;
const PATIENCE_MS = 130_000;
const WINDOW_MS = 60_000;
const MOST_PER_WINDOW = 120;

const reply = (response, status, text) => {
  const body = JSON.stringify({ error: text });
  response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(body);
};

/** Counts requests in a sliding window. */
export function rateLimiter(now = Date.now, most = MOST_PER_WINDOW, windowMs = WINDOW_MS) {
  const times = [];
  return () => {
    const t = now();
    while (times.length && times[0] <= t - windowMs) times.shift();
    if (times.length >= most) return false;
    times.push(t);
    return true;
  };
}

/** Reads a body up to a limit, or gives `null` when it is longer. Nothing read is ever logged. */
function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > BODY_LIMIT) {
        request.destroy();
        resolve(null);
      } else chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks)));
    request.on('error', reject);
  });
}

/**
 * Answers a request whose path starts with the prefix. `upstreamPort` is for tests that stand in for Ollama; the host
 * cannot be changed.
 */
export function createProxy({ upstreamPort = UPSTREAM_PORT, allow = rateLimiter() } = {}) {
  return async function proxy(request, response) {
    // The request's own text is compared with the table as it is: a query, an escape or a doubled slash makes it
    // another path, and another path is not forwarded.
    const asked = request.url ?? '';
    const target = FORWARDED.get(`${request.method} ${asked}`);
    if (!target) {
      const known = [...FORWARDED.keys()].some((key) => key.endsWith(` ${asked}`));
      return reply(response, known ? 405 : 404, 'Not forwarded.');
    }
    if (!allow()) return reply(response, 429, 'Too many requests. Wait a moment.');

    let body;
    if (request.method === 'POST') {
      const type = String(request.headers['content-type'] ?? '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      if (type !== 'application/json') return reply(response, 415, 'JSON only.');
      body = await readBody(request);
      if (body === null) return reply(response, 413, 'That is too large.');
    }

    const headers = { accept: 'application/json' };
    if (body) {
      headers['content-type'] = 'application/json';
      headers['content-length'] = String(body.length);
    }
    const upstream = httpRequest(
      { host: UPSTREAM_HOST, port: upstreamPort, method: request.method, path: target, headers },
      (answer) => {
        response.writeHead(answer.statusCode ?? 502, {
          'content-type': answer.headers['content-type'] ?? 'application/json',
          'cache-control': 'no-store',
        });
        answer.pipe(response);
        answer.on('error', () => response.destroy());
      },
    );
    upstream.setTimeout(PATIENCE_MS, () => upstream.destroy(new Error('timeout')));
    upstream.on('error', () => {
      if (!response.headersSent)
        reply(response, 502, 'Nothing answered on this computer at the Ollama address.');
      else response.destroy();
    });
    // A page that gives up (Cancel) ends the request to the model too.
    response.on('close', () => {
      if (!response.writableFinished) upstream.destroy();
    });
    upstream.end(body);
  };
}
