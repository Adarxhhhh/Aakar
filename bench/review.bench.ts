/** `pnpm bench`: the pictures for a check of 500 elements are drawn in under a second (section 14.2). */
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { benchReview } from '../apps/web/src/app/benchReview.ts';
import type { Element } from '../apps/web/src/engine/index.ts';
import { sketch } from '../apps/web/src/serialize/testing.ts';

declare global {
  interface Window {
    aakarBenchReview: () => Promise<{ benchReview: typeof benchReview }>;
  }
}

/** 125 pairs of components, each two boxes, a label and an arrow. */
function components() {
  const s = sketch();
  for (let i = 0; i < 125; i++) {
    const [x, y] = [(i % 5) * 700, Math.floor(i / 5) * 150];
    s.arrow(s.box(x, y, 'service', { kind: 'service' }), s.box(x + 350, y, '', { kind: 'db_sql' }));
  }
  return s.engine.elements();
}

const fixture = () => {
  const file = new URL('../fixtures/boards/url-shortener.aakar', import.meta.url);
  return (JSON.parse(readFileSync(file, 'utf8')) as { elements: Element[] }).elements;
};

for (const [name, elements] of [
  ['500 elements', components()],
  ['the URL shortener fixture', fixture()],
] as const) {
  test(`draws the pictures of ${name} inside a second`, async ({ page }, info) => {
    await page.goto('/');
    await expect(page.getByRole('img', { name: 'Drawing canvas' })).toBeVisible();
    const { ms, images } = await page.evaluate(async (elements) => {
      window.aakarBench.engine.load(elements);
      await document.fonts.ready;
      const { benchReview } = await window.aakarBenchReview();
      return benchReview(window.aakarBench);
    }, elements);
    const sizes = images.map((image) => `${image.width} x ${image.height}`).join(', ');
    console.log(`${name}: ${sizes} in ${ms.toFixed(0)} ms`);
    // Kept with the results, to be looked at.
    for (const image of images) {
      writeFileSync(info.outputPath(`${image.id}.png`), Buffer.from(image.base64, 'base64'));
    }
    expect(ms).toBeLessThan(1000);
  });
}
