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

/** A red square, 40 by 40. */
const RED = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAIAAAADnC86AAAAL0lEQVR4nO3NMQ0AAAgDsFmafzNIwQQJT5P+zbQvIhaLxWKxWCwWi8VisVgsFt9ZHd/c6jbFo8IAAAAASUVORK5CYII=',
  'base64',
);

const canvas = (page: Page) => page.getByRole('img', { name: 'Drawing canvas' });
const summary = (page: Page) => page.getByTestId('board-summary');
const shapes = (count: number) => `Shapes on the board: ${count}.`;

async function open(page: Page) {
  await page.goto('/');
  await expect(canvas(page)).toBeVisible();
}

async function drag(page: Page, from: [number, number], to: [number, number]) {
  const bounds = (await canvas(page).boundingBox())!;
  await page.mouse.move(bounds.x + from[0], bounds.y + from[1]);
  await page.mouse.down();
  await page.mouse.move(bounds.x + to[0], bounds.y + to[1], { steps: 4 });
  await page.mouse.up();
}

/** A box with words in it, which needs the bundled font wherever it is drawn. */
async function labelledBox(page: Page) {
  await page.keyboard.press('r');
  await drag(page, [300, 200], [500, 300]);
  await page.keyboard.type('Cache <&>');
  await page.keyboard.press('Escape');
  // The words belong to the box, and are not counted on their own.
  await expect(summary(page)).toContainText(shapes(1));
}

async function save(page: Page, choose?: () => Promise<unknown>) {
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await choose?.();
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save picture' }).click();
  const file = await waiting;
  return { name: file.suggestedFilename(), bytes: readFileSync(await file.path()) };
}

/** The size of a picture, and the colour of its top left corner and how much else is drawn. */
const look = (page: Page, bytes: Buffer, type: string) =>
  page.evaluate(
    async ([data, type]) => {
      const image = new Image();
      image.src = URL.createObjectURL(
        new Blob([Uint8Array.from(atob(data!), (c) => c.charCodeAt(0))], { type }),
      );
      await image.decode();
      const copy = document.createElement('canvas');
      copy.width = image.naturalWidth;
      copy.height = image.naturalHeight;
      const context = copy.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const { data: pixels } = context.getImageData(0, 0, copy.width, copy.height);
      const corner = [...pixels.slice(0, 4)];
      let marked = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (corner.some((value, channel) => Math.abs(pixels[i + channel]! - value) > 40)) marked++;
      }
      return { width: copy.width, height: copy.height, corner, marked };
    },
    [bytes.toString('base64'), type],
  );

