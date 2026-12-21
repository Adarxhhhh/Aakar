/**
 * The server of the `aakar` command: the built app, read from inside the package, and the three forwarded paths.
 * It listens on 127.0.0.1 only, answers only a Host and an Origin that are its own (this defends against DNS
 * rebinding), and writes no log of requests.
 */
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { PREFIX, createProxy } from './proxy.mjs';

export const DEFAULT_PORT = 5757;
export const COMMAND_HEADER = 'x-aakar-command';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.onnx': 'application/octet-stream',
};

/** The headers the build wrote for every path (`_headers`), so the page runs under the same policy as anywhere. */
export function readHeaders(appDir) {
  let text;
  try {
    text = readFileSync(join(appDir, '_headers'), 'utf8');
  } catch {
    return {};
  }
  const headers = {};
  let all = false;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (!/^\s/.test(line)) all = line.trim() === '/*';
    else if (all) {
      const at = line.indexOf(':');
      if (at > 0) headers[line.slice(0, at).trim().toLowerCase()] = line.slice(at + 1).trim();
    }
  }
  return headers;
}

/** The name the app gives itself, read from its manifest, so that this package holds no second spelling of it. */
export function readAppName(appDir) {
  try {
    const { name } = JSON.parse(readFileSync(join(appDir, 'manifest.webmanifest'), 'utf8'));
    return typeof name === 'string' && name.length < 60 ? name : null;
  } catch {
    return null;
  }
}

/** The file for a path, or `null` when it is not a file inside the folder. */
export function fileFor(appDir, pathname) {
  let path;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (path.includes('\0') || path.includes('\\')) return null;
  const root = resolve(appDir);
  const full = resolve(root, '.' + (path.endsWith('/') ? `${path}index.html` : path));
  if (full !== root && !full.startsWith(root + sep)) return null;
  // The headers file is for the build's hosts, not for the page to read.
  if (full === join(root, '_headers')) return null;
  try {
    return statSync(full).isFile() ? full : null;
  } catch {
    return null;
  }
}

/**
 * @param {{ appDir: string, port?: number, upstreamPort?: number }} options `port` 0 takes a free one.
 * Resolves to the listening server, which has no other address than 127.0.0.1.
 */
export function createCommandServer({ appDir, upstreamPort }) {
  const headers = readHeaders(appDir);
  const proxy = createProxy(upstreamPort === undefined ? {} : { upstreamPort });
  let own = new Set();

  const server = createServer((request, response) => {
    const refuse = (status, text) =>
      response
        .writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
        .end(text);

    // Only this address, by number or by the name of this computer. Any other name for it is a page elsewhere
    // that has been made to point here.
    if (!own.has(String(request.headers.host ?? '').toLowerCase())) return refuse(421, 'Not this address.');
    const origin = request.headers.origin;
    if (
      origin !== undefined &&
      !own.has(
        String(origin)
          .toLowerCase()
          .replace(/^http:\/\//, ''),
      )
    )
      return refuse(403, 'Not from that page.');

    response.setHeader(COMMAND_HEADER, '1');
    // Only a path: an address with a host in it, or two slashes that would read as one, is not a request for this.
    const asked = request.url ?? '';
    if (!asked.startsWith('/') || asked.startsWith('//')) return refuse(400, 'Not a path.');
    const pathname = asked.split(/[?#]/)[0];
    if (pathname === PREFIX || pathname.startsWith(`${PREFIX}/`)) {
      return void proxy(request, response).catch(() => {
        if (!response.headersSent) refuse(500, 'Something went wrong.');
        else response.destroy();
      });
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') return refuse(405, 'Not allowed.');
    const file = fileFor(appDir, pathname);
    if (!file) return refuse(404, 'Not found.');
    const name = file.slice(file.lastIndexOf(sep) + 1);
    response.writeHead(200, {
      ...headers,
      'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'content-length': statSync(file).size,
      // The page and its service worker are fetched again whenever they change; hashed files never change.
      'cache-control': name === 'sw.js' || name === 'index.html' ? 'no-cache' : 'public, max-age=3600',
    });
    if (request.method === 'HEAD') return void response.end();
    const stream = createReadStream(file);
    stream.on('error', () => response.destroy());
    stream.pipe(response);
  });
  server.requestTimeout = 150_000;

  return {
    server,
    /** Listens on 127.0.0.1. Rejects with the error (`EADDRINUSE`, for one) if it cannot. */
    listen(port = DEFAULT_PORT) {
      return new Promise((done, fail) => {
        server.once('error', fail);
        server.listen(port, '127.0.0.1', () => {
          server.off('error', fail);
          const actual = server.address().port;
          own = new Set([`127.0.0.1:${actual}`, `localhost:${actual}`]);
          done(actual);
        });
      });
    },
    close: () =>
      new Promise((done) => {
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
}
