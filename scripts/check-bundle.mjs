import { readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { fontProblems, initialScripts, LIBRARY_CHUNK, MODEL_CHUNK, scanText } from './bundle-rules.mjs';

const dist = fileURLToPath(new URL('../apps/web/dist/', import.meta.url));
const TEXT = new Set(['.js', '.css', '.html', '.json', '.svg', '.webmanifest', '']);
const JS_BUDGET = 400 * 1024; // section 14.2

const read = (path) => readFileSync(join(dist, path), 'utf8');

let failed = false;
for (const entry of readdirSync(dist, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || !TEXT.has(extname(entry.name))) continue;
  const path = join(entry.parentPath, entry.name);
  const content = readFileSync(path, 'utf8');
  for (const problem of scanText(content, {
    library: LIBRARY_CHUNK.test(path),
    model: MODEL_CHUNK.test(path),
  })) {
    failed = true;
    console.error(`${path}: ${problem}`);
  }
  for (const problem of extname(path) === '.css' ? fontProblems(content) : []) {
    failed = true;
    console.error(`${path}: ${problem}`);
  }
}
const initial = initialScripts(read('index.html'), read);
const javascript = initial.reduce((sum, path) => sum + gzipSync(read(path)).length, 0);
console.log(`Initial JavaScript: ${(javascript / 1024).toFixed(1)} KB gzip (budget 400 KB)`);
if (!javascript) throw new Error('No JavaScript found; was the app built?');
if (failed || javascript > JS_BUDGET) process.exit(1);
console.log('Bundle check passed.');
