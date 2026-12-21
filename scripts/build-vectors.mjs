/**
 * Makes `apps/web/src/data/vectors/<id>.json` for every problem: the meaning judge's numbers for what a problem
 * expects (PROMPT.md section 10.6). Nothing about a problem is embedded when the app runs.
 *
 *   pnpm build:vectors            writes them (needs the model: pnpm fetch:model)
 *   pnpm build:vectors --check    only says which are out of date; needs no model
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { problemChecksSchema } from '../apps/web/src/check/checks.ts';
import { phrasesOf, sourceOf } from '../apps/web/src/check/phrases.ts';
import { manifest } from './model.mjs';

const problems = fileURLToPath(new URL('../apps/web/src/data/problems/', import.meta.url));
const out = fileURLToPath(new URL('../apps/web/src/data/vectors/', import.meta.url));
const checking = process.argv.includes('--check');

const ids = readdirSync(problems)
  .filter((name) => /^[\w-]+\.json$/.test(name))
  .map((name) => name.slice(0, -'.json'.length))
  .sort();

const round4 = (value) => Math.round(value * 10_000) / 10_000;
const read = (path) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return undefined;
  }
};

let embed;
let stale = 0;
for (const id of ids) {
  const { checks } = JSON.parse(readFileSync(`${problems}${id}.json`, 'utf8'));
  const phrases = phrasesOf(problemChecksSchema.parse(checks));
  const source = sourceOf(manifest.revision, phrases);
  if (read(`${out}${id}.json`)?.source === source) continue;
  stale++;
  if (checking) {
    console.error(`${id}: out of date`);
    continue;
  }
  embed ??= (await import('../apps/web/src/check/embed.testing.ts')).nodeEmbedder();
  const keys = Object.keys(phrases);
  const flat = keys.flatMap((key) => phrases[key]);
  const vectors = await (await embed)(flat);
  let at = 0;
  const items = Object.fromEntries(
    keys.map((key) => [key, phrases[key].map(() => Array.from(vectors[at++], round4))]),
  );
  mkdirSync(out, { recursive: true });
  writeFileSync(`${out}${id}.json`, `${JSON.stringify({ model: manifest.revision, source, items })}\n`);
  console.log(`${id}: ${flat.length} phrases`);
}
if (checking && stale) {
  console.error(`${stale} of ${ids.length} vector files are out of date. Run pnpm build:vectors.`);
  process.exit(1);
}
console.log(
  checking ? 'The vectors are up to date.' : `Done: ${stale} written, ${ids.length - stale} already right.`,
);
