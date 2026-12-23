/**
 * Section 15.4 item 12 (section 14.2 and 14.3): the canvas is usable at once, a board of 2,000 elements fits in the
 * memory budget, and everything but the model download works with no network. Frame rates, the time to build a
 * review and to draw its pictures are held by `pnpm bench`, which needs a GPU and the maintainer's machine.
 */
import { expect, test, type Page } from '@playwright/test';
import { writeAakar } from '../apps/web/src/files/aakar';
import { emptyBoard } from '../apps/web/src/files/board';
import { sketch } from '../apps/web/src/serialize/testing';

const canvas = (page: Page) => page.getByRole('img', { name: 'Drawing canvas' });
const summary = (page: Page) => page.getByTestId('board-summary');
// The budget is for a mid-range laptop; a shared runner is allowed three times as long.
const SLACK = process.env.CI ? 3 : 1;

test('has a canvas that can be drawn on within 2 seconds of the first visit', async ({ page }) => {
  const started = Date.now();
  await page.goto('/');
  await expect(canvas(page)).toBeVisible();
  const box = (await canvas(page).boundingBox())!;
  await page.keyboard.press('r');
  await page.mouse.move(box.x + 300, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 420, box.y + 280, { steps: 3 });
  await page.mouse.up();
  await expect(summary(page)).toContainText('Shapes on the board: 1.');
  const took = Date.now() - started;
  console.log(`first visit to first shape: ${took} ms`);
  expect(took).toBeLessThan(2000 * SLACK);
});

test('keeps a board of 2,000 elements well inside 300 MB', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium reports how much memory a page uses'); // NOSONAR: skipped on other engines, for the reason given
  test.slow();
  const s = sketch();
  for (let i = 0; i < 2000; i += 1) {
    s.box((i % 50) * 200, Math.floor(i / 50) * 120, '', { kind: 'service' });
  }
  const elements = s.engine.elements();
  expect(elements).toHaveLength(2000);
  const text = writeAakar({ ...emptyBoard('Large', 0), elements }, new Date(0));

  await page.goto('/');
  await expect(canvas(page)).toBeVisible();
  await page.getByRole('button', { name: 'Boards', exact: true }).click();
  await page.getByLabel('Choose a file to import').setInputFiles({
    name: 'large.aakar',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(text),
  });
  await expect(summary(page)).toContainText('Shapes on the board: 2000.');
  await page.keyboard.press('Shift+1');
  // Panned and zoomed about, as a person would, so that every picture of it has been drawn.
  for (let i = 0; i < 20; i += 1) await page.mouse.wheel(0, 200);
  const client = await page.context().newCDPSession(page);
  await client.send('HeapProfiler.collectGarbage');
  const { usedSize } = (await client.send('Runtime.getHeapUsage')) as { usedSize: number };
  const megabytes = usedSize / 1024 / 1024;
  console.log(`2,000 elements: ${megabytes.toFixed(0)} MB of JavaScript heap`);
  expect(megabytes).toBeLessThan(300);
});

test('works with no network at all, short of downloading a model', async ({ page, context, browserName }) => {
  const why = 'Playwright offline mode with service workers is reliable in Chromium only';
  test.skip(browserName !== 'chromium', why); // NOSONAR: skipped on other engines, for the reason given
  test.slow();
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  // The shell and its data are all there once the worker has fetched them.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const names = await caches.keys();
        return names.some((name) => name.startsWith('aakar-shell-'));
      }),
    )
    .toBe(true);
  await context.setOffline(true);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.reload();
  await expect(canvas(page)).toBeVisible();

  // A new board for a built-in problem, with its starting point card.
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('new board');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'New board' })).toBeVisible();
  await page.keyboard.type('Bitly');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Board name' })).toHaveValue(/Bitly/);
  await expect(page.getByRole('heading', { name: /Starting point/ }).first()).toBeVisible();

  // The sample board of the tour, which is fetched on demand.
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Show technical options').check();
  await page.getByRole('button', { name: 'Show the tour again' }).click();
  await expect(page.getByRole('textbox', { name: 'Board name' })).toHaveValue('Sample: a link shortener');
  await page.getByRole('button', { name: 'No thanks, skip' }).click();

  // A check of the board, and an export of everything.
  await page.getByRole('button', { name: 'Submit for feedback' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Get feedback' }).click();
  await expect(page.getByText('Feedback ready')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export everything' }).click();
  expect((await downloading).suggestedFilename()).toMatch(/^aakar-.*\.zip$/);
  await page.keyboard.press('Escape');

  // A model cannot be had, and the person is told so, gently.
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const model = page
    .getByRole('dialog')
    .getByRole('button', { name: /^Download/ })
    .first();
  if (await model.isVisible().catch(() => false)) {
    await model.click();
    await expect(page.getByText(/You are offline/).first()).toBeVisible();
  }
  expect(errors).toEqual([]);
});
