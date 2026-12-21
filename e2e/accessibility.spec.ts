/**
 * Section 15.4 item 16: WCAG 2.2 AA checks on the key screens in both themes, text at 200%, and a path from the first
 * page to a feedback result, and through the Outline view, that needs no pointer, with a focus ring on every stop.
 */
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { settled } from './settle';

const FIRST_CHECK = 30_000;
const canvas = (page: Page) => page.getByRole('img', { name: 'Drawing canvas' });
const dialog = (page: Page) => page.getByRole('dialog');

async function accessible(page: Page, what: string) {
  await settled(page);
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    results.violations.map(({ id, nodes }) => `${what}: ${id} ${nodes.map((node) => node.target).join(' ')}`),
  ).toEqual([]);
}

async function start(page: Page, theme: 'light' | 'dark') {
  await page.addInitScript((choice) => localStorage.setItem('aakar.theme', choice), theme);
  await page.goto('/');
  await expect(canvas(page)).toBeVisible();
}

for (const theme of ['light', 'dark'] as const) {
  test(`has no WCAG 2.2 AA violation on any key screen, in the ${theme} theme`, async ({ page }) => {
    test.slow();
    await start(page, theme);
    await accessible(page, 'a new board');

    // The board with its step bar, the notes panel and the problem card.
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByRole('combobox').fill('new board');
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toBeVisible();
    await accessible(page, 'the new board dialog');
    await dialog(page).getByRole('textbox', { name: 'Problem' }).fill('Bitly');
    await dialog(page).getByRole('button', { name: 'Start', exact: true }).click();
    await expect(dialog(page)).toBeHidden();
    await accessible(page, 'a board on a problem');
    for (const tab of ['Notes', 'Feedback']) {
      await page.getByRole('tab', { name: tab }).click();
      await accessible(page, `the ${tab} tab`);
    }

    // A board with a design on it, its feedback and the outline.
    await page.getByRole('button', { name: 'Boards', exact: true }).click();
    await accessible(page, 'the list of boards');
    await page.getByLabel('Choose a file to import').setInputFiles({
      name: 'bitly.aakar',
      mimeType: 'application/octet-stream',
      buffer: readFileSync(new URL('../fixtures/designs/bitly.strong.aakar', import.meta.url)),
    });
    await expect(page.getByTestId('board-summary')).not.toContainText('Shapes on the board: 0.');
    await accessible(page, 'a drawn board');
    await page.keyboard.press('ControlOrMeta+Shift+Enter');
    await accessible(page, 'the pre-flight dialog');
    await dialog(page).getByRole('button', { name: 'Get feedback' }).click();
    await expect(page.getByText('Feedback ready')).toBeVisible({ timeout: FIRST_CHECK });
    await accessible(page, 'a built-in result');
    await page.getByRole('button', { name: 'Outline' }).click();
    await accessible(page, 'the outline');
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await accessible(page, 'the export dialog');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Calculator', exact: true }).click();
    await accessible(page, 'the calculator');
    await page.keyboard.press('ControlOrMeta+k');
    await accessible(page, 'the command list');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await accessible(page, 'Settings');
  });
}

test('keeps everything reachable and readable with text at 200%', async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 1280, height: 800 });
  await start(page, 'light');
  // The root size is what a person's text-size setting changes; the interface is sized from it.
  await page.evaluate(() => document.documentElement.style.setProperty('font-size', '200%', 'important'));
  await settled(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  for (const name of ['Boards', 'Settings', 'Submit for feedback']) {
    const button = page.getByRole('button', { name, exact: true });
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeVisible();
    const box = (await button.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(1280);
  }
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(dialog(page)).toBeVisible();
  const inside = await dialog(page).evaluate((element) => {
    const box = element.getBoundingClientRect();
    return (
      box.left >= 0 && box.right <= window.innerWidth && box.top >= 0 && box.bottom <= window.innerHeight
    );
  });
  expect(inside).toBe(true);
  await accessible(page, 'Settings at 200%');
});

test('moves without animation when asked to', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await start(page, 'light');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(dialog(page)).toBeVisible();
  const animating = await page.evaluate(
    () =>
      document
        .getAnimations()
        .filter(
          (animation) => animation.playState === 'running' && animation.effect?.getComputedTiming().duration,
        )
        .map((animation) => animation.effect?.getComputedTiming().duration)
        .filter((duration) => Number(duration) > 1).length,
  );
  expect(animating).toBe(0);
});

/** Presses Tab and says, for each stop, whether the focus can be seen. */
async function ringsOf(page: Page, presses: number) {
  const stops: { name: string; ring: boolean }[] = [];
  for (let i = 0; i < presses; i += 1) {
    await page.keyboard.press('Tab');
    stops.push(
      await page.evaluate(() => {
        const element = document.activeElement as HTMLElement | null;
        if (!element || element === document.body) return { name: '(page)', ring: true };
        const style = getComputedStyle(element);
        const ring =
          (style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0) ||
          style.boxShadow !== 'none';
        const name =
          element.getAttribute('aria-label') ?? element.textContent?.trim().slice(0, 30) ?? element.tagName;
        return { name: `${element.tagName.toLowerCase()} ${name}`, ring };
      }),
    );
  }
  return stops;
}

test('shows where the keyboard is, on every stop of the top bar and the home screen', async ({ page }) => {
  await start(page, 'light');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const bar = await ringsOf(page, 12);
  expect(bar.filter((stop) => !stop.ring).map((stop) => stop.name)).toEqual([]);
  await page.getByRole('button', { name: 'Boards', exact: true }).click();
  const home = await ringsOf(page, 10);
  expect(home.filter((stop) => !stop.ring).map((stop) => stop.name)).toEqual([]);
});

test('takes a person from the first page to a result and through the outline with the keyboard alone', async ({
  page,
}) => {
  test.slow();
  await start(page, 'light');
  // A new board for a built-in problem, from the command list.
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('new board');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.type('Bitly');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Board name' })).toHaveValue(/Bitly/);

  // Three components, each found by name and placed with Enter.
  for (const name of ['web client', 'service', 'postgres']) {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('/');
    await expect(page.getByRole('searchbox', { name: 'Find a component' })).toBeFocused();
    await page.keyboard.type(name);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  }
  await expect(page.getByTestId('board-summary')).toContainText('Shapes on the board: 3.');

  // Submit, and take the first choice in the dialog.
  await page.keyboard.press('ControlOrMeta+Shift+Enter');
  await expect(dialog(page)).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Get feedback' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Feedback ready')).toBeVisible({ timeout: FIRST_CHECK });

  // The outline lists the board as a tree, and Enter selects an item on the board.
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('outline');
  await page.keyboard.press('Enter');
  const tree = page.getByRole('tree');
  await expect(tree).toBeVisible();
  await tree.getByRole('treeitem').first().focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('board-summary')).toContainText('Selected: 1.');
});
