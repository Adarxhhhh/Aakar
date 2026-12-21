import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { settled } from './settle';

/** Errors and policy violations, which must stay empty however the board is used. */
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
const tool = (page: Page, name: string) =>
  page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name });

async function drag(page: Page, from: [number, number], to: [number, number]) {
  const box = (await canvas(page).boundingBox())!;
  await page.mouse.move(box.x + from[0], box.y + from[1]);
  await page.mouse.down();
  await page.mouse.move(box.x + to[0], box.y + to[1], { steps: 5 });
  await page.mouse.up();
}

/** How many pixels of the drawing canvas are painted in an area, given in CSS pixels. */
const painted = (page: Page, x: number, y: number, width: number, height: number) =>
  page.evaluate(
    ([x, y, width, height]) => {
      const scene = document.querySelector<HTMLCanvasElement>('canvas[aria-hidden="true"]')!;
      const dpr = window.devicePixelRatio;
      const { data } = scene.getContext('2d')!.getImageData(x! * dpr, y! * dpr, width! * dpr, height! * dpr);
      let count = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i]) count++;
      return count;
    },
    [x, y, width, height],
  );

async function open(page: Page) {
  await page.goto('/');
  await expect(canvas(page)).toBeVisible();
}

test('draws with every tool, and undoes and redoes, under the real policy', async ({ page }) => {
  const errors = watch(page);
  await open(page);
  const shapes = ['Rectangle', 'Diamond', 'Ellipse', 'Line', 'Pencil'];
  for (const [i, name] of shapes.entries()) {
    await tool(page, name).click();
    const x = 300 + i * 130;
    await drag(page, [x, 150], [x + 90, 230]);
    await expect(summary(page)).toContainText(`Shapes on the board: ${i + 1}.`);
    await expect.poll(() => painted(page, x - 10, 140, 110, 100)).toBeGreaterThan(50);
  }
  for (let i = 0; i < shapes.length; i++) await page.keyboard.press('ControlOrMeta+z');
  await expect(summary(page)).toContainText('Shapes on the board: 0.');
  await expect.poll(() => painted(page, 290, 140, 640, 100)).toBe(0);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(summary(page)).toContainText('Shapes on the board: 1.');
  expect(errors).toEqual([]);
});

test('restyles, moves and deletes a shape', async ({ page }) => {
  const errors = watch(page);
  await open(page);
  await page.keyboard.press('r');
  await drag(page, [400, 200], [520, 300]);
  const panel = page.getByRole('complementary', { name: 'Style' });
  const outline = await painted(page, 420, 220, 80, 60);
  await panel.getByRole('button', { name: 'Red: #ffc9c9' }).click();
  await panel.getByRole('button', { name: 'Solid' }).first().click();
  await expect.poll(() => painted(page, 420, 220, 80, 60)).toBeGreaterThan(outline + 1000);

  await drag(page, [460, 250], [760, 250]);
  await expect.poll(() => painted(page, 420, 220, 80, 60)).toBe(0);
  await expect.poll(() => painted(page, 720, 220, 80, 60)).toBeGreaterThan(1000);

  await panel.getByRole('button', { name: 'Delete' }).click();
  await expect(summary(page)).toContainText('Shapes on the board: 0.');
  expect(errors).toEqual([]);
});

test('pans and zooms, and offers the way back', async ({ page }) => {
  const errors = watch(page);
  await open(page);
  await page.keyboard.press('r');
  await drag(page, [400, 200], [520, 300]);
  // This notice comes after the first save, and must not cover the way back.
  await expect(page.getByText('Your boards are kept in this browser')).toBeVisible({ timeout: 20_000 });
  await canvas(page).hover();
  await page.mouse.wheel(4000, 0);
  await page.getByRole('button', { name: 'Scroll back to content' }).click();
  await expect.poll(() => painted(page, 0, 0, 1200, 600)).toBeGreaterThan(100);

  await page.keyboard.press('ControlOrMeta+Equal');
  await expect(page.getByRole('button', { name: 'Zoom 120%, reset to 100%' })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+0');
  await expect(page.getByRole('button', { name: 'Zoom 100%, reset to 100%' })).toBeVisible();
  expect(errors).toEqual([]);
});

/** A point on the board, in page coordinates. */
async function on(page: Page, x: number, y: number): Promise<[number, number]> {
  const box = (await canvas(page).boundingBox())!;
  return [box.x + x, box.y + y];
}
const field = (page: Page) => page.getByRole('textbox', { name: 'Text', exact: true });

test('labels shapes, joins them with a labelled arrow and moves them together', async ({ page }) => {
  const errors = watch(page);
  await open(page);
  await page.keyboard.press('r');
  await drag(page, [300, 200], [440, 280]);
  // A capital starts the label of the shape just drawn.
  await page.keyboard.press('Shift+C');
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveAttribute('maxlength', '10000');
  await page.keyboard.type('lient');
  await expect(field(page)).toHaveValue('Client');
  await page.keyboard.press('Escape');
  await expect(field(page)).toHaveCount(0);

  await page.keyboard.press('r');
  await drag(page, [640, 200], [780, 280]);
  await page.mouse.dblclick(...(await on(page, 710, 240)));
  await page.keyboard.type('Service');
  await page.keyboard.press('ControlOrMeta+Enter');

  await page.keyboard.press('a');
  await drag(page, [438, 240], [642, 240]);
  await page.keyboard.press('Enter');
  await page.keyboard.type('HTTPS');
  await page.keyboard.press('Escape');
  await expect(summary(page)).toContainText('Shapes on the board: 3.');
  // The arrow runs between the boxes, broken in the middle by its label.
  await expect.poll(() => painted(page, 460, 232, 40, 16)).toBeGreaterThan(10);

  // Moving a box takes its label and the arrow's end along.
  await page.keyboard.press('Escape');
  await drag(page, [710, 200], [710, 400]);
  await expect.poll(() => painted(page, 660, 420, 100, 40)).toBeGreaterThan(50);
  await expect.poll(() => painted(page, 600, 232, 30, 16)).toBe(0);

  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => painted(page, 660, 420, 100, 40)).toBe(0);
  expect(errors).toEqual([]);
});

test('writes text on empty canvas, and follows it through zooming', async ({ page }) => {
  const errors = watch(page);
  await open(page);
  await page.mouse.dblclick(...(await on(page, 500, 300)));
  await page.keyboard.type('first line');
  await page.keyboard.press('Enter');
  await page.keyboard.type('second');
  const before = (await field(page).boundingBox())!;
  await canvas(page).hover({ position: { x: 100, y: 100 } });
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await expect.poll(async () => (await field(page).boundingBox())!.width).toBeGreaterThan(before.width);
  // Clicking elsewhere keeps what was typed.
  await page.mouse.click(...(await on(page, 900, 500)));
  await expect(field(page)).toHaveCount(0);
  await expect(summary(page)).toContainText('Shapes on the board: 1.');
  expect(errors).toEqual([]);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the controls have no detectable accessibility violations (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await open(page);
    await page.keyboard.press('r');
    await drag(page, [400, 200], [520, 300]);
    await page.getByRole('button', { name: 'More colours' }).first().click();
    await page.keyboard.press('a');
    await drag(page, [560, 250], [760, 250]);
    await page.keyboard.press('Enter');
    await expect(field(page)).toBeFocused();
    await settled(page);
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  });
}
