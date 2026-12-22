// Puts the built app inside the `aakar` package, so that the command serves it from there and needs no download.
// Run `pnpm build` first. `npm pack` and `npm publish` run this on their own (`prepack`).
import { cpSync, existsSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const built = fileURLToPath(new URL('apps/web/dist/', root));
const into = fileURLToPath(new URL('packages/aakar/app/', root));

if (!existsSync(`${built}index.html`)) {
  console.error('The app is not built. Run pnpm build, then pnpm build:command.');
  process.exit(1);
}
rmSync(into, { recursive: true, force: true });
cpSync(built, into, { recursive: true });
cpSync(fileURLToPath(new URL('LICENSE', root)), fileURLToPath(new URL('packages/aakar/LICENSE', root)));
console.log('The app is in packages/aakar/app.');
