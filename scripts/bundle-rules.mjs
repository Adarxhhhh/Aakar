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

export function scanText(text) {
  const problems = FORBIDDEN.filter(({ pattern }) => pattern.test(text)).map(({ rule }) => rule);
  for (const [, host] of text.replace(ALLOWED_LINKS, '').matchAll(/https?:\/\/([a-z0-9][a-z0-9.-]*)/gi)) {
    if (!ALLOWED_HOSTS.has(host.toLowerCase())) problems.push(`unexpected host ${host}`);
  }
  return [...new Set(problems)];
}
