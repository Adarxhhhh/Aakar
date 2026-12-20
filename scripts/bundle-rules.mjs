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

export function scanText(text) {
  const problems = FORBIDDEN.filter(({ pattern }) => pattern.test(text)).map(({ rule }) => rule);
  for (const [, host] of text.replace(ALLOWED_LINKS, '').matchAll(/https?:\/\/([a-z0-9][a-z0-9.-]*)/gi)) {
    if (!ALLOWED_HOSTS.has(host.toLowerCase())) problems.push(`unexpected host ${host}`);
  }
  return [...new Set(problems)];
}
