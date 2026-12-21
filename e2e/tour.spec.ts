/** The first run (section 13.9): a tour of five stops over a sample board with feedback written by hand. */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { settled } from './settle';

// Everything else starts as someone who has seen the tour; this starts from nothing.
test.use({ storageState: { cookies: [], origins: [] } });

const canvas = (page: Page) => page.getByRole('img', { name: 'Drawing canvas' });
const card = (page: Page) => page.locator('section[aria-labelledby="tour-title"]');

async function accessible(page: Page) {
  await settled(page);
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
}

test('offers the tour once, and a skip is remembered', async ({ page }) => {
  await page.goto('/');
  await expect(canvas(page)).toBeVisible();
  const offer = page.getByRole('region', { name: 'Welcome' });
  await expect(offer).toBeVisible();
  // The board is still usable: the offer does not take the keyboard.
  await expect(offer.getByRole('heading')).not.toBeFocused();
  await accessible(page);
  await offer.getByRole('button', { name: 'No thanks, skip' }).click();
  await expect(offer).toBeHidden();
  await page.reload();
  await expect(canvas(page)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Welcome' })).toHaveCount(0);
});

test('Escape skips the offer', async ({ page }) => {
  await page.goto('/');
  const offer = page.getByRole('region', { name: 'Welcome' });
  await offer.getByRole('button', { name: 'Show me around' }).focus();
  await page.keyboard.press('Escape');
  await expect(offer).toBeHidden();
});

test('walks five stops over a sample board, with feedback marked as written by hand', async ({ page }) => {
  test.slow();
  await page.goto('/');
  await expect(canvas(page)).toBeVisible();
  await card(page).getByRole('button', { name: 'Show me around', exact: true }).focus();
  await page.keyboard.press('Enter');

  // The sample is a board of its own, for the built-in problem Bitly.
  await expect(page.getByRole('textbox', { name: 'Board name' })).toHaveValue('Sample: a link shortener');
  await expect(page.getByText('Step 1 of 5')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'The starting point' })).toBeFocused();
  await expect(page.getByTestId('board-summary')).not.toContainText('Shapes on the board: 0.');
  await accessible(page);

  await card(page).getByRole('button', { name: 'Show the card', exact: true }).click();
  // The card is the problem's own: what it is, what to ask the interviewer and the scale, not an empty form.
  const notes = page.getByRole('complementary', { name: 'Interview notes' });
  await expect(notes.getByText(/turns a long web address into a short one/)).toBeVisible();
  await expect(notes.getByRole('heading', { name: 'Worth asking the interviewer' })).toBeVisible();
  await expect(notes.getByRole('heading', { name: 'Scale', exact: true })).toBeVisible();
  await expect(notes.getByText('Nothing written yet.')).toHaveCount(0);
  await expect(card(page).getByRole('button', { name: 'Next', exact: true })).toBeVisible();
  await card(page).getByRole('button', { name: 'Next', exact: true }).click();

  await expect(page.getByText('Step 2 of 5')).toBeVisible();
  await card(page).getByRole('button', { name: 'Open the components', exact: true }).click();
  await expect(page.getByRole('complementary', { name: 'Components', exact: true })).toBeVisible();
  await card(page).getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('Step 3 of 5')).toBeVisible();
  await card(page).getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByText('Step 2 of 5')).toBeVisible();
  await card(page).getByRole('button', { name: 'Next', exact: true }).click();
  await card(page).getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('Step 4 of 5')).toBeVisible();
  await card(page).getByRole('button', { name: 'Next', exact: true }).click();

  await expect(page.getByText('Step 5 of 5')).toBeVisible();
  await card(page).getByRole('button', { name: 'See the sample feedback', exact: true }).click();
  await expect(page.getByText('Sample feedback, not AI-generated.', { exact: false })).toBeVisible();
  await expect(page.getByText(/out of 100/)).toBeVisible();
  await accessible(page);
  await card(page).getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByText('Step 5 of 5')).toHaveCount(0);

  // It is not offered again.
  await page.reload();
  await expect(canvas(page)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Welcome' })).toHaveCount(0);
});

test('is there again from Settings, and the sample is only made when asked', async ({ page }) => {
  await page.goto('/');
  await card(page).getByRole('button', { name: 'No thanks, skip', exact: true }).click();
  await page.getByRole('button', { name: 'Boards', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Your boards' }).getByRole('listitem')).toHaveCount(1);
  await page.getByRole('button', { name: 'Back to the board' }).click();

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Show technical options').check();
  await page.getByRole('button', { name: 'Show the tour again' }).click();
  await expect(page.getByText('Step 1 of 5')).toBeVisible();
  await card(page).getByRole('button', { name: 'No thanks, skip', exact: true }).click();
  await page.getByRole('button', { name: 'Boards', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Your boards' }).getByRole('listitem')).toHaveCount(2);
});
