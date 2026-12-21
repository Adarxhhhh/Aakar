/** Where things sit: the style panel off the drawing, and a phone that still has room to draw on. */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const style = (page: Page) => page.getByRole('complementary', { name: 'Style', exact: true });
const library = (page: Page) => page.getByRole('complementary', { name: 'Components', exact: true });
const canvas = (page: Page) => page.getByRole('img', { name: 'Drawing canvas' });

async function start(page: Page) {
  await page.goto('/');
  await expect(canvas(page)).toBeVisible();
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

async function accessible(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
}

const select = async (page: Page) => {
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+a');
};

test('keeps the style panel beside the drawing, above the library, and not over it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await start(page);
  await add(page, 'service');
  await select(page);

  await expect(style(page)).toBeVisible();
  await expect(library(page)).toBeVisible();
  await accessible(page);
  const [panel, shelf, drawing] = await Promise.all([
    style(page).boundingBox(),
    library(page).boundingBox(),
    canvas(page).boundingBox(),
  ]);
  // Left of the drawing, with the library under it.
  expect(panel!.x + panel!.width).toBeLessThanOrEqual(drawing!.x);
  expect(panel!.y + panel!.height).toBeLessThanOrEqual(shelf!.y + 1);
  // Choosing something selected must not move the drawing under the pointer.
  expect(drawing!.x).toBeGreaterThan(200);
  await page.keyboard.press('Escape');
  await page.mouse.click(900, 600);
  await expect(style(page)).toBeHidden();
  expect((await canvas(page).boundingBox())!.x).toBe(drawing!.x);
});

test('floats the style panel over the drawing only while the library is shut', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await start(page);
  await add(page, 'service');
  await page.getByRole('button', { name: 'Components' }).click();
  await expect(library(page)).toBeHidden();
  await select(page);
  const [panel, drawing] = await Promise.all([style(page).boundingBox(), canvas(page).boundingBox()]);
  expect(panel!.x).toBeGreaterThanOrEqual(drawing!.x);
  expect(panel!.width).toBeLessThan(260);
});

test('fits a phone: the library slides over the drawing and gets out of the way, and style is one button', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await start(page);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(wide).toBe(false);

  await page.getByRole('button', { name: 'Components' }).click();
  await expect(library(page)).toBeVisible();
  const drawing = (await canvas(page).boundingBox())!;
  expect(drawing.width).toBeGreaterThan(350);
  await page.getByRole('button', { name: 'Service', exact: true }).click();
  await expect(library(page)).toBeHidden();
  await expect(page.getByTestId('board-summary')).toContainText('Shapes on the board: 1.');

  await select(page);
  const toggle = style(page).getByRole('button', { name: 'Style' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(style(page).getByText('Stroke', { exact: true })).toBeHidden();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(style(page).getByText('Stroke', { exact: true })).toBeVisible();
  await accessible(page);
});
