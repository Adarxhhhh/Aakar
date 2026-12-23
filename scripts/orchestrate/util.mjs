import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { NODE_BIN } from './config.mjs';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const stamp = () => new Date().toISOString();

export function envFor(cwd, extra = {}) {
  const dirs = [NODE_BIN, path.join(cwd, 'node_modules', '.bin'), process.env.PATH ?? ''];
  return { ...process.env, PATH: dirs.join(path.delimiter), ...extra };
}

/** Run a program to its end and keep its output. Never throws for a failing exit code. */
export function run(cmd, args, { cwd, env, timeoutMs = 0, input, onLine } = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd,
      env: env ?? envFor(cwd ?? process.cwd()),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let timedOut = false;
    const timer = timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          child.kill('SIGTERM');
          setTimeout(() => child.kill('SIGKILL'), 5000).unref();
        }, timeoutMs)
      : null;
    const take = (chunk) => {
      const text = chunk.toString();
      out += text;
      if (out.length > 4_000_000) out = out.slice(-2_000_000);
      if (onLine) for (const line of text.split('\n')) if (line) onLine(line);
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    child.on('error', (error) => {
      if (timer) clearTimeout(timer);
      resolve({ code: 127, out: `${out}\n${error.message}`, timedOut });
    });
    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      resolve({ code: code ?? 1, out, timedOut });
    });
    if (input !== undefined) child.stdin.end(input);
    else child.stdin.end();
  });
}

export const git = (cwd, ...args) => run('git', args, { cwd });

export async function gitOut(cwd, ...args) {
  const { code, out } = await git(cwd, ...args);
  if (code !== 0) throw new Error(`git ${args.join(' ')} failed: ${out.trim()}`);
  return out.trim();
}

export const tail = (text, lines = 40) => text.trimEnd().split('\n').slice(-lines).join('\n');

export function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

export function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`);
  fs.renameSync(temp, file);
}

export const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

export const clip = (text, n) => (text.length > n ? `${text.slice(0, n - 1)}…` : text);

export function notify(title, message) {
  if (process.platform !== 'darwin') return;
  const quote = (s) => s.replaceAll(/[\\"]/g, String.raw`\$&`);
  spawn(
    '/usr/bin/osascript',
    ['-e', `display notification "${quote(message)}" with title "${quote(title)}"`],
    {
      stdio: 'ignore',
    },
  ).on('error', () => {});
}
