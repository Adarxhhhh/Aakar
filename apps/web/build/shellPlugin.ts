import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { APP_NAME } from '../src/shared/appName.ts';
import { headersFile, metaCsp } from './csp.ts';

const template = fileURLToPath(new URL('./sw.template.js', import.meta.url));

const listFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  });

/** Adds the app name, CSP, web manifest, headers file and versioned service worker. */
export function aakarShell(): Plugin {
  let outDir = '';
  let isBuild = false;
  return {
    name: 'aakar-shell',
    configResolved(config) {
      outDir = join(config.root, config.build.outDir);
      isBuild = config.command === 'build';
    },
    transformIndexHtml(html) {
      return {
        html: html.replaceAll('%APP_NAME%', APP_NAME),
        // The dev server needs inline scripts for hot reload, so the policy applies to builds only.
        tags: isBuild
          ? [
              {
                tag: 'meta',
                injectTo: 'head-prepend',
                attrs: { 'http-equiv': 'Content-Security-Policy', content: metaCsp() },
              },
            ]
          : [],
      };
    },
    generateBundle() {
      const icon = (size: number) => ({
        src: `./icons/icon-${size}.png`,
        sizes: `${size}x${size}`,
        type: 'image/png',
      });
      this.emitFile({
        type: 'asset',
        fileName: 'manifest.webmanifest',
        source: JSON.stringify({
          name: APP_NAME,
          short_name: APP_NAME,
          description: 'Practise system design interviews on a hand-drawn board.',
          start_url: './',
          scope: './',
          display: 'standalone',
          background_color: '#fbfbf9',
          theme_color: '#fbfbf9',
          icons: [icon(192), icon(512)],
        }),
      });
      this.emitFile({ type: 'asset', fileName: '_headers', source: headersFile() });
    },
    closeBundle() {
      if (!isBuild) return;
      const hash = createHash('sha256');
      const files = listFiles(outDir)
        .map((path) => ({ path, url: relative(outDir, path).split(sep).join('/') }))
        .filter((file) => file.url !== 'sw.js' && file.url !== '_headers')
        .sort((a, b) => a.url.localeCompare(b.url));
      for (const file of files) hash.update(file.url).update(readFileSync(file.path));
      const worker = readFileSync(template, 'utf8')
        .replace('__VERSION__', hash.digest('hex').slice(0, 16))
        .replace('__PRECACHE__', JSON.stringify(['./', ...files.map((file) => `./${file.url}`)]));
      writeFileSync(join(outDir, 'sw.js'), worker);
    },
  };
}
