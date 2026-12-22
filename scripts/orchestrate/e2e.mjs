// Runs the browser tests on a free port, so that the maintainer's own server on 4173 is never in the way.
// usage: node e2e.mjs --cwd <worktree> [--project chromium] [--no-build] [e2e/some.spec.ts ...]
import fs from 'node:fs';
import path from 'node:path';
import { envFor, freePort, run } from './util.mjs';

const argv = process.argv.slice(2);
let cwd = process.cwd();
let build = true;
let retries = '0';
const extra = [];
const projects = [];
const specs = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--cwd') cwd = path.resolve(argv[++i]);
  else if (argv[i] === '--project') projects.push(argv[++i]);
  else if (argv[i] === '--no-build') build = false;
  else if (argv[i] === '--retries') retries = argv[++i];
  else if (argv[i] === '--workers') extra.push(`--workers=${argv[++i]}`);
  else if (argv[i] === '--last-failed') extra.push('--last-failed');
  else specs.push(argv[i]);
}

const port = await freePort();
const configPath = path.join(cwd, 'playwright.config.ts');
const scratchConfig = path.join(cwd, 'playwright.orch.config.ts');
const scratchDir = path.join(cwd, 'e2e-orch');
const stdio = (line) => process.stdout.write(`${line}\n`);

function patch(text, from, to, what) {
  if (!text.includes(from))
    throw new Error(`playwright.config.ts no longer has ${what}; e2e.mjs needs updating`);
  return text.replaceAll(from, to);
}

function cleanup() {
  fs.rmSync(scratchConfig, { force: true });
  fs.rmSync(scratchDir, { recursive: true, force: true });
}

let code = 1;
try {
  let config = fs.readFileSync(configPath, 'utf8');
  config = patch(config, "'./e2e'", "'./e2e-orch'", 'testDir ./e2e');
  config = patch(config, 'http://127.0.0.1:4173', `http://127.0.0.1:${port}`, 'the 4173 address');
  config = patch(
    config,
    "'pnpm build && pnpm preview'",
    `'node_modules/.bin/vite preview apps/web --host 127.0.0.1 --port ${port} --strictPort --bypass-lock'`,
    'the web server command',
  );
  config = config.replace('process.env.CI ? 15_000 : 5_000', '15_000');
  fs.writeFileSync(scratchConfig, config);

  fs.rmSync(scratchDir, { recursive: true, force: true });
  fs.mkdirSync(scratchDir);
  for (const name of fs.readdirSync(path.join(cwd, 'e2e'))) {
    const from = path.join(cwd, 'e2e', name);
    if (!fs.statSync(from).isFile()) continue;
    fs.writeFileSync(
      path.join(scratchDir, name),
      fs.readFileSync(from, 'utf8').replaceAll('127.0.0.1:4173', `127.0.0.1:${port}`),
    );
  }

  if (build) {
    stdio('building the app');
    const built = await run('pnpm', ['build'], { cwd, onLine: stdio });
    if (built.code !== 0) throw new Error('the build failed');
  }

  stdio(`running the browser tests on port ${port}`);
  const args = ['test', '-c', 'playwright.orch.config.ts'];
  args.push(`--retries=${retries}`);
  args.push(...extra);
  for (const project of projects) args.push(`--project=${project}`);
  for (const spec of specs) args.push(spec.replace(/^e2e\//, 'e2e-orch/'));
  const outcome = await run(path.join(cwd, 'node_modules/.bin/playwright'), args, {
    cwd,
    env: envFor(cwd),
    onLine: stdio,
  });
  code = outcome.code;
} catch (error) {
  stdio(String(error.message ?? error));
} finally {
  cleanup();
}
process.exit(code);
