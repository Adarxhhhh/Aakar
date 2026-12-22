/** Milestone M5a in real browsers: the New board dialog, the steps, the clock, the notes and deep dives. */
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { settled } from './settle';

const ORIGIN = 'http://127.0.0.1:4173';

function watch(page: Page) {
  const errors: string[] = [];
  const hosts = new Set<string>();
  page.on('console', (m) => {
    if (m.type() === 'error' || /content.security.policy/i.test(m.text())) errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (r.url().startsWith('http')) hosts.add(new URL(r.url()).origin);
  });
  return { errors, hosts };
}

const canvas = (page: Page) => page.getByRole('img', { name: 'Drawing canvas' });
const count = (page: Page, shapes: number, selected?: number) =>
  expect(page.getByTestId('board-summary')).toContainText(
    `Shapes on the board: ${shapes}.${selected === undefined ? '' : ` Selected: ${selected}.`}`,
  );
const saved = (page: Page) => expect(page.getByTestId('save-status')).toContainText('Saved');
const panel = (page: Page) => page.getByRole('complementary', { name: 'Interview notes' });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const chip = (page: Page, short: string) =>
  page.getByRole('navigation', { name: 'Interview steps' }).getByRole('button', { name: new RegExp(short) });
const axe = async (page: Page) => {
  await settled(page);
  return new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
};

interface Saved {
  board: {
    title: string;
    level: string;
    frameworkId: string;
    activeStepId: string;
    doneSteps?: string[];
    timer: { durationMin?: number | null };
    problem: { id?: string };
  };
  notes: {
    requirements?: { functional: string[] };
    deep_dives?: { topics: { title: string; frameId?: string }[] };
  };
  elements: { id: string; type: string; name?: string; customData?: { stepId?: string } }[];
}

async function exported(page: Page): Promise<Saved> {
  await button(page, 'Export').click();
  const waiting = page.waitForEvent('download');
  await button(page, 'Export this board').click();
  return JSON.parse(readFileSync(await (await waiting).path(), 'utf8')) as Saved;
}

async function open(page: Page) {
  await page.goto('/');
  await expect(canvas(page)).toBeVisible();
}

async function newBoard(page: Page) {
  await button(page, 'Boards').click();
  await button(page, 'New board').click();
  return page.getByRole('dialog', { name: 'New board' });
}

async function box(page: Page, x: number, y: number) {
  // The shortcut is the board's, not that of a field still being typed in.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('r');
  const at = (await canvas(page).boundingBox())!;
  await page.mouse.move(at.x + x, at.y + y);
  await page.mouse.down();
  await page.mouse.move(at.x + x + 90, at.y + y + 60, { steps: 4 });
  await page.mouse.up();
}

