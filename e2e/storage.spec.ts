import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { settled } from './settle';

const ORIGIN = 'http://127.0.0.1:4173';

/** A red square, 40 by 40. */
const PICTURE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAIAAAADnC86AAAAL0lEQVR4nO3NMQ0AAAgDsFmafzNIwQQJT5P+zbQvIhaLxWKxWCwWi8VisVgsFt9ZHd/c6jbFo8IAAAAASUVORK5CYII=',
  'base64',
);

function watch(page: Page) {
  const errors: string[] = [];
  const hosts = new Set<string>();
  page.on('console', (m) => {
    if (m.type() === 'error' || /content.security.policy/i.test(m.text())) errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (r.url().startsWith('http')) hosts.add(new URL(r.url()).origin);
  });
  return { errors, hosts };
}

const canvas = (page: Page) => page.getByRole('img', { name: 'Drawing canvas' });
const summary = (page: Page) => page.getByTestId('board-summary');
const saved = (page: Page) => page.getByTestId('save-status');
const boards = (page: Page) => page.getByRole('button', { name: 'Boards', exact: true });
const cards = (page: Page) => page.getByRole('list', { name: 'Your boards' }).getByRole('listitem');
const boardName = (page: Page) => page.getByRole('textbox', { name: 'Board name' });
const shapes = (count: number) => `Shapes on the board: ${count}.`;

async function open(page: Page) {
  await page.goto('/');
  await expect(canvas(page)).toBeVisible();
}

async function box(page: Page, x: number, y: number) {
  const bounds = (await canvas(page).boundingBox())!;
  await page.keyboard.press('r');
  await page.mouse.move(bounds.x + x, bounds.y + y);
  await page.mouse.down();
  await page.mouse.move(bounds.x + x + 120, bounds.y + y + 80, { steps: 4 });
  await page.mouse.up();
}

async function download(page: Page, item: 'Export this board' | 'Export everything') {
  // One is in the export dialog, the other on the home screen.
  const opener =
    item === 'Export this board' ? page.getByRole('button', { name: 'Export', exact: true }) : boards(page);
  await opener.click();
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: item }).click();
  const file = await waiting;
  if (item === 'Export everything') await page.getByRole('button', { name: 'Back to the board' }).click();
  return { name: file.suggestedFilename(), bytes: readFileSync(await file.path()) };
}

async function upload(page: Page, name: string, bytes: Buffer) {
  if (!(await page.getByRole('heading', { name: 'Your boards' }).isVisible())) await boards(page).click();
  await page.getByLabel('Choose a file to import').setInputFiles({
    name,
    mimeType: 'application/octet-stream',
    buffer: bytes,
  });
}

interface Written {
  exportedAt?: string;
  board: { updatedAt?: number };
}

/** What a file says, apart from when it was written and when the board last changed. */
const content = (bytes: Buffer) => {
  const file = JSON.parse(bytes.toString('utf8')) as Written & Record<string, unknown>;
  delete file.exportedAt;
  delete file.board.updatedAt;
  return file;
};

/** When the board last changed, as a file says it. */
const changedAt = (bytes: Buffer) => (JSON.parse(bytes.toString('utf8')) as Written).board.updatedAt ?? 0;

test('keeps a board, its picture and its name through a reload', async ({ page }) => {
  const seen = watch(page);
  await open(page);
  await box(page, 300, 150);
  await page.keyboard.type('Cache');
  await page.keyboard.press('Escape');
  await page.getByLabel('Choose a picture').setInputFiles({
    name: 'red.png',
    mimeType: 'image/png',
    buffer: PICTURE,
  });
  await expect(summary(page)).toContainText(shapes(2));
  await boardName(page).fill('URL shortener');
  await boardName(page).press('Enter');
  await expect(saved(page)).toContainText('Saved');
  await expect(page.getByText('Your boards are kept in this browser')).toBeVisible();
  const before = await download(page, 'Export this board');

  await page.reload();
  await expect(summary(page)).toContainText(shapes(2));
  await expect(boardName(page)).toHaveValue('URL shortener');
  const after = await download(page, 'Export this board');
  // Nothing was lost or rewritten on the way through the database.
  expect(content(after.bytes)).toEqual(content(before.bytes));
  // A save a moment after the first export is no loss; going back in time would be.
  expect(changedAt(after.bytes)).toBeGreaterThanOrEqual(changedAt(before.bytes));
  expect(after.name).toMatch(/^url-shortener-[\w-]{21}\.aakar$/);
  expect(seen.errors).toEqual([]);
  expect([...seen.hosts]).toEqual([ORIGIN]);
});

