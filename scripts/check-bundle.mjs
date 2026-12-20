import { readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { scanText } from './bundle-rules.mjs';

const dist = fileURLToPath(new URL('../apps/web/dist/', import.meta.url));
const TEXT = new Set(['.js', '.css', '.html', '.json', '.svg', '.webmanifest', '']);
const JS_BUDGET = 400 * 1024; // section 14.2

let failed = false;
let javascript = 0;
for (const entry of readdirSync(dist, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || !TEXT.has(extname(entry.name))) continue;
  const path = join(entry.parentPath, entry.name);
  const content = readFileSync(path, 'utf8');
  if (entry.name.endsWith('.js') && entry.name !== 'sw.js') javascript += gzipSync(content).length;
  for (const problem of scanText(content)) {
    failed = true;
    console.error(`${path}: ${problem}`);
  }
}
console.log(`JavaScript size: ${(javascript / 1024).toFixed(1)} KB gzip (budget 400 KB)`);
if (!javascript) throw new Error('No JavaScript found; was the app built?');
if (failed || javascript > JS_BUDGET) process.exit(1);
console.log('Bundle check passed.');
