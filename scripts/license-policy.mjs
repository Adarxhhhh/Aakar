/** Licences allowed for anything that ships to users (PROMPT.md section 2). */
export const ALLOWED = new Set([
  'MIT',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'ISC',
  'OFL-1.1',
  'CC0-1.0',
  // No conditions at all, so no more demanding than ISC or CC0: `tslib`, which the in-browser model's runtime uses.
  '0BSD',
]);

/**
 * Build and test tools that never reach users, named one by one (DECISIONS.md D1).
 * A package here still fails if it ever becomes a shipped dependency.
 */
export const DEV_EXCEPTIONS = [
  { name: /^(@axe-core\/playwright|axe-core)$/, license: 'MPL-2.0' },
  { name: /^lightningcss(-[a-z0-9-]+)?$/, license: 'MPL-2.0' },
  { name: /^(@isaacs\/nonrecursive-glob-match|lru-cache|minimatch)$/, license: 'BlueOak-1.0.0' },
  { name: /^caniuse-lite$/, license: 'CC-BY-4.0' },
];

/** A dual licence passes if any "OR" choice is allowed; every "AND" part must be allowed. */
export function isAllowed(expression) {
  const text = expression.replace(/^\((.*)\)$/, '$1');
  if (text.includes(' OR ')) return text.split(' OR ').some(isAllowed);
  return text.split(' AND ').every((part) => ALLOWED.has(part.trim()));
}

/** `shipped` and `all` have the shape of `pnpm licenses list --json`. */
export function findViolations(shipped, all) {
  const violations = [];
  const shippedNames = new Set(Object.values(shipped).flatMap((list) => list.map((p) => p.name)));
  for (const [license, packages] of Object.entries(shipped)) {
    if (!isAllowed(license))
      violations.push(...packages.map((p) => `${p.name}: ${license} (ships to users)`));
  }
  for (const [license, packages] of Object.entries(all)) {
    if (isAllowed(license)) continue;
    for (const { name } of packages) {
      if (shippedNames.has(name)) continue;
      if (!DEV_EXCEPTIONS.some((e) => e.license === license && e.name.test(name))) {
        violations.push(`${name}: ${license} (development)`);
      }
    }
  }
  return violations;
}
