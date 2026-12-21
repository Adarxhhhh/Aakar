/**
 * Section 17: with nothing set up and no network, each of the 52 problems can be drawn, noted, timed and
 * submitted, and the built-in check returns a scored, step-by-step result.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// The first check of a page loads the meaning model, which a busy machine can take a while over.
const FIRST_CHECK = 30_000;

const ORIGIN = 'http://127.0.0.1:4173';
const folder = 'apps/web/src/data/problems';
const problems = readdirSync(folder).map(
  (name) =>
    JSON.parse(readFileSync(`${folder}/${name}`, 'utf8')) as {
      title: string;
      brief: { keyActions: string[] };
    },
);
const GROUPS = 4;
const each = Math.ceil(problems.length / GROUPS);

const panel = (page: Page) => page.getByRole('complementary', { name: 'Interview notes' });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function practise(page: Page, { title, brief }: (typeof problems)[number]) {
  await button(page, 'Boards').click();
  await button(page, 'New board').click();
  const dialog = page.getByRole('dialog', { name: 'New board' });
  const name = dialog.getByRole('textbox', { name: 'Problem', exact: true });
  await name.fill(title);
  await name.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Board name' })).toHaveValue(title);
  await expect(page.getByTestId('board-summary')).toContainText('Shapes on the board: 0.');

  // Drawn.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('/');
  const find = page.getByRole('searchbox', { name: 'Find a component' });
  await expect(find).toBeFocused();
  await find.fill('service');
  await find.press('Enter');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('board-summary')).toContainText('Shapes on the board: 1.');

  // Noted.
  await panel(page).getByRole('tab', { name: 'Notes' }).click();
  await panel(page).getByRole('textbox', { name: 'Functional requirements 1' }).fill(brief.keyActions[0]!);

  // Timed.
  const clock = page.getByRole('timer', { name: 'Time left' });
  await expect(clock).toHaveText('45:00');
  await button(page, 'Start timer').click();
  await expect(clock).not.toHaveText('45:00', { timeout: 4000 });
  await button(page, 'Pause timer').click();

  // Submitted, and scored step by step against the problem's own list.
  await page.getByRole('button', { name: 'Submit for feedback' }).click();
  const ask = page.getByRole('dialog');
  // Steps with something in them start ticked; a board that is asked about every step is scored on all six.
  for (const box of await ask.getByRole('group', { name: 'Steps to evaluate' }).getByRole('checkbox').all()) {
    await box.check();
  }
  await ask.getByRole('button', { name: 'Get feedback' }).click();
  await expect(panel(page)).toContainText('Feedback ready', { timeout: FIRST_CHECK });
  await expect(panel(page).getByRole('region', { name: 'Overview' })).toContainText('out of 100');
  await expect(panel(page).locator('details[data-step]')).toHaveCount(6);
  await expect(panel(page)).not.toContainText('no list of expected parts');
  // The meaning model ran, from the files the service worker holds, with no network.
  await expect(panel(page)).not.toContainText('Meaning matching was not available');
}

test.describe.configure({ mode: 'parallel' });

test('has all 52 problems to practise', () => {
  expect(problems).toHaveLength(52);
});

for (let group = 0; group < GROUPS; group++) {
  const some = problems.slice(group * each, (group + 1) * each);
  test(`practises problems ${group * each + 1} to ${group * each + some.length} with no network`, async ({
    page,
    context,
    browserName,
  }) => {
    // As in the shell tests: only Chromium can be taken offline with its service worker still serving.
    test.skip(browserName !== 'chromium', 'offline emulation');
    test.setTimeout(240_000);
    const errors: string[] = [];
    const hosts = new Set<string>();
    page.on('console', (m) => {
      if (m.type() === 'error' || /content.security.policy/i.test(m.text())) errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => {
      if (r.url().startsWith('http')) hosts.add(new URL(r.url()).origin);
    });

    await page.goto('/');
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await expect(page.getByRole('img', { name: 'Drawing canvas' })).toBeVisible();
    await context.setOffline(true);

    for (const problem of some) await test.step(problem.title, () => practise(page, problem));

    expect(errors).toEqual([]);
    expect([...hosts]).toEqual([ORIGIN]);
  });
}
