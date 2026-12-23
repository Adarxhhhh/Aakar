// Packs the `aakar` command as npm would, unpacks it into an empty folder, runs it from there and asks it for the
// page and for a path it must refuse. This is as much of `npx @adarxhhhh/aakar` as can be tried without publishing anything.
// Run `pnpm build && pnpm build:command` first.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const packageDir = fileURLToPath(new URL('../packages/aakar/', import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), 'aakar-pack-'));

// The programs are named by where they are, not looked up on the search path: npm sits beside this Node, and tar is
// the system's own.
const nodeDir = dirname(process.execPath);
const npmCli = [
  join(nodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  join(nodeDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
].find((file) => existsSync(file));
const tar =
  process.platform === 'win32'
    ? join(process.env.SystemRoot ?? String.raw`C:\Windows`, 'System32', 'tar.exe')
    : '/usr/bin/tar';

const fail = (text) => {
  console.error(`check:command: ${text}`);
  process.exitCode = 1;
};

const freePort = () =>
  new Promise((resolve) => {
    const probe = createServer();
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

let child;
try {
  if (!npmCli) throw new Error(`npm was not found beside ${process.execPath}`);
  const packed = spawnSync(
    process.execPath,
    [npmCli, 'pack', '--json', '--ignore-scripts', '--pack-destination', scratch],
    { cwd: packageDir, encoding: 'utf8' },
  );
  if (packed.status !== 0) throw new Error(`npm pack failed:\n${packed.stderr}`);
  const [info] = JSON.parse(packed.stdout);
  const names = info.files.map((file) => file.path);
  for (const must of [
    'package.json',
    'README.md',
    'LICENSE',
    'bin/aakar.mjs',
    'lib/cli.mjs',
    'lib/server.mjs',
    'lib/proxy.mjs',
    'app/index.html',
    'app/sw.js',
    'app/_headers',
    'app/manifest.webmanifest',
  ]) {
    if (!names.includes(must)) throw new Error(`the package has no ${must}`);
  }
  const stray = names.filter((name) => /\.test\.|\.map$|node_modules/.test(name));
  if (stray.length) throw new Error(`the package holds files it should not: ${stray.slice(0, 5).join(', ')}`);
  console.log(
    `packed ${names.length} files, ${(info.size / 1e6).toFixed(1)} MB, ${(info.unpackedSize / 1e6).toFixed(1)} MB unpacked`,
  );

  const into = join(scratch, 'unpacked');
  mkdirSync(into);
  const untar = spawnSync(tar, ['-xzf', join(scratch, info.filename), '-C', into], { encoding: 'utf8' });
  if (untar.status !== 0) throw new Error(`could not unpack: ${untar.stderr}`);

  const port = await freePort();
  // From another folder, with no network and no install: what `npx @adarxhhhh/aakar` does once it has the package.
  child = spawn(
    process.execPath,
    [join(into, 'package', 'bin', 'aakar.mjs'), '--no-open', '--port', String(port)],
    {
      cwd: scratch,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let said = '';
  child.stdout.on('data', (chunk) => (said += chunk));
  child.stderr.on('data', (chunk) => (said += chunk));
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100 && !said.includes('is running at'); i++)
    await new Promise((r) => setTimeout(r, 100));
  if (!said.includes(`is running at ${base}/`)) throw new Error(`it did not start:\n${said}`);

  const page = await fetch(`${base}/`);
  const html = await page.text();
  if (page.status !== 200 || !html.includes('<title>')) throw new Error('it did not serve the app');
  if (!page.headers.get('content-security-policy')) throw new Error('the page came without its policy');
  const refused = await fetch(`${base}/ollama/api/pull`);
  if (refused.status < 400) throw new Error('it did not refuse a path outside the three');
  const tags = await fetch(`${base}/ollama/api/tags`);
  if (tags.headers.get('x-aakar-command') !== '1')
    throw new Error('the forwarded path is not answered by the command');
  console.log(
    `ran from the unpacked package at ${base}: app served, /ollama/api/pull refused, /ollama/api/tags answered`,
  );
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
} finally {
  // Only the process started above. Where it runs from the scratch folder, Windows will not remove the folder until
  // the process has gone, and `kill` does not wait for that.
  if (child?.exitCode === null && child.signalCode === null) {
    const gone = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await gone;
  }
  rmSync(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
