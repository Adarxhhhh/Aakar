/**
 * Makes the pictures in `docs/images/` for the README. It does nothing unless asked:
 * `AAKAR_SHOTS=1 pnpm exec playwright test e2e/screenshots.spec.ts --project chromium`.
 */
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { settled } from './settle';

test.skip(!process.env.AAKAR_SHOTS, 'Only when making the README pictures'); // NOSONAR: skipped unless asked for, for the reason given
test.beforeEach(({ browserName }) => {
  test.skip(browserName !== 'chromium', 'One engine makes them, so that they all look alike'); // NOSONAR: skipped on other engines, for the reason given
});
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });

const out = (name: string) => fileURLToPath(new URL(`../docs/images/${name}.png`, import.meta.url));
const canvas = (page: Page) => page.getByRole('img', { name: 'Drawing canvas' });

async function sample(page: Page, theme: 'light' | 'dark') {
  await page.addInitScript((choice) => localStorage.setItem('aakar.theme', choice), theme);
  await page.goto('/');
  await expect(canvas(page)).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Show technical options').check();
  await page.getByRole('button', { name: 'Show the tour again' }).click();
  await page.getByRole('button', { name: 'No thanks, skip' }).click();
  await expect(page.getByRole('textbox', { name: 'Board name' })).toHaveValue('Sample: a link shortener');
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.keyboard.press('Shift+1');
  await settled(page);
}

test('takes the pictures for the README', async ({ page }) => {
  test.slow();
  await sample(page, 'light');
  await page.screenshot({ path: out('board') });

  await page.getByRole('tab', { name: 'Feedback' }).click();
  await settled(page);
  await page.screenshot({ path: out('feedback') });

  await page.getByRole('button', { name: 'Outline' }).click();
  await settled(page);
  await page.screenshot({ path: out('outline') });
  await page.getByRole('button', { name: 'Outline' }).click();

  await page.getByRole('button', { name: 'Boards', exact: true }).click();
  await settled(page);
  await page.screenshot({ path: out('boards') });
  await page.getByRole('button', { name: 'Back to the board' }).click();

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await settled(page);
  await page.screenshot({ path: out('settings') });
});

test('takes the dark one', async ({ page }) => {
  await sample(page, 'dark');
  await page.getByRole('tab', { name: 'Feedback' }).click();
  await settled(page);
  await page.screenshot({ path: out('board-dark') });
});
