/**
 * Pictures of the rough rendering (section 15.3, Visual). Each shape carries the seed its wobble is drawn from, so a
 * board looks the same every time, and these fail when the look changes: a seed, a colour, the dark theme, or how
 * a shape, a word or an arrow is drawn. A little difference is allowed for how each system smooths an edge.
 * The pictures are in `e2e-snapshots/<system>/`, one set for each engine. A system with none yet skips these tests; make
 * them there with `AAKAR_SNAPSHOTS=1 playwright test e2e/rough.spec.ts --update-snapshots` and commit them.
 */
import { existsSync, readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// Without pictures for this system there is nothing to compare with, which is not a failure of the drawing.
test.skip(
  !existsSync(new URL(`../e2e-snapshots/${process.platform}/`, import.meta.url)) &&
    !process.env.AAKAR_SNAPSHOTS,
  'No pictures for this system yet; see the top of this file.',
);

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });

const canvas = (page: Page) => page.getByRole('img', { name: 'Drawing canvas' });
const scene = (page: Page) => page.locator('canvas').first();

async function show(page: Page, theme: 'light' | 'dark', file: string) {
  await page.addInitScript((choice) => {
    localStorage.setItem('aakar.theme', choice);
  }, theme);
  await page.goto('/');
  await expect(canvas(page)).toBeVisible();
  await page.getByRole('button', { name: 'Boards', exact: true }).click();
  await page.getByLabel('Choose a file to import').setInputFiles({
    name: 'board.aakar',
    mimeType: 'application/octet-stream',
    buffer: readFileSync(new URL(`../fixtures/${file}`, import.meta.url)),
  });
  await expect(page.getByTestId('board-summary')).not.toContainText('Shapes on the board: 0.');
  // Every face the board uses is loaded before anything is compared.
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.keyboard.press('Shift+1');
}

// The toolbar floats over the canvas and is not what is being compared.
const SAME = (page: Page) => ({
  maxDiffPixelRatio: 0.03,
  threshold: 0.25,
  mask: [page.getByRole('toolbar')],
});

for (const theme of ['light', 'dark'] as const) {
  test(`draws a rough sketch the same way in the ${theme} theme`, async ({ page }) => {
    await show(page, theme, 'boards/rough-sketch.aakar');
    await expect(scene(page)).toHaveScreenshot(`rough-sketch-${theme}.png`, SAME(page));
  });

  test(`draws a design with words, arrows and components the same way in the ${theme} theme`, async ({
    page,
  }) => {
    await show(page, theme, 'designs/bitly.strong.aakar');
    await expect(scene(page)).toHaveScreenshot(`bitly-${theme}.png`, SAME(page));
  });
}

test('draws the same board twice the same way, picture for picture', async ({ page }) => {
  await show(page, 'light', 'boards/rough-sketch.aakar');
  await expect(scene(page)).toHaveScreenshot('rough-sketch-light.png', SAME(page));
  const first = await scene(page).screenshot();
  await page.reload();
  await expect(canvas(page)).toBeVisible();
  await expect(page.getByTestId('board-summary')).not.toContainText('Shapes on the board: 0.');
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.keyboard.press('Shift+1');
  await expect(scene(page)).toHaveScreenshot('rough-sketch-light.png', SAME(page));
  expect((await scene(page).screenshot()).equals(first)).toBe(true);
});
