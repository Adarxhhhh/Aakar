/** Settings (section 13.9), "Delete all my data" (section 12.7), the top bar on a phone, and folder sync's new home. */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { settled } from './settle';

const canvas = (page: Page) => page.getByRole('img', { name: 'Drawing canvas' });
const boardName = (page: Page) => page.getByRole('textbox', { name: 'Board name' });
const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings' });
const openSettings = (page: Page) => page.getByRole('button', { name: 'Settings', exact: true });

async function start(page: Page) {
  await page.goto('/');
  await expect(canvas(page)).toBeVisible();
}

async function accessible(page: Page) {
  await settled(page);
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
}

test('opens Settings from the top bar, with every section, and puts it away with Escape', async ({
  page,
  browserName,
}) => {
  await start(page);
  await openSettings(page).click();
  await expect(settings(page)).toBeVisible();
  for (const name of ['General', 'Local model', 'Your data', 'Shortcuts', 'Advanced', 'About']) {
    await expect(settings(page).getByRole('heading', { name, exact: true })).toBeVisible();
  }
  await expect(settings(page).getByText(/Version \d+\.\d+\.\d+/)).toBeVisible();
  await expect(settings(page).getByText('MIT licence')).toBeVisible();
  await accessible(page);
  await page.keyboard.press('Escape');
  await expect(settings(page)).toBeHidden();
  // Focus goes back to where it was. Safari does not focus a button that is clicked, so has nowhere to return to.
  if (browserName !== 'webkit') await expect(openSettings(page)).toBeFocused();
});

test('opens on the question mark, but not while typing', async ({ page }) => {
  await start(page);
  await boardName(page).focus();
  await page.keyboard.type('Why?');
  await expect(settings(page)).toBeHidden();
  await expect(boardName(page)).toHaveValue(/Why\?$/);
  await boardName(page).press('Enter');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('?');
  await expect(settings(page)).toBeVisible();
  await expect(settings(page).getByText('Find anything')).toBeVisible();
});

test('changes the colours and the usual level, and keeps both', async ({ page }) => {
  await start(page);
  await openSettings(page).click();
  await settings(page).getByLabel('Colours').selectOption('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await settings(page).getByLabel('Usual level').selectOption('junior');
  await accessible(page);
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(canvas(page)).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Boards', exact: true }).click();
  await page.getByRole('button', { name: 'New board' }).click();
  await expect(page.getByLabel('Level')).toHaveValue('junior');
});

test('holds folder sync under Advanced, and no longer on the home screen', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Boards', exact: true }).click();
  await expect(page.getByText(/folder sync/i)).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to the board' }).click();

  await openSettings(page).click();
  await expect(settings(page).getByText('Advanced: folder sync')).toBeHidden();
  const show = settings(page).getByLabel('Show technical options');
  await show.check();
  await expect(settings(page).getByText('Advanced: folder sync')).toBeVisible();
  // The toggle remembers its state.
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(canvas(page)).toBeVisible();
  await openSettings(page).click();
  await expect(show).toBeChecked();
  await accessible(page);
});

test('deletes every board, cache and preference after one clear question', async ({ page }) => {
  test.slow();
  await start(page);
  await boardName(page).fill('To be deleted');
  await boardName(page).press('Enter');
  await page.getByRole('button', { name: 'Boards', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Your boards' })).toContainText('To be deleted');
  await page.getByRole('button', { name: 'Back to the board' }).click();
  await expect(boardName(page)).toHaveValue('To be deleted');
  // Things of every kind the browser keeps, as the app and a model download would have left them.
  await page.evaluate(async () => {
    await caches.open('webllm/model');
    await new Promise<void>((done) => {
      const request = indexedDB.open('another-store');
      request.onsuccess = () => {
        request.result.close();
        done();
      };
    });
    localStorage.setItem('aakar.level', 'staff');
    sessionStorage.setItem('aakar.home', '1');
  });

  await openSettings(page).click();
  await settings(page).getByRole('button', { name: 'Delete all my data' }).click();
  // It says what will go, and the safe answer has the focus.
  await expect(settings(page).getByText(/cannot be undone/)).toBeVisible();
  await expect(settings(page).getByRole('button', { name: 'Keep my data' })).toBeFocused();
  await accessible(page);
  await settings(page).getByRole('button', { name: 'Keep my data' }).click();
  await expect(settings(page).getByText(/cannot be undone/)).toBeHidden();
  await settings(page).getByRole('button', { name: 'Delete all my data' }).click();
  await settings(page).getByRole('button', { name: 'Yes, delete everything' }).click();

  // It starts again as if it were new: one untitled board and nothing kept.
  await expect(boardName(page)).toHaveValue('Untitled board');
  const left = await page.evaluate(async () => ({
    cache: await caches.keys().then((names) => names.includes('webllm/model')),
    databases: ((await indexedDB.databases?.()) ?? []).map(({ name }) => name),
    level: localStorage.getItem('aakar.level'),
    home: sessionStorage.getItem('aakar.home'),
  }));
  expect(left.cache).toBe(false);
  expect(left.databases).not.toContain('another-store');
  expect(left.level).toBeNull();
  expect(left.home).toBeNull();
  await page.getByRole('button', { name: 'Boards', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Your boards' }).getByRole('listitem')).toHaveCount(1);
  await expect(page.getByRole('list', { name: 'Your boards' })).not.toContainText('To be deleted');
});

test('fits every button of the top bar on a phone, with nothing to scroll sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await start(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  const bar = page.locator('header');
  const buttons = bar.getByRole('button');
  const count = await buttons.count();
  expect(count).toBeGreaterThanOrEqual(5);
  for (let i = 0; i < count; i += 1) {
    const button = buttons.nth(i);
    if (!(await button.isVisible())) continue;
    const box = (await button.boundingBox())!;
    expect(box.x, (await button.getAttribute('aria-label')) ?? undefined).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    // Big enough to press with a thumb (the minimum of WCAG 2.2 is 24 px).
    expect(box.width).toBeGreaterThanOrEqual(24);
    expect(box.height).toBeGreaterThanOrEqual(24);
  }
  await expect(openSettings(page)).toBeVisible();
  await accessible(page);
  await openSettings(page).click();
  await expect(settings(page)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  await accessible(page);
});
