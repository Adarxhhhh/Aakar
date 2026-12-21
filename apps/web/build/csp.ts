import { ALLOWED_HOSTS } from '../src/localai/models.ts';

/**
 * Content Security Policy (PROMPT.md section 14.1).
 * `frame-ancestors` works only as an HTTP header, so the <meta> form leaves it out (DECISIONS.md D2).
 */
/**
 * Where the page may connect: itself, this computer, and the hosts a local model is fetched from (section 14.1).
 * The hosts are read from `data/local-models.json`, the one list the network test also holds the app to.
 */
export const connectSources = (): readonly string[] => ["'self'", 'http://127.0.0.1:*', ...ALLOWED_HOSTS];

const directives: readonly (readonly [string, string])[] = [
  ['default-src', "'self'"],
  // WebAssembly is compiled for the meaning judge's runtime (D7); no script may be written as text.
  ['script-src', "'self' 'wasm-unsafe-eval'"],
  ['style-src', "'self'"],
  ['img-src', "'self' data: blob:"],
  ['font-src', "'self'"],
  ['connect-src', connectSources().join(' ')],
  ['worker-src', "'self'"],
  ['manifest-src', "'self'"],
  ['object-src', "'none'"],
  ['base-uri', "'none'"],
  ['form-action', "'none'"],
  ['require-trusted-types-for', "'script'"],
  ['trusted-types', 'aakar-sw aakar-check aakar-meaning aakar-model'],
];

const join = (list: readonly (readonly [string, string])[]) => list.map(([k, v]) => `${k} ${v}`).join('; ');

export const metaCsp = (): string => join(directives);
export const headerCsp = (): string => join([...directives, ['frame-ancestors', "'none'"]]);

/** `_headers` file read by Cloudflare Pages and Netlify. */
export const headersFile = (): string =>
  [
    '/*',
    `  Content-Security-Policy: ${headerCsp()}`,
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: no-referrer',
    '  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()',
    '  Cross-Origin-Opener-Policy: same-origin',
    '',
  ].join('\n');
