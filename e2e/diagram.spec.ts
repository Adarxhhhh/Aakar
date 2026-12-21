/** Milestone M2b in real browsers: menus, the clipboard, pictures, frames and quick connect. */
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
const count = (page: Page, n: number) =>
  expect(page.getByTestId('board-summary')).toContainText(`Shapes on the board: ${n}.`);

async function open(page: Page) {
  await page.goto('/');
  await expect(canvas(page)).toBeVisible();
}

/** A point on the board, in page coordinates. */
async function on(page: Page, x: number, y: number): Promise<[number, number]> {
  const box = (await canvas(page).boundingBox())!;
  return [box.x + x, box.y + y];
}

async function drag(page: Page, from: [number, number], to: [number, number]) {
  await page.mouse.move(...(await on(page, ...from)));
  await page.mouse.down();
  await page.mouse.move(...(await on(page, ...to)), { steps: 5 });
  await page.mouse.up();
}

async function box(page: Page, x: number, y: number) {
  await page.keyboard.press('r');
  await drag(page, [x, y], [x + 120, y + 80]);
}

/** The colour the person sees at a point, filters and all. */
async function seen(page: Page, x: number, y: number): Promise<number[]> {
  const [px, py] = await on(page, x, y);
  const shot = await page.screenshot({
    clip: { x: px, y: py, width: 1, height: 1 },
    scale: 'css',
    caret: 'initial',
  });
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
  }, shot.toString('base64'));
}

const redPicture = async (page: Page) =>
  Buffer.from(
    await page.evaluate(() => {
      const picture = Object.assign(document.createElement('canvas'), { width: 80, height: 80 });
      const ctx = picture.getContext('2d')!;
      ctx.fillStyle = '#c02020';
      ctx.fillRect(0, 0, 80, 80);
      return picture.toDataURL('image/png').split(',')[1]!;
    }),
    'base64',
  );

test('pulls an arrow out of a shape and picks what it leads to', async ({ page }) => {
  const errors = watch(page);
  await open(page);
  await box(page, 300, 200);
  await page.mouse.move(...(await on(page, 360, 240)));
  // The dot to the right of the shape.
  await drag(page, [438, 240], [700, 240]);
  const menu = page.getByRole('dialog', { name: 'Add a component' });
  await expect(menu).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Search components' })).toBeFocused();
  await settled(page);
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
  expect(results.violations).toEqual([]);
  await page.keyboard.type('cach');
  await page.keyboard.press('Enter');
  await expect(menu).toHaveCount(0);
  await count(page, 3);
  await page.keyboard.press('ControlOrMeta+z');
  await count(page, 1);
  expect(errors).toEqual([]);
});

test('copies and pastes with the keyboard and the menu, and groups from the menu', async ({ page }) => {
  const errors = watch(page);
  await open(page);
  await box(page, 300, 200);
  await page.keyboard.press('ControlOrMeta+c');
  await page.mouse.move(...(await on(page, 700, 400)));
  await page.keyboard.press('ControlOrMeta+v');
  await count(page, 2);

  await page.keyboard.press('ControlOrMeta+a');
  await page.mouse.click(...(await on(page, 300, 240)), { button: 'right' });
  const menu = page.getByRole('menu', { name: 'Actions' });
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await settled(page);
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
  expect(results.violations).toEqual([]);
  await menu.getByRole('menuitem', { name: 'Group' }).click();
  await expect(menu).toHaveCount(0);

  await page.keyboard.press('Escape');
  await page.mouse.click(...(await on(page, 300, 240)));
  await expect(page.getByTestId('board-summary')).toContainText('Selected: 2.');

  await page.keyboard.press('Shift+F10');
  await expect(menu).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);

  await page.keyboard.press('ControlOrMeta+x');
  await count(page, 0);
  await page.keyboard.press('ControlOrMeta+v');
  await count(page, 2);

  // The menu fills the clipboard the same way the keyboard does.
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Shift+F10');
  await menu.getByRole('menuitem', { name: 'Cut' }).click();
  await count(page, 0);
  await page.keyboard.press('ControlOrMeta+v');
  await count(page, 2);
  expect(errors).toEqual([]);
});

