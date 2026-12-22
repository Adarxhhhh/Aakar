// Renders the PNG app icons from the SVG. Run again only if the SVG changes.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const dir = new URL('../apps/web/public/icons/', import.meta.url);
const svg = readFileSync(new URL('aakar-mark.svg', dir), 'base64');
const browser = await chromium.launch();
for (const size of [192, 512]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(
    `<style>body{margin:0}</style><img width="${size}" height="${size}" src="data:image/svg+xml;base64,${svg}">`,
  );
  await page.screenshot({ path: fileURLToPath(new URL(`icon-${size}.png`, dir)), omitBackground: true });
  await page.close();
}
await browser.close();
