/** Milestone M6 in real browsers: the Outline view, used with the keyboard alone (section 13.8). */
import { readFileSync } from 'node:fs';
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

const count = (page: Page, n: number) =>
  expect(page.getByTestId('board-summary')).toContainText(`Shapes on the board: ${n}.`);
const outline = (page: Page) => page.getByRole('complementary', { name: 'Outline' });
/** A row by its words. Where a component lands depends on the view, so its number does too. */
const row = (page: Page, name: string) =>
  outline(page).getByRole('treeitem', { name: new RegExp(`^${name}(, [nea]\\d+)?$`) });

async function accessible(page: Page) {
  await settled(page);
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
}

async function add(page: Page, words: string) {
  await page.keyboard.press('/');
  const find = page.getByRole('searchbox', { name: 'Find a component' });
  await expect(find).toBeFocused();
  await find.fill(words);
  await find.press('Enter');
  // The first clears the search, the second leaves it.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
}

async function command(page: Page, words: string) {
  await page.keyboard.press('ControlOrMeta+k');
  // Typed before the search has the focus, the first letters go to the page instead and the wrong command runs.
  await expect(page.getByLabel('Search for anything')).toBeFocused();
  await page.keyboard.type(words);
  await page.keyboard.press('Enter');
}

test('builds, renames and takes apart a diagram with the keyboard alone', async ({ page }) => {
  test.slow();
  const errors = watch(page);
  await page.goto('/');
  await expect(page.getByRole('img', { name: 'Drawing canvas' })).toBeVisible();

  await command(page, 'show or hide the outline');
  await expect(outline(page)).toContainText('Nothing on the board yet');
  await add(page, 'web client');
  await add(page, 'service');
  await add(page, 'sql');
  await count(page, 3);
  await command(page, 'show or hide the outline');
  await command(page, 'show or hide the outline');

  // Into the tree, which opening it does, and along it.
  const tree = outline(page).getByRole('tree');
  await expect(tree.locator('[tabindex="0"]')).toBeFocused();
  await page.keyboard.press('Home');
  const items = tree.getByRole('treeitem');
  await expect(items).toHaveCount(3);

  /** Joins the focused row to the one named, through the dialog. */
  const join = async (to: RegExp, label: string) => {
    const connect = outline(page).getByRole('button', { name: 'Connect to…' });
    // The buttons work on the row that has the focus, and know it a moment after it has.
    await expect(connect).toBeEnabled();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    // Safari does not give buttons the focus on Tab.
    if (!(await connect.evaluate((node) => node === document.activeElement))) await connect.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    const target = dialog.getByRole('combobox', { name: 'To' });
    await expect(target).toBeFocused();
    const value = await target.locator('option', { hasText: to }).getAttribute('value');
    await target.selectOption(value);
    await dialog.getByRole('textbox', { name: 'Label (optional)' }).fill(label);
    await dialog.getByRole('textbox', { name: 'Label (optional)' }).press('Enter');
    await expect(dialog).toBeHidden();
    await expect(tree.locator('[tabindex="0"]')).toBeFocused();
  };

  await row(page, 'Web client').focus();
  await join(/Service/, 'request');
  await row(page, 'Service').focus();
  await join(/SQL database/, 'query');
  await expect(row(page, 'Web client to Service: request')).toBeVisible();
  await expect(row(page, 'Service to SQL database: query')).toBeVisible();

  await row(page, 'Service').focus();
  await expect(outline(page).getByRole('button', { name: 'Rename', exact: true })).toBeEnabled();
  await page.keyboard.press('F2');
  const name = page.getByRole('dialog').getByRole('textbox', { name: 'Name' });
  await expect(name).toBeFocused();
  await name.fill('Link service');
  await name.press('Enter');
  await expect(row(page, 'Link service')).toBeFocused();

  // Enter picks it on the canvas, and the arrow keys then move in the tree, not the shape.
  await page.keyboard.press('Enter');
  await expect(row(page, 'Link service')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('board-summary')).toContainText('Selected: 1.');
  await page.keyboard.press('Home');
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(items.nth(1)).toBeFocused();
  // Past the three components to the group of connections, which closes and opens.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(row(page, 'Connections')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(row(page, 'Web client to Link service: request')).toBeHidden();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(
    row(page, 'Web client to Link service: request')
      .or(row(page, 'Link service to SQL database: query'))
      .first(),
  ).toBeFocused();
  await page.keyboard.press('End');
  await expect(items.last()).toBeFocused();
  const last = await items.last().getAttribute('aria-label');

  await accessible(page);

  await page.keyboard.press('Delete');
  await expect(tree.getByRole('treeitem', { name: last!, exact: true })).toBeHidden();
  // The focus goes to the row before the one that went.
  await expect(tree.locator('[tabindex="0"]')).toBeFocused();
  await count(page, 4);

  await expect(page.getByTestId('save-status')).toContainText('Saved');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export this board' }).click();
  const file = JSON.parse(readFileSync(await (await waiting).path(), 'utf8')) as {
    elements: { type: string; startBinding?: object | null; endBinding?: object | null }[];
  };
  const arrows = file.elements.filter((element) => element.type === 'arrow');
  expect(arrows).toHaveLength(1);
  expect(arrows[0]!.startBinding && arrows[0]!.endBinding).toBeTruthy();
  expect(errors).toEqual([]);
});

test('opens from the bottom bar, in the dark too', async ({ page }) => {
  const errors = watch(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  const toggle = page.getByRole('button', { name: 'Outline', exact: true });
  await toggle.click();
  await expect(outline(page)).toBeVisible();
  await add(page, 'redis');
  await expect(row(page, 'Redis')).toBeVisible();
  await accessible(page);
  await outline(page).getByRole('button', { name: 'Close' }).click();
  await expect(outline(page)).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  expect(errors).toEqual([]);
});
