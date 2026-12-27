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

test('docks the tools in a rail down the left side, and floats them as a bar on a small board', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await start(page);
  const rail = (await page.getByRole('toolbar', { name: 'Tools' }).boundingBox())!;
  const board = (await page.getByRole('main', { name: 'Board' }).boundingBox())!;
  const drawing = (await canvas(page).boundingBox())!;
  // A column the height of the board, with the canvas beside it and not under it.
  expect(rail.x).toBe(board.x);
  expect(rail.width).toBeLessThan(70);
  expect(rail.height).toBe(board.height);
  expect(drawing.x).toBeGreaterThanOrEqual(rail.x + rail.width);
  await accessible(page);

  // Drawing still works beside it.
  await page.getByRole('button', { name: 'Rectangle' }).click();
  await page.mouse.move(drawing.x + 200, drawing.y + 200);
  await page.mouse.down();
  await page.mouse.move(drawing.x + 360, drawing.y + 300, { steps: 4 });
  await page.mouse.up();
  await count(page, 1);

  // Too small for a rail: a bar along the top, over the board.
  await page.setViewportSize({ width: 1000, height: 600 });
  await expect
    .poll(async () => {
      const bar = (await page.getByRole('toolbar', { name: 'Tools' }).boundingBox())!;
      return bar.width > bar.height;
    })
    .toBe(true);
  const small = (await canvas(page).boundingBox())!;
  const main = (await page.getByRole('main', { name: 'Board' }).boundingBox())!;
  expect(small.x).toBe(main.x);
});

test('the panel beside the board follows what is selected: the style of it, or else the guide', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await start(page);
  // A large screen starts with the panel open, on the notes.
  const panel = page.getByRole('complementary', { name: 'Interview notes' });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('tab', { name: 'Notes' })).toHaveAttribute('aria-selected', 'true');
  await expect(panel.getByRole('tab', { name: 'Style' })).toHaveCount(0);

  // Drawing something selects it, and the panel shows its style, not a card over the board.
  await add(page, 'service');
  await select(page);
  await expect(panel.getByRole('tab', { name: 'Style' })).toHaveAttribute('aria-selected', 'true');
  await expect(panel.getByRole('complementary', { name: 'Style', exact: true })).toBeVisible();
  await expect(
    page.getByRole('main', { name: 'Board' }).getByRole('complementary', { name: 'Style', exact: true }),
  ).toHaveCount(0);
  await accessible(page);

  // A tab looked at by choice is kept, until something else is selected.
  await panel.getByRole('tab', { name: 'Problem' }).click();
  await expect(panel.getByRole('tab', { name: 'Problem' })).toHaveAttribute('aria-selected', 'true');

  // Nothing selected: the style tab is gone and the guide is back.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(panel.getByRole('tab', { name: 'Style' })).toHaveCount(0);
  await expect(panel.getByRole('tab', { name: 'Problem' })).toHaveAttribute('aria-selected', 'true');
});

test('a press on a style option stays on Style, whichever tab was last asked for', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await start(page);
  const panel = page.getByRole('complementary', { name: 'Interview notes' });
  const tab = (name: string) => panel.getByRole('tab', { name });
  // Problem is the tab asked for, as it is on a new board made from a problem.
  await tab('Problem').click();
  // A press on the board hands the panel back to what is selected.
  await canvas(page).click({ position: { x: 300, y: 80 } });

  await add(page, 'service');
  await select(page);
  await expect(tab('Style')).toHaveAttribute('aria-selected', 'true');
  await style(page).getByRole('button', { name: 'Solid' }).first().click();
  await expect(tab('Style')).toHaveAttribute('aria-selected', 'true');
  await expect(style(page).getByRole('button', { name: 'Solid' }).first()).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Gone to by choice and come back from, Style still holds.
  await tab('Problem').click();
  await tab('Style').click();
  await style(page).getByRole('button', { name: 'Red: #ffc9c9' }).click();
  await expect(tab('Style')).toHaveAttribute('aria-selected', 'true');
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

test('on a short screen the controls lie in a strip along the foot, and the wheel leaves nothing behind', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 640 });
  await start(page);
  await open(page).click();
  await expect(wheel(page)).toBeVisible();
  const search = (await wheel(page).getByRole('searchbox', { name: 'Find a component' }).boundingBox())!;
  const groups = (await wheel(page).getByRole('button', { name: 'Clients', exact: true }).boundingBox())!;
  // The groups sit in a row under the search, at their full height.
  expect(groups.y).toBeGreaterThan(search.y + search.height);
  expect(groups.height).toBeGreaterThanOrEqual(24);
  await accessible(page);

  await wheel(page).getByRole('button', { name: 'Close library' }).click();
  await expect(wheel(page)).toBeHidden();
});

for (const [width, height] of [
  [1600, 1000],
  [1280, 800],
  [1024, 600],
  [820, 500],
  [700, 1000],
  [390, 844],
] as const) {
  test(`fits a window of ${width} by ${height}: no capsules over each other, the tools and the controls clear`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await start(page);
    await open(page).click();
    await expect(wheel(page)).toBeVisible();
    await settled(page);
    const rect = async (locator: ReturnType<Page['locator']>) => (await locator.boundingBox())!;

    // The shown capsules never overlap each other, and each keeps to the board.
    const board = await rect(canvas(page));
    const capsules = wheel(page).locator('button[id^="component-"]:visible');
    const boxes: { x: number; y: number; width: number; height: number }[] = [];
    for (let at = 0; at < (await capsules.count()); at++) boxes.push(await rect(capsules.nth(at)));
    expect(boxes.length).toBeGreaterThanOrEqual(3);
    for (const [one, a] of boxes.entries()) {
      expect(a.x).toBeGreaterThanOrEqual(board.x - 1);
      expect(a.x + a.width).toBeLessThanOrEqual(board.x + board.width + 1);
      for (const b of boxes.slice(one + 1)) {
        const apart =
          a.y + a.height <= b.y + 1 ||
          b.y + b.height <= a.y + 1 ||
          a.x + a.width <= b.x ||
          b.x + b.width <= a.x;
        expect(apart, `capsules at ${a.y} and ${b.y} overlap`).toBe(true);
      }
    }

    // The search and the groups do not cover the drawing tools, nor the capsule at the middle.
    const search = await rect(wheel(page).getByRole('searchbox', { name: 'Find a component' }));
    const tools = await rect(page.getByRole('toolbar').first());
    const middleBox = await rect(middle(page));
    // The tools are a bar along the top on a small board, and a rail down the left side on a larger one.
    expect(
      search.y >= tools.y + tools.height ||
        search.x + search.width <= tools.x ||
        search.x >= tools.x + tools.width,
      'the search is over the tools',
    ).toBe(true);
    expect(
      search.y >= middleBox.y + middleBox.height || search.x + search.width <= middleBox.x,
      'the search is over the middle capsule',
    ).toBe(true);
    await accessible(page);
  });
}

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
