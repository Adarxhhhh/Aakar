import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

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

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the controls have no detectable accessibility violations (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await open(page);
    await page.keyboard.press('r');
    await drag(page, [400, 200], [520, 300]);
    await page.getByRole('button', { name: 'More colours' }).first().click();
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  });
}
