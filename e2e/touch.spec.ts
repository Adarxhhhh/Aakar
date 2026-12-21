/** Two fingers on a touch screen pan and zoom the board and draw nothing (section 13.7). */
import { expect, test, type Page } from '@playwright/test';

const canvas = (page: Page) => page.getByRole('img', { name: 'Drawing canvas' });
const zoom = (page: Page) => page.getByRole('button', { name: /^Zoom \d+%, reset/ });

/** One touch event, made by the page, since the engines differ in how far they can fake a touch screen. */
async function touch(page: Page, type: 'down' | 'move' | 'up', id: number, x: number, y: number) {
  await canvas(page).evaluate(
    (element, args) => {
      const { type, id, x, y } = args;
      element.dispatchEvent(
        new PointerEvent(`pointer${type}`, {
          pointerId: id,
          pointerType: 'touch',
          isPrimary: id === 1,
          clientX: x,
          clientY: y,
          button: type === 'move' ? -1 : 0,
          buttons: type === 'up' ? 0 : 1,
          bubbles: true,
          cancelable: true,
        }),
      );
    },
    { type, id, x, y },
  );
}

const percent = async (page: Page) => Number(/(\d+)%/.exec((await zoom(page).textContent()) ?? '')![1]);

test('two fingers zoom the board in and out and draw nothing, and one finger draws again after', async ({
  page,
}) => {
  await page.goto('/');
  await expect(canvas(page)).toBeVisible();
  const box = (await canvas(page).boundingBox())!;
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
  // A drawing tool is chosen, so that a finger would leave a mark if it were not for the second.
  await page.keyboard.press('r');
  const before = await percent(page);

  await touch(page, 'down', 1, cx - 50, cy);
  await touch(page, 'down', 2, cx + 50, cy);
  for (let step = 1; step <= 5; step += 1) await touch(page, 'move', 2, cx + 50 + step * 30, cy);
  await expect.poll(() => percent(page)).toBeGreaterThan(before * 1.5);
  const zoomed = await percent(page);

  for (let step = 1; step <= 5; step += 1) await touch(page, 'move', 2, cx + 200 - step * 30, cy);
  await expect.poll(() => percent(page)).toBeLessThan(zoomed);

  await touch(page, 'up', 2, cx + 50, cy);
  // The finger left down is not a new press.
  await touch(page, 'move', 1, cx + 120, cy + 90);
  await touch(page, 'up', 1, cx + 120, cy + 90);
  await expect(page.getByTestId('board-summary')).toContainText('Shapes on the board: 0.');

  // One finger afterwards draws, as before.
  await touch(page, 'down', 3, cx - 60, cy - 40);
  await touch(page, 'move', 3, cx + 60, cy + 40);
  await touch(page, 'up', 3, cx + 60, cy + 40);
  await expect(page.getByTestId('board-summary')).toContainText('Shapes on the board: 1.');
});