test('sets a link, and refuses a script address', async ({ page }) => {
  const errors = watch(page);
  await open(page);
  await box(page, 300, 200);
  await page.mouse.click(...(await on(page, 300, 240)), { button: 'right' });
  await page.getByRole('menuitem', { name: 'Link' }).click();
  const field = page.getByRole('textbox', { name: 'Web or mail address' });
  await field.fill('javascript:alert(1)');
  await field.press('Enter');
  await expect(page.getByRole('alert')).toBeVisible();
  await field.fill('https://example.com/design');
  await field.press('Enter');
  const link = page.getByRole('link', { name: 'https://example.com/design' });
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  expect(errors).toEqual([]);
});

test('adds pictures by picker and drop, keeps their colours in the dark, and refuses SVG', async ({
  page,
}) => {
  const errors = watch(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await open(page);
  const chooser = page.waitForEvent('filechooser');
  // The shortcuts are listened for a moment after the board first shows, so the key is pressed until it takes.
  await expect
    .poll(async () => {
      await page.keyboard.press('9');
      return Promise.race([
        chooser.then(() => true),
        new Promise((resolve) => setTimeout(resolve, 300, false)),
      ]);
    })
    .toBe(true);
  const red = await redPicture(page);
  await (await chooser).setFiles({ name: 'red.png', mimeType: 'image/png', buffer: red });
  await count(page, 1);
  const { width, height } = (await canvas(page).boundingBox())!;
  const middle = [Math.round(width / 2), Math.round(height / 2)] as const;
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
  // Shown in its own red, not inverted with the rest of the board.
  await expect
    .poll(async () => {
      const [r, g, b] = await seen(page, ...middle);
      return r! > 150 && g! < 70 && b! < 70;
    })
    .toBe(true);
  // WebKit takes a screenshot by adding a stylesheet, which the policy rightly refuses.
  errors.length = 0;

  await page.evaluate((base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const data = new DataTransfer();
    data.items.add(new File([bytes], 'again.png', { type: 'image/png' }));
    window.dispatchEvent(
      new DragEvent('drop', { dataTransfer: data, clientX: 300, clientY: 300, cancelable: true }),
    );
  }, red.toString('base64'));
  await count(page, 2);

  const again = page.waitForEvent('filechooser');
  // After a drop, the key may reach the page a moment late; it is pressed until the picker opens.
  await expect
    .poll(async () => {
      await page.keyboard.press('9');
      return Promise.race([
        again.then(() => true),
        new Promise((resolve) => setTimeout(resolve, 300, false)),
      ]);
    })
    .toBe(true);
  await (
    await again
  ).setFiles({
    name: 'x.png',
    mimeType: 'image/png',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'),
  });
  await expect(page.getByRole('alert')).toContainText('Only PNG, JPEG, WebP and GIF');
  await count(page, 2);
  expect(errors).toEqual([]);
});

test('frames shapes, moves them with the frame, and erases', async ({ page }) => {
  const errors = watch(page);
  await open(page);
  await box(page, 340, 220);
  await page.keyboard.press('f');
  await drag(page, [300, 180], [520, 340]);
  await count(page, 2);
  // Rename by double-clicking the name, and finish with Enter.
  await page.mouse.dblclick(...(await on(page, 315, 170)));
  await page.keyboard.type('Region');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Text', exact: true })).toHaveCount(0);

  await page.keyboard.press('e');
  await drag(page, [320, 260], [380, 260]);
  await count(page, 1);
  await page.keyboard.press('ControlOrMeta+z');
  await count(page, 2);

  await page.keyboard.press('k');
  await drag(page, [600, 300], [700, 340]);
  await count(page, 2);
  expect(errors).toEqual([]);
});