test('saves what was drawn just before the page was reloaded', async ({ page }) => {
  await open(page);
  await box(page, 300, 150);
  await expect(summary(page)).toContainText(shapes(1));
  await page.reload();
  await expect(summary(page)).toContainText(shapes(1));
});

test('gives a board to one tab at a time', async ({ page, context }) => {
  // Two tabs and an accessibility scan; slow on a busy machine.
  test.slow();
  await open(page);
  await box(page, 300, 150);
  await expect(saved(page)).toContainText('Saved');

  const second = await context.newPage();
  const seen = watch(second);
  await second.goto('/');
  const dialog = second.getByRole('dialog', { name: 'This board is open in another tab' });
  await expect(dialog).toBeVisible();
  await settled(second);
  const accessibility = await new AxeBuilder({ page: second })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(accessibility.violations).toEqual([]);

  await dialog.getByRole('button', { name: 'Open read-only' }).click();
  await expect(summary(second)).toContainText(shapes(1));
  await expect(second.getByRole('toolbar', { name: 'Tools' })).toBeHidden();
  await box(page, 500, 150);
  await expect(summary(second)).toContainText(shapes(2));

  await second.getByRole('button', { name: 'Take over' }).click();
  await expect(second.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'This board is open in another tab' })).toBeVisible();
  await box(second, 700, 150);
  await expect(summary(second)).toContainText(shapes(3));
  await expect(saved(second)).toContainText('Saved');
  await second.reload();
  await expect(summary(second)).toContainText(shapes(3));
  expect(seen.errors).toEqual([]);
});

test('takes boards out as files and brings them back', async ({ page, browser }) => {
  // Two scans, several downloads and a second browser.
  test.slow();
  const seen = watch(page);
  await open(page);
  await box(page, 300, 150);
  await boardName(page).fill('One');
  await boardName(page).press('Enter');
  const one = await download(page, 'Export this board');

  await boards(page).click();
  await page.getByRole('button', { name: 'New board' }).click();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(summary(page)).toContainText(shapes(0));
  await upload(page, one.name, one.bytes);
  await expect(summary(page)).toContainText(shapes(1));
  await expect(boardName(page)).toHaveValue('One');

  await boards(page).click();
  await expect(cards(page)).toHaveCount(3);
  await settled(page);
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
  await page.getByRole('button', { name: 'Back to the board' }).click();

  const all = await download(page, 'Export everything');
  expect(all.name).toMatch(/^aakar-\d{4}-\d{2}-\d{2}\.zip$/);

  // A browser that has never seen these boards.
  const elsewhere = await browser.newContext();
  const other = await elsewhere.newPage();
  await open(other);
  await upload(other, all.name, all.bytes);
  await expect(other.getByText('Boards restored: 3. Already here: 0.')).toBeVisible();
  await elsewhere.close();

  await upload(page, 'broken.aakar', Buffer.from('{"type":"aakar","version":1}'));
  await expect(page.getByText('That file is damaged or has been altered')).toBeVisible();
  expect(seen.errors).toEqual([]);
});

test('imports a board dropped on the canvas', async ({ page }) => {
  await open(page);
  await box(page, 300, 150);
  const file = await download(page, 'Export this board');
  const data = await page.evaluateHandle((text) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([text], 'dropped.aakar'));
    return transfer;
  }, file.bytes.toString('utf8'));
  await canvas(page).dispatchEvent('drop', { dataTransfer: data });
  await boards(page).click();
  await expect(cards(page)).toHaveCount(2);
});
