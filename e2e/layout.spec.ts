/** Where things sit and how they move: the component wheel, the style panel, and a phone with room to draw on. */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { settled } from './settle';

const style = (page: Page) => page.getByRole('complementary', { name: 'Style', exact: true });
const wheel = (page: Page) => page.getByRole('complementary', { name: 'Components', exact: true });
const canvas = (page: Page) => page.getByRole('img', { name: 'Drawing canvas' });
const open = (page: Page) => page.getByRole('button', { name: 'Components', exact: true });
const middle = (page: Page) => wheel(page).locator('button[aria-current="true"][id^="component-"]');
const count = (page: Page, n: number) =>
  expect(page.getByTestId('board-summary')).toContainText(`Shapes on the board: ${n}.`);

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

async function add(page: Page, words: string) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('/');
  const find = page.getByRole('searchbox', { name: 'Find a component' });
  await expect(find).toBeFocused();
  await find.fill(words);
  await find.press('Enter');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
}

const select = async (page: Page) => {
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+a');
};

test('opens the component wheel on the left, turns it to a group, and places from it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await start(page);
  // Shut until it is asked for, so the board is clear.
  await expect(wheel(page)).toBeHidden();
  await open(page).click();
  await expect(wheel(page)).toBeVisible();
  await expect(middle(page)).toHaveText('Web client');
  await accessible(page);

  const board = (await canvas(page).boundingBox())!;
  const shown = (await middle(page).boundingBox())!;
  // The capsules sit on an arc that starts at the board's left edge.
  expect(shown.x).toBeGreaterThanOrEqual(board.x);
  expect(shown.x + shown.width).toBeLessThan(board.x + 520);

  await wheel(page).getByRole('button', { name: 'Compute', exact: true }).click();
  await expect(middle(page)).toHaveText('Service');
  await middle(page).click();
  await count(page, 1);

  // A turn of the mouse wheel over it brings the next ones round.
  const before = await middle(page).textContent();
  await page.mouse.move(board.x + 150, board.y + board.height / 2 + 100);
  await page.mouse.wheel(0, 300);
  await expect(middle(page)).not.toHaveText(before!);
  await accessible(page);

  // And the arrow keys, with focus going along with the capsule that arrives.
  await middle(page).focus();
  const name = await middle(page).textContent();
  await page.keyboard.press('ArrowDown');
  await expect(middle(page)).not.toHaveText(name!);
  await expect(middle(page)).toBeFocused();

  // Escape puts it away.
  await page.keyboard.press('Escape');
  await expect(wheel(page)).toBeHidden();
});

test('searches the wheel by name or by technology, and places the one at the middle with Enter', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await start(page);
  await open(page).click();
  const find = page.getByRole('searchbox', { name: 'Find a component' });
  await find.fill('kafka');
  await expect(wheel(page)).toContainText('match');
  await expect(middle(page)).toBeVisible();
  await find.press('Enter');
  await count(page, 1);
  await find.fill('zzzzzz');
  await expect(wheel(page)).toContainText('Nothing matches');
});

test('puts the style panel with the details on the right, and the board stays still', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await start(page);
  await add(page, 'service');
  const before = (await canvas(page).boundingBox())!;
  await select(page);
  await expect(style(page)).toBeVisible();
  const [panel, after] = await Promise.all([style(page).boundingBox(), canvas(page).boundingBox()]);
  expect(panel!.x).toBeGreaterThan(before.x + before.width / 2);
  expect(after).toEqual(before);
  await accessible(page);
});

test('fits a phone: the wheel fills the width and gets out of the way, and style is one button', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await start(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);

  await open(page).click();
  await expect(wheel(page)).toBeVisible();
  await accessible(page);
  await wheel(page).getByRole('button', { name: 'Compute', exact: true }).click();
  await expect(middle(page)).toHaveText('Service');
  await middle(page).click();
  await expect(wheel(page)).toBeHidden();
  await count(page, 1);

  await select(page);
  const toggle = style(page).getByRole('button', { name: 'Style' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(style(page).getByText('Stroke', { exact: true })).toBeHidden();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(style(page).getByText('Stroke', { exact: true })).toBeVisible();
  await accessible(page);
});

test('on a short screen the templates open as a card of their own, and the wheel leaves nothing behind', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 640 });
  await start(page);
  await open(page).click();
  await expect(wheel(page)).toBeVisible();
  const groups = wheel(page).getByRole('button', { name: 'Clients', exact: true });
  const tall = (await groups.boundingBox())!.height;

  await wheel(page).getByText('Templates', { exact: true }).click();
  const first = wheel(page).getByRole('button', { name: 'Cache-aside read path' });
  await expect(first).toBeVisible();
  // Opening them does not squeeze the groups above, and the card is the front of what is there.
  expect((await groups.boundingBox())!.height).toBe(tall);
  const card = (await first.boundingBox())!;
  expect(card.y).toBeGreaterThan((await groups.boundingBox())!.y + tall);
  const top = await first.evaluate((button) => {
    const at = button.getBoundingClientRect();
    return document.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2) === button;
  });
  expect(top).toBe(true);
  await accessible(page);

  await wheel(page).getByRole('button', { name: 'Close library' }).click();
  await expect(wheel(page)).toBeHidden();
});

test('the calculator slides in and out, and is gone once it has gone', async ({ page }) => {
  await start(page);
  const calculator = page.getByRole('complementary', { name: 'Back of the envelope' });
  await page.getByRole('button', { name: 'Calculator', exact: true }).click();
  await expect(calculator).toBeVisible();
  await expect(calculator).toHaveAttribute('data-shown', 'true');
  await accessible(page);
  await calculator.getByRole('button', { name: 'Close' }).click();
  await expect(calculator).toHaveAttribute('data-shown', 'false');
  await expect(calculator).toHaveCount(0);
});
