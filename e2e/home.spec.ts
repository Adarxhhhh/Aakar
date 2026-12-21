import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { settled } from './settle';

function watch(page: Page) {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || /content.security.policy/i.test(m.text())) errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

const canvas = (page: Page) => page.getByRole('img', { name: 'Drawing canvas' });
const summary = (page: Page) => page.getByTestId('board-summary');
const boards = (page: Page) => page.getByRole('button', { name: 'Boards', exact: true });
const boardName = (page: Page) => page.getByRole('textbox', { name: 'Board name' });
const cards = (page: Page) => page.getByRole('list', { name: 'Your boards' }).getByRole('listitem');

async function open(page: Page) {
  await page.goto('/');
  await expect(canvas(page)).toBeVisible();
}

async function box(page: Page) {
  const bounds = (await canvas(page).boundingBox())!;
  await page.keyboard.press('r');
  await page.mouse.move(bounds.x + 300, bounds.y + 200);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 440, bounds.y + 290, { steps: 4 });
  await page.mouse.up();
  await expect(summary(page)).toContainText('Shapes on the board: 1.');
}

async function name(page: Page, title: string) {
  await boardName(page).fill(title);
  await boardName(page).press('Enter');
}

const axe = async (page: Page) => {
  await settled(page);
  return new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
};

test('shows every board with its picture, to search, sort, open and delete', async ({ page }) => {
  test.slow();
  const errors = watch(page);
  await open(page);
  await box(page);
  await name(page, 'Video upload');
  await boards(page).click();
  await page.getByRole('button', { name: 'New board' }).click();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await name(page, 'Chat service');

  await boards(page).click();
  await expect(cards(page)).toHaveCount(2);
  await expect(cards(page).first()).toContainText('Chat service');
  await expect(cards(page).first()).toContainText('Nothing drawn yet');
  await expect(cards(page).nth(1).locator('img')).toHaveAttribute('src', /^data:image\/png;base64,/);
  expect((await axe(page)).violations).toEqual([]);

  await page.getByRole('searchbox', { name: 'Search boards' }).fill('video');
  await expect(cards(page)).toHaveCount(1);
  await page.getByRole('searchbox', { name: 'Search boards' }).fill('nothing like it');
  await expect(page.getByText('No board has that in its name.')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search boards' }).fill('');
  await page.getByLabel('Sort by').selectOption('name');
  await expect(cards(page).first()).toContainText('Chat service');

  await cards(page)
    .nth(1)
    .getByRole('button', { name: /^Video upload/ })
    .click();
  await expect(boardName(page)).toHaveValue('Video upload');
  await expect(summary(page)).toContainText('Shapes on the board: 1.');

  await boards(page).click();
  await page.getByRole('button', { name: 'Delete Video upload' }).click();
  await expect(page.getByRole('button', { name: 'Keep it' })).toBeFocused();
  expect((await axe(page)).violations).toEqual([]);
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect(cards(page)).toHaveCount(2);
  await page.getByRole('button', { name: 'Delete Video upload' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(cards(page)).toHaveCount(1);

  // A board can be brought back, with its drawing.
  await expect(page.getByText('Deleted “Video upload”.')).toBeVisible();
  expect((await axe(page)).violations).toEqual([]);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(cards(page)).toHaveCount(2);
  await expect(page.getByText('Deleted “Video upload”.')).toBeHidden();
  await page.getByRole('button', { name: 'Delete Video upload' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(cards(page)).toHaveCount(1);
  await page
    .getByText('Deleted “Video upload”.')
    .locator('..')
    .getByRole('button', { name: 'Dismiss' })
    .click();
  await expect(page.getByText('Deleted “Video upload”.')).toBeHidden();

  // A reload keeps the list on show.
  await page.reload();
  await expect(cards(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'Back to the board' }).click();
  await expect(boardName(page)).toHaveValue('Chat service');
  expect(errors).toEqual([]);
});

/** Stands a folder in the browser's private storage in for one the user would pick. */
const pickPrivateFolder = () =>
  Object.assign(window, {
    showDirectoryPicker: async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle('designs', { create: true }),
  });

/** The files in that folder, and what each says. */
const inFolder = (page: Page) =>
  page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const folder = await root.getDirectoryHandle('designs', { create: true });
    const files: Record<string, { board: { title: string }; elements: unknown[] }> = {};
    const entries = folder as unknown as { values(): AsyncIterable<FileSystemFileHandle> };
    for await (const entry of entries.values()) {
      files[entry.name] = JSON.parse(await (await entry.getFile()).text()) as (typeof files)[string];
    }
    return files;
  });

test('keeps boards in a folder, and asks before replacing a file changed elsewhere', async ({
  page,
  browserName,
}) => {
  // Skipped elsewhere because the folder picker does not exist there.
  test.skip(browserName !== 'chromium', 'Only Chromium has folders.');
  test.slow();
  const errors = watch(page);
  await page.addInitScript(pickPrivateFolder);
  await open(page);
  await box(page);
  await name(page, 'News feed');

  // Folder sync is in Settings, under Advanced.
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Show technical options').check();
  await page.getByText('Advanced: folder sync').click();
  await page.getByRole('button', { name: 'Choose a folder' }).click();
  await expect(page.getByText('Boards are also saved to the folder “designs”.')).toBeVisible();
  expect((await axe(page)).violations).toEqual([]);
  await expect
    .poll(async () => Object.keys(await inFolder(page)))
    .toEqual([expect.stringMatching(/^news-feed-.*\.aakar$/)]);

  // A change is written a little later, and the folder is remembered through a reload.
  await page.keyboard.press('Escape');
  await page.reload();
  await name(page, 'Ranked feed');
  await expect
    .poll(async () => Object.values(await inFolder(page)).map((file) => file.board.title), {
      timeout: 10_000,
    })
    .toEqual(['Ranked feed']);

  // As a synced drive would change it.
  await page.evaluate(async () => {
    const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('designs');
    const entries = folder as unknown as { values(): AsyncIterable<FileSystemFileHandle> };
    for await (const entry of entries.values()) {
      const file = JSON.parse(await (await entry.getFile()).text()) as { board: { title: string } };
      file.board.title = 'From the drive';
      const writer = await entry.createWritable();
      await writer.write(JSON.stringify(file));
      await writer.close();
    }
  });
  await page.reload();
  const dialog = page.getByRole('dialog', { name: 'This board differs from its file' });
  await expect(dialog).toBeVisible();
  expect((await axe(page)).violations).toEqual([]);
  await dialog.getByRole('button', { name: 'Use the file version' }).click();
  await expect(boardName(page)).toHaveValue('From the drive');
  await expect(dialog).toBeHidden();
  expect(errors).toEqual([]);
});

test('a reload comes back to the screen it was on: the list of boards, or the board', async ({ page }) => {
  const errors = watch(page);
  await open(page);
  await name(page, 'Chat service');

  await boards(page).click();
  await expect(cards(page)).toHaveCount(1);
  // A reload while the page is still fetching something is cut off, and WebKit reports that as an error.
  await page.waitForLoadState('networkidle');
  await page.reload();
  await expect(cards(page)).toHaveCount(1);
  await expect(boards(page)).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Back to the board' }).click();
  await expect(boardName(page)).toHaveValue('Chat service');
  // A reload while the page is still fetching something is cut off, and WebKit reports that as an error.
  await page.waitForLoadState('networkidle');
  await page.reload();
  await expect(boardName(page)).toHaveValue('Chat service');
  await expect(boards(page)).toHaveAttribute('aria-pressed', 'false');
  expect(errors).toEqual([]);
});
