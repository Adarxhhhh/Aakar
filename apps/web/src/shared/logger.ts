/** Safety net from section 10.7: the app holds no secrets, and anything shaped like one is still masked. */
const SECRET_PATTERNS: readonly RegExp[] = [
  /bearer\s+[\w.~+/=-]{8,}/gi,
  /\bsk-[\w-]{8,}/g,
  /\bAIza[\w-]{20,}/g,
  /\bgh[pousr]_\w{20,}/g,
  /\beyJ[\w-]+\.[\w-]+\.[\w-]+/g,
  /((?:api[_-]?key|token|password|secret)["']?\s*[:=]\s*["']?)[^\s"',&}]+/gi,
];

export const mask = (text: string): string =>
  SECRET_PATTERNS.reduce(
    (out, pattern) =>
      out.replace(pattern, (_match, prefix) => `${typeof prefix === 'string' ? prefix : ''}[hidden]`),
    text,
  );

/** Logs a short event and the error's name and message only, never board content or whole objects. */
export function logError(event: string, error: unknown): void {
  const detail = error instanceof Error ? `${error.name}: ${error.message}` : typeof error;
  console.error(mask(`${event} - ${detail}`));
}
