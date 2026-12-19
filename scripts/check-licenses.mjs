import { execSync } from 'node:child_process';
import { findViolations } from './license-policy.mjs';

const list = (flags) =>
  JSON.parse(
    execSync(`pnpm -r licenses list --json ${flags}`, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }),
  );

const shipped = list('--prod');
const all = list('');
// An empty listing would pass silently, so treat it as a failure.
if (!Object.keys(shipped).length || !Object.keys(all).length) throw new Error('No dependencies were listed');

const violations = findViolations(shipped, all);
if (violations.length) {
  console.error(`Licence check failed:\n  ${violations.join('\n  ')}`);
  process.exit(1);
}
console.log('Licence check passed.');
