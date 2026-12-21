/**
 * The meaning judge's model and runtime (PROMPT.md section 10.6): fetched once, checked against the name, size
 * and SHA-256 kept in `model.json`, and kept out of git. The app loads them from its own address, and the
 * service worker keeps them for offline use. A file that is there but wrong is replaced, never trusted.
 */
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
export const manifest = JSON.parse(readFileSync(join(root, 'scripts/model.json'), 'utf8'));
export const PUBLIC = join(root, 'apps/web/public');
export const MODEL_DIR = join(PUBLIC, 'models', manifest.repo);
export const RUNTIME_DIR = join(PUBLIC, 'ort');

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** Whether a file is there, the right size, and has the right contents. */
function intact(path, { size, sha256: wanted }) {
  if (!existsSync(path) || statSync(path).size !== size) return false;
  return sha256(readFileSync(path)) === wanted;
}

async function download(url, to, file) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length !== file.size || sha256(bytes) !== file.sha256) {
    throw new Error(
      `${file.path} from ${manifest.repo} is not the file that was pinned (size or SHA-256 differs).`,
    );
  }
  mkdirSync(dirname(to), { recursive: true });
  // Written whole or not at all.
  const part = `${to}.part`;
  writeFileSync(part, bytes);
  renameSync(part, to);
}

/**
 * The model's files, fetched if they are not already there and right.
 * @param {(line: string) => void} [log]
 */
export async function ensureModel(log = () => {}) {
  for (const file of manifest.files) {
    const to = join(MODEL_DIR, file.path);
    if (intact(to, file)) continue;
    log(`Fetching ${manifest.repo}/${file.path} (${(file.size / 1e6).toFixed(1)} MB)`);
    rmSync(to, { force: true });
    await download(
      `https://huggingface.co/${manifest.repo}/resolve/${manifest.revision}/${file.path}`,
      to,
      file,
    );
  }
}

/** Where the runtime's files are in node_modules, found from the package that depends on it. */
function runtimeSource() {
  const entry = realpathSync(
    createRequire(join(root, 'apps/web/package.json')).resolve('@huggingface/transformers'),
  );
  for (let dir = dirname(entry); dir !== dirname(dir); dir = dirname(dir)) {
    const found = join(dir, 'node_modules', manifest.runtime.package, 'dist');
    if (existsSync(found)) return found;
  }
  throw new Error(`${manifest.runtime.package} was not found; run pnpm install.`);
}

/** The runtime's files, copied beside the model so that nothing is fetched from anywhere else. */
export function ensureRuntime() {
  const from = runtimeSource();
  const version = JSON.parse(readFileSync(join(from, '..', 'package.json'), 'utf8')).version;
  if (version !== manifest.runtime.version) {
    throw new Error(
      `${manifest.runtime.package} is ${version}, not the ${manifest.runtime.version} that was checked.`,
    );
  }
  for (const file of manifest.runtime.files) {
    const to = join(RUNTIME_DIR, file.path);
    if (intact(to, file)) continue;
    if (!intact(join(from, file.path), file))
      throw new Error(`${file.path} in ${manifest.runtime.package} is not the file that was checked.`);
    mkdirSync(RUNTIME_DIR, { recursive: true });
    copyFileSync(join(from, file.path), to);
  }
}