test('starts a practice session from a problem and keeps its steps and notes', async ({ page }) => {
  test.slow();
  const seen = watch(page);
  await open(page);

  // A near miss is put right, and Enter starts.
  const dialog = await newBoard(page);
  await dialog.getByRole('textbox', { name: 'Problem', exact: true }).fill('url shortner');
  await dialog.getByRole('button', { name: 'Did you mean Bitly?' }).click();
  await expect(dialog.getByRole('region', { name: 'Starting point' })).toContainText('Built in');
  expect((await axe(page)).violations).toEqual([]);
  await dialog.getByRole('textbox', { name: 'Problem', exact: true }).press('Enter');

  await expect(dialog).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Board name' })).toHaveValue('Bitly');
  await expect(panel(page).getByRole('tab', { name: 'Problem' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('timer', { name: 'Time left' })).toHaveText('45:00');
  await expect(chip(page, 'Reqs')).toHaveAttribute('aria-current', 'step');

  // Notes: Enter adds a line, Tab indents it, and Tab on an empty one moves on.
  await panel(page).getByRole('tab', { name: 'Notes' }).click();
  const first = panel(page).getByRole('textbox', { name: 'Functional requirements 1' });
  await first.fill('Shorten a link');
  await first.press('Enter');
  const second = panel(page).getByRole('textbox', { name: 'Functional requirements 2' });
  await expect(second).toBeFocused();
  await second.fill('Follow it');
  await second.press('Tab');
  await expect(second).toBeFocused();
  await second.press('Alt+ArrowUp');
  await expect(first).toHaveValue('Follow it');

  // What is drawn now belongs to this step, and what is drawn later to that one.
  await box(page, 300, 200);
  await page.keyboard.press('Alt+5');
  await expect(chip(page, 'HLD')).toHaveAttribute('aria-current', 'step');
  await box(page, 300, 320);
  await count(page, 2);

  await button(page, 'Start timer').click();
  await expect(page.getByRole('timer', { name: 'Time left' })).not.toHaveText('45:00', { timeout: 4000 });
  await button(page, 'Pause timer').click();

  // Reset clears at once and offers a few seconds to take it back; Undo puts the time back.
  const left = page.getByRole('timer', { name: 'Time left' });
  const was = await left.textContent();
  await button(page, 'Reset timer').click();
  await expect(left).toHaveText('45:00');
  await expect(page.getByText('Step times cleared.')).toBeVisible();
  await button(page, 'Undo reset').click();
  await expect(left).toHaveText(was!);
  await button(page, 'Reset timer').click();
  await expect(left).toHaveText('45:00');
  await expect(button(page, 'Reset timer')).toBeDisabled();

  // With a shape selected the panel is showing its style; the notes are a click away.
  await panel(page).getByRole('tab', { name: 'Notes' }).click();
  await panel(page).getByRole('checkbox', { name: 'Mark this step done' }).check();
  await expect(chip(page, 'HLD')).toContainText('Done');

  // Alt and a click selects what was drawn in a step.
  await chip(page, 'Reqs').click({ modifiers: ['Alt'] });
  await count(page, 2, 1);
  await expect(page.getByRole('combobox', { name: 'Step' }).last()).toHaveValue('requirements');

  await button(page, 'Step colours').click();
  await expect(page.getByRole('list', { name: 'Step colours' })).toContainText('Deep dives');
  expect((await axe(page)).violations).toEqual([]);

  await saved(page);
  await page.reload();
  await count(page, 2);
  await expect(chip(page, 'HLD')).toHaveAttribute('aria-current', 'step');
  await expect(chip(page, 'HLD')).toContainText('Done');
  await panel(page).getByRole('tab', { name: 'Notes' }).click();

  const file = await exported(page);
  expect(file.board).toMatchObject({
    title: 'Bitly',
    level: 'senior',
    frameworkId: 'standard-v1',
    activeStepId: 'high_level_design',
    doneSteps: ['high_level_design'],
    problem: { id: 'bitly' },
  });
  expect(file.board.timer.durationMin).toBe(45);
  expect(file.notes.requirements?.functional).toEqual(['  Follow it', 'Shorten a link']);
  expect(file.elements.map((element) => element.customData?.stepId)).toEqual([
    'requirements',
    'high_level_design',
  ]);
  expect([...seen.hosts]).toEqual([ORIGIN]);
  expect(seen.errors).toEqual([]);
});

test('makes a frame for each deep dive, and tags what is drawn inside', async ({ page }) => {
  const seen = watch(page);
  await open(page);
  await button(page, 'Interview notes').click();
  await page.keyboard.press('Alt+6');
  await panel(page).getByRole('textbox', { name: 'Topic', exact: true }).fill('Caching');
  await button(page, 'New deep dive').click();
  await count(page, 1);
  await expect(panel(page).getByRole('textbox', { name: 'Deep dives: Topic 1' })).toHaveValue('Caching');

  await saved(page);
  const file = await exported(page);
  const [frame] = file.elements;
  expect(frame).toMatchObject({ type: 'frame', name: 'Deep dive: Caching' });
  expect(frame!.customData).toEqual({ stepId: 'deep_dives' });
  expect(file.notes.deep_dives?.topics).toEqual([{ title: 'Caching', frameId: frame!.id }]);
  expect(seen.errors).toEqual([]);
});

test('hides the help in a mock interview, whose clock starts at once', async ({ page }) => {
  await open(page);
  const dialog = await newBoard(page);
  await dialog.getByRole('textbox', { name: 'Problem', exact: true }).fill('A queue for print jobs');
  await dialog.getByRole('combobox', { name: 'Mode' }).selectOption('mock');
  await dialog.getByRole('combobox', { name: 'Framework' }).selectOption('radio');
  await dialog.getByRole('button', { name: 'Start' }).click();

  await expect(button(page, 'Pause timer')).toBeVisible();
  await panel(page).getByRole('tab', { name: 'Notes' }).click();
  await expect(panel(page).getByText('What good looks like')).toHaveCount(0);
  await expect(panel(page).getByRole('group', { name: 'Requirements notes' })).toBeVisible();
  expect((await axe(page)).violations).toEqual([]);
});

test('offers the problems on the home screen and in the command list', async ({ page }) => {
  await open(page);
  await button(page, 'Boards').click();
  await page.getByRole('list', { name: 'Built-in problems' }).getByRole('button').first().click();
  await expect(page.getByRole('dialog', { name: 'New board' })).toBeVisible();
  await page.keyboard.press('Escape');
  await button(page, 'Back to the board').click();

  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('url shortener');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New board' });
  await expect(dialog.getByRole('textbox', { name: 'Problem', exact: true })).toHaveValue('Bitly');
});

test('fits a narrow screen, with the notes along the foot', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await open(page);
  await button(page, 'Interview notes').click();
  const box = (await panel(page).boundingBox())!;
  expect(box.width).toBeGreaterThan(380);
  expect(box.y).toBeGreaterThan(300);
  await page.getByRole('combobox', { name: 'Step', exact: true }).selectOption('api');
  await expect(panel(page).getByRole('heading', { name: 'API' })).toBeVisible();
  expect((await axe(page)).violations).toEqual([]);
});

test('shows a starting point within a second of a name being typed', async ({ page }) => {
  await open(page);
  const dialog = await newBoard(page);
  const name = dialog.getByRole('textbox', { name: 'Problem', exact: true });
  const card = dialog.getByRole('region', { name: 'Starting point' });
  const list = dialog.getByRole('list', { name: 'Built-in problems' });
  await expect(list.getByRole('button')).toHaveCount(52);

  await name.fill('rate limiter');
  await expect(card).toContainText('protects an API', { timeout: 1000 });

  await name.fill('online');
  await expect(list.getByRole('button')).toContainText(['Online Auction', 'Online Chess']);

  // A name of the user's own gets the same card, with a prompt in each empty field.
  await name.fill('Parking garage');
  await expect(card.getByPlaceholder('In a sentence, what is this product?')).toBeVisible({ timeout: 1000 });
  await expect(dialog.getByText('Closest:')).toBeVisible();
  await expect(list).toBeHidden();
  await expect(card.getByPlaceholder('In a sentence, what is this product?')).toBeInViewport();
});

test('searches the problems on the home screen without touching the boards', async ({ page }) => {
  await open(page);
  await button(page, 'Boards').click();
  const list = page.getByRole('list', { name: 'Built-in problems' });
  await expect(list.getByRole('button')).toHaveCount(52);
  await page.getByRole('searchbox', { name: 'Search problems' }).fill('chess');
  await expect(list.getByRole('button')).toHaveCount(1);
  await expect(page.getByRole('list', { name: 'Your boards' }).getByRole('listitem')).toHaveCount(1);
  expect((await axe(page)).violations).toEqual([]);
});
