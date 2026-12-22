import models from '../apps/web/src/data/local-models.json' with { type: 'json' };

/** Hosts that may appear as text in the built app. None is contacted; the browser tests prove that. */
const ALLOWED_HOSTS = new Set([
  'react.dev', // React's error message links
  'react.i18next.com', // a documentation link inside a react-i18next warning
  'www.w3.org', // XML namespaces
  'json-schema.org', // identifiers inside zod's JSON Schema converter
  '127.0.0.1',
  'localhost',
]);

/**
 * Whole addresses, not hosts, since a shortener could lead anywhere. These two are help links inside
 * Dexie's error messages (DECISIONS.md D37).
 */
const ALLOWED_LINKS = /https?:\/\/(tinyurl\.com\/y2uuvskb|bit\.ly\/2kdckMn)(?![\w/?#-])/g;

/**
 * Hosts that appear as text inside the sentence-model library, in its documentation links and its defaults
 * (`huggingface.co` for models, `cdn.jsdelivr.net` for the runtime). Allowed in that library's own chunk and
 * nowhere else. None is contacted: remote models are switched off and the runtime is given its own address
 * (`apps/web/src/check/embed.ts`), and the browser tests watch every request.
 */
const LIBRARY_HOSTS = new Set([
  'web.dev',
  'huggingface.co',
  'developer.mozilla.org',
  'cdn.jsdelivr.net',
  'github.com',
  'gist.github.com',
]);

/**
 * The hosts a local model is fetched from (`data/local-models.json`), and the places its licences and set-up notes
 * are linked: the page's policy names them, so they may stand in any file. None is contacted before Download is
 * pressed; the browser tests prove that.
 */
for (const origin of models.allowedHosts) ALLOWED_HOSTS.add(new URL(origin).hostname);
for (const { licence } of models.models) ALLOWED_HOSTS.add(new URL(licence.url).hostname);
ALLOWED_HOSTS.add('docs.ollama.com'); // the link to Ollama's notes on allowed origins

/** Text inside the in-browser model's library, which holds a link for every model it knows. Allowed in its chunks alone. */
const MODEL_LIBRARY_HOSTS = new Set(['webgpureport.org', 'www.apache.org', 'github.com']);

/** The names the build gives the sentence model's worker and the in-browser model's, which hold those libraries. */
export const LIBRARY_CHUNK = /(^|[\\/])meaningWorker-[\w-]+\.js$/;
export const MODEL_CHUNK = /(^|[\\/])(webllm|web-llm|webllmWorker)-[\w-]+\.js$/;

const FORBIDDEN = [
  {
    rule: 'AI vendor host',
    pattern: /api\.anthropic\.com|api\.openai\.com|auth\.openai\.com|generativelanguage\.googleapis\.com/i,
  },
  { rule: 'benchmark hook', pattern: /aakarBench/ },
  { rule: 'API key field', pattern: /x-api-key|x-goog-api-key|apiKey\s*:|api_key/i },
  {
    rule: 'secret',
    pattern: /\bsk-[A-Za-z0-9_-]{20,}|\bAIza[A-Za-z0-9_-]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  },
];

/** `from "./x.js"` and `import "./x.js"`, and not `import("./x.js")`, which is fetched only when called. */
const STATIC_IMPORT = /(?:\bfrom|\bimport)\s*["'](\.{1,2}\/[^"']+\.js)["']/g;
/** The scripts a page names, to run at once or to fetch ahead. */
const PAGE_SCRIPT =
  /<(?:script\b[^>]*?\bsrc|link\b(?=[^>]*\brel="modulepreload")[^>]*?\bhref)="([^"]+\.js)"/g;

/**
 * The JavaScript the first page loads (section 14.2): what `index.html` names, and whatever those import
 * at the top, all the way down. `read` gives a file of the build by its path from the root.
 */
export function initialScripts(html, read) {
  const found = new Set();
  const waiting = [...html.matchAll(PAGE_SCRIPT)].map(([, path]) => new URL(path, 'file:///').pathname);
  for (const path of waiting) {
    if (found.has(path)) continue;
    found.add(path);
    for (const [, next] of read(path.slice(1)).matchAll(STATIC_IMPORT)) {
      waiting.push(new URL(next, `file://${path}`).pathname);
    }
  }
  return [...found].map((path) => path.slice(1));
}

/**
 * Section 14.2, Fonts: every face is shown at once in another while it loads (`font-display: swap`), and is a file of
 * the app's own. The faces are cut into subsets, each fetched only when a page has a letter in it.
 */
export function fontProblems(css) {
  const problems = [];
  for (const [, face] of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const name = /font-family:\s*([^;]+)/.exec(face)?.[1]?.trim() ?? 'a face';
    if (!/font-display:\s*swap/.test(face)) problems.push(`${name}: no font-display: swap`);
    for (const [, address] of face.matchAll(/url\(\s*["']?([^)"']+)/g)) {
      if (/^(?:[a-z]+:)?\/\//i.test(address)) problems.push(`${name}: a font from ${address}`);
    }
  }
  return problems;
}

export function scanText(text, { library = false, model = false } = {}) {
  const problems = FORBIDDEN.filter(({ pattern }) => pattern.test(text)).map(({ rule }) => rule);
  for (const [, host] of text.replace(ALLOWED_LINKS, '').matchAll(/https?:\/\/([a-z0-9][a-z0-9.-]*)/gi)) {
    const name = host.toLowerCase();
    const known =
      ALLOWED_HOSTS.has(name) ||
      (library && LIBRARY_HOSTS.has(name)) ||
      (model && MODEL_LIBRARY_HOSTS.has(name));
    if (!known) problems.push(`unexpected host ${host}`);
  }
  return [...new Set(problems)];
}