test('saves a PNG that opens again as a board', async ({ page }) => {
  const errors = watch(page);
  await open(page);
  await labelledBox(page);
  const file = await save(page);
  expect(file.name).toBe('untitled-board.png');
  const picture = await look(page, file.bytes, 'image/png');
  // The box is 200 by 100, with room around it, at twice the size.
  expect(picture.width).toBeGreaterThan(480);
  expect(picture.width).toBeLessThan(540);
  expect(picture.corner).toEqual([255, 255, 255, 255]);
  expect(picture.marked).toBeGreaterThan(500);

  await page.getByRole('button', { name: 'Boards', exact: true }).click();
  await page
    .getByLabel('Choose a file to import')
    .setInputFiles({ name: file.name, mimeType: 'image/png', buffer: file.bytes });
  await expect(summary(page)).toContainText(shapes(1));
  await page.getByRole('button', { name: 'Boards', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Your boards' }).getByRole('listitem')).toHaveCount(2);

  // Dropped on the board it opens too, rather than being placed as a picture.
  await page.getByRole('button', { name: 'Back to the board' }).click();
  const transfer = await page.evaluateHandle((data) => {
    const items = new DataTransfer();
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    items.items.add(new File([bytes], 'again.png', { type: 'image/png' }));
    return items;
  }, file.bytes.toString('base64'));
  await canvas(page).dispatchEvent('drop', { dataTransfer: transfer });
  await page.getByRole('button', { name: 'Boards', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Your boards' }).getByRole('listitem')).toHaveCount(3);
  expect(errors).toEqual([]);
});

test('saves a dark, clear PNG at one time the size', async ({ page }) => {
  await open(page);
  await labelledBox(page);
  const file = await save(page, async () => {
    const dialog = page.getByRole('dialog', { name: 'Export' });
    await settled(page);
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(results.violations).toEqual([]);
    await dialog.getByLabel('Scale').selectOption('1');
    await dialog.getByLabel('With background').uncheck();
    await dialog.getByLabel('Dark colours').check();
  });
  const picture = await look(page, file.bytes, 'image/png');
  expect(picture.width).toBeLessThan(270);
  expect(picture.corner).toEqual([0, 0, 0, 0]);
});

test('saves an SVG that stands on its own', async ({ page }) => {
  const errors = watch(page);
  await open(page);
  await labelledBox(page);
  await page
    .getByLabel('Choose a picture')
    .setInputFiles({ name: 'red.png', mimeType: 'image/png', buffer: RED });
  await expect(summary(page)).toContainText(shapes(2));
  const file = await save(page, async () => {
    const dialog = page.getByRole('dialog', { name: 'Export' });
    await dialog.getByLabel('Format').selectOption('svg');
    await dialog.getByLabel('Only what is selected').uncheck();
  });
  expect(file.name).toBe('untitled-board.svg');
  const markup = file.bytes.toString('utf8');
  expect(markup).toContain('Cache &lt;&amp;&gt;');
  expect(markup).toContain('data:font/woff2;base64,');
  expect(markup).toContain('data:image/png;base64,');
  expect(markup).not.toMatch(/url\(["']?(?!data:|#)/);
  // Only well formed XML decodes as a picture.
  expect((await look(page, file.bytes, 'image/svg+xml')).marked).toBeGreaterThan(200);
  expect(errors).toEqual([]);
});

const keptNotice = (page: Page) => page.getByText('Your boards are kept in this browser');

test('copies pictures from the menu, or saves them where copying is refused', async ({
  page,
  context,
  browserName,
}) => {
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page);
  await labelledBox(page);
  // Said once, after the first save. Left to arrive late, it would take the place of the answer.
  await expect(keptNotice(page)).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Dismiss' }).click();
  for (const item of ['Copy as PNG', 'Copy as SVG']) {
    await canvas(page).click({ button: 'right', position: { x: 700, y: 450 } });
    await page.getByRole('menuitem', { name: item }).click();
    const notice = page.getByText(/^(Copied\.|Your browser would not copy it)/);
    // An SVG reads its fonts first, which can take a while on a busy machine.
    await expect(notice).toBeVisible({ timeout: 20_000 });
    if (browserName === 'chromium') {
      await expect(notice).toHaveText('Copied.');
      const held = await page.evaluate(async () => {
        const [first] = await navigator.clipboard.read();
        const type = first!.types[0]!;
        const blob = await first!.getType(type);
        return { type, start: (await blob.text()).slice(1, 4) };
      });
      expect(held).toEqual(
        item === 'Copy as PNG' ? { type: 'image/png', start: 'PNG' } : { type: 'text/plain', start: 'svg' },
      );
    }
    await page.getByRole('button', { name: 'Dismiss' }).click();
  }
});

test('exports one frame as a picture named after it', async ({ page }) => {
  await open(page);
  await labelledBox(page);
  await page.keyboard.press('r');
  await drag(page, [700, 200], [800, 280]);
  await page.keyboard.press('f');
  await drag(page, [270, 160], [540, 340]);
  await expect(summary(page)).toContainText(shapes(3));
  // The menu opens over this notice, and must be the one that takes the click.
  await expect(keptNotice(page)).toBeVisible({ timeout: 20_000 });
  const bounds = (await canvas(page).boundingBox())!;
  await page.mouse.click(bounds.x + 270, bounds.y + 250, { button: 'right' });
  const waiting = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Export frame as image' }).click();
  const file = await waiting;
  expect(file.suggestedFilename()).toMatch(/\.png$/);
  const picture = await look(page, readFileSync(await file.path()), 'image/png');
  // The frame is 270 wide; the box outside it is left out.
  expect(picture.width).toBeLessThan(680);
});
