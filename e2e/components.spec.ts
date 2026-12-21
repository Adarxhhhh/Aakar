/** Milestone M4 in real browsers: the component library, inspectors, templates, calculator and palette. */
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
const count = (page: Page, n: number) =>
  expect(page.getByTestId('board-summary')).toContainText(`Shapes on the board: ${n}.`);
const saved = (page: Page) => expect(page.getByTestId('save-status')).toContainText('Saved');
const library = (page: Page) => page.getByRole('complementary', { name: 'Components', exact: true });
const find = (page: Page) => page.getByRole('searchbox', { name: 'Find a component' });
const details = (page: Page, name: string) => page.getByRole('complementary', { name: `Details of ${name}` });

async function open(page: Page) {
  await page.goto('/');
  await expect(canvas(page)).toBeVisible();
  // The library is a wheel over the board, shut until it is asked for.
  await expect(library(page)).toBeHidden();
  await page.getByRole('button', { name: 'Components', exact: true }).click();
  await expect(library(page)).toBeVisible();
}

interface Stored {
  type: string;
  customData?: { sd?: Record<string, unknown> };
  text?: string;
  strokeStyle?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  startBinding?: object | null;
  endBinding?: object | null;
}

/** The board as a file, which is what has to carry the meaning. */
async function exported(page: Page) {
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export this board' }).click();
  const bytes = readFileSync(await (await waiting).path());
  const file = JSON.parse(bytes.toString('utf8')) as { elements: Stored[] };
  return { bytes, elements: file.elements };
}

const meanings = (elements: readonly Stored[]) =>
  elements.flatMap((element) => (element.customData?.sd ? [element.customData.sd] : []));

async function accessible(page: Page) {
  await settled(page);
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
}

test('draws every kind, and keeps what each is through a file', async ({ page, browser }) => {
  test.slow();
  const seen = watch(page);
  await open(page);

  const rows = library(page).locator('button[id^="component-"]');
  const kinds = await rows.evaluateAll((all) => all.map((one) => one.id.replace('component-', '')));
  expect(kinds.length).toBeGreaterThan(45);
  // Only a few capsules show on the wheel at once, so each is pressed where it sits rather than turned to.
  for (let i = 0; i < kinds.length; i++)
    await rows.nth(i).evaluate((capsule) => (capsule as HTMLElement).click());
  await saved(page);

  const file = await exported(page);
  expect(meanings(file.elements).map((sd) => sd.kind)).toEqual(kinds);

  // A browser that has never seen this board.
  const elsewhere = await browser.newContext();
  const other = await elsewhere.newPage();
  const there = watch(other);
  await open(other);
  await other.getByRole('button', { name: 'Boards', exact: true }).click();
  await other
    .getByLabel('Choose a file to import')
    .setInputFiles({ name: 'all.aakar', mimeType: 'application/octet-stream', buffer: file.bytes });
  await expect(other.getByTestId('board-summary')).not.toContainText('Shapes on the board: 0.');
  expect(meanings((await exported(other)).elements)).toEqual(meanings(file.elements));
  await elsewhere.close();

  expect([...seen.hosts]).toEqual([ORIGIN]);
  expect([...seen.errors, ...there.errors]).toEqual([]);
});

test('places by search and by dragging, and keeps what the inspector is told', async ({
  page,
  browserName,
}) => {
  // Playwright's WebKit for Windows has no drag and drop (WebKit bug 276245), and no Safari ships there.
  const canDrag = !(browserName === 'webkit' && process.platform === 'win32');
  const seen = watch(page);
  await open(page);

  // The slash key leads to the search, and a technology's name places what runs it.
  await page.keyboard.press('/');
  await expect(find(page)).toBeFocused();
  await find(page).fill('kafka');
  await find(page).press('Enter');
  await count(page, 1);
  await find(page).press('Escape');

  await find(page).fill('sql');
  const database = library(page).locator('#component-db_sql');
  if (canDrag) await database.dragTo(canvas(page), { targetPosition: { x: 420, y: 140 } });
  else await database.click();
  await count(page, 2);

  const panel = details(page, 'SQL database');
  await panel.getByRole('textbox', { name: 'Shards' }).fill('4');
  await panel.getByRole('textbox', { name: 'Shards' }).press('Enter');
  await panel.getByRole('button', { name: 'Raise Replicas' }).click();
  await panel.getByRole('combobox', { name: 'Role' }).selectOption('primary');
  await panel.getByRole('textbox', { name: 'Notes' }).fill('<img src=x onerror=alert(1)>');
  await panel.getByRole('textbox', { name: 'Notes' }).blur();
  await accessible(page);
  await saved(page);

  await page.reload();
  await count(page, 2);
  const file = await exported(page);
  const [first, second] = meanings(file.elements);
  expect(first).toMatchObject({ tech: 'Kafka' });
  expect(second).toEqual({
    kind: 'db_sql',
    shards: 4,
    replicas: 2,
    role: 'primary',
    notes: '<img src=x onerror=alert(1)>',
  });
  expect([...seen.hosts]).toEqual([ORIGIN]);
  expect(seen.errors).toEqual([]);
});

test('builds twenty joined components with the keyboard alone', async ({ page }) => {
  // Section 15.4, item 2. A person still has to time it.
  const seen = watch(page);
  await open(page);
  const parts = ['dns', 'cdn', 'load', 'gateway', 'rate', 'service', 'cache', 'sql', 'object', 'warehouse'];
  parts.push('stream', 'queue', 'worker', 'notif', 'auth', 'search', 'monitor', 'logging', 'mobile');

  await page.keyboard.press('/');
  await page.keyboard.type('web');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');

  const menu = page.getByRole('combobox', { name: 'Search components' });
  for (const [i, words] of parts.entries()) {
    // Along a row of five, then down, then back the other way.
    const next = i + 1;
    const way = next % 5 === 0 ? 'Down' : Math.floor(next / 5) % 2 ? 'Left' : 'Right';
    await page.keyboard.press(`ControlOrMeta+Arrow${way}`);
    await expect(menu).toBeFocused();
    await page.keyboard.type(words);
    await page.keyboard.press('Enter');
    await expect(menu).toBeHidden();
  }
  await count(page, 39);

  const { elements } = await exported(page);
  expect(meanings(elements).filter((sd) => sd.kind)).toHaveLength(20);
  const arrows = elements.filter((element) => element.type === 'arrow');
  expect(arrows.filter((arrow) => arrow.startBinding && arrow.endBinding)).toHaveLength(19);
  const shapes = elements.filter((element) => element.type === 'rectangle');
  const stacked = shapes.filter((a) =>
    shapes.some(
      (b) =>
        a !== b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height,
    ),
  );
  expect(stacked).toEqual([]);
  expect(seen.errors).toEqual([]);
});

test('says how a connection behaves, and numbers the flow', async ({ page }) => {
  const seen = watch(page);
  await open(page);
  const bounds = (await canvas(page).boundingBox())!;
  const at = (x: number, y: number) => [bounds.x + x, bounds.y + y] as const;
  await page.keyboard.press('a');
  await page.mouse.move(...at(360, 420));
  await page.mouse.down();
  await page.mouse.move(...at(600, 420), { steps: 5 });
  await page.mouse.up();

  const panel = details(page, 'Connection');
  await panel.getByRole('combobox', { name: 'Protocol' }).selectOption('gRPC');
  await panel.getByRole('button', { name: 'Does not (async)' }).click();
  await panel.getByRole('textbox', { name: 'Label' }).fill('publish');
  await panel.getByRole('textbox', { name: 'Label' }).press('Enter');
  await panel.getByRole('checkbox', { name: 'Number this flow' }).check();
  await accessible(page);
  await saved(page);

  const file = await exported(page);
  const arrow = file.elements.find((element) => element.type === 'arrow')!;
  expect(arrow.strokeStyle).toBe('dashed');
  expect(arrow.customData?.sd).toEqual({ protocol: 'gRPC', mode: 'async', seq: 1 });
  expect(file.elements.some((element) => element.text === 'publish')).toBe(true);
  expect(seen.errors).toEqual([]);
});

test('keeps the sums with the board and puts them on it', async ({ page }) => {
  const seen = watch(page);
  await open(page);
  await page.getByRole('button', { name: 'Calculator' }).click();
  const sums = page.getByRole('complementary', { name: 'Back of the envelope' });
  await sums.getByRole('textbox', { name: 'Daily active users' }).fill('10m');
  await sums.getByRole('textbox', { name: 'Actions per user per day' }).fill('20');
  await sums.getByRole('textbox', { name: 'Read to write ratio' }).fill('100:1');
  await sums.getByRole('textbox', { name: 'Average payload (bytes)' }).fill('1k');
  await accessible(page);
  await sums.getByRole('button', { name: 'Insert on board' }).click();
  await count(page, 1);
  await saved(page);

  await page.reload();
  await page.getByRole('button', { name: 'Calculator' }).click();
  await expect(sums.getByRole('textbox', { name: 'Daily active users' })).toHaveValue('10000000');
  const [box] = meanings((await exported(page)).elements);
  expect(box).toEqual({ kind: 'capacity_box' });
  expect(seen.errors).toEqual([]);
});

test('finds things from anywhere with the command palette', async ({ page }) => {
  const seen = watch(page);
  await open(page);
  await page.keyboard.press('ControlOrMeta+k');
  const commands = page.getByRole('dialog', { name: 'Commands' });
  const search = commands.getByRole('combobox', { name: 'Search for anything' });
  await expect(search).toBeFocused();
  await accessible(page);
  await search.fill('add redis');
  await search.press('Enter');
  await expect(commands).toBeHidden();
  await count(page, 1);

  // What was chosen last leads the list.
  await page.keyboard.press('ControlOrMeta+k');
  await expect(commands.getByRole('option').first()).toHaveText(/Add Redis/);
  await page.keyboard.press('Escape');
  await expect(commands).toBeHidden();

  await page.keyboard.press('ControlOrMeta+b');
  await expect(library(page)).toBeHidden();
  await page.reload();
  await expect(canvas(page)).toBeVisible();
  await expect(library(page)).toBeHidden();
  await page.getByRole('button', { name: 'Components', exact: true }).click();
  await expect(library(page)).toBeVisible();
  expect(seen.errors).toEqual([]);
});

test('inserts a template and saves a selection as another', async ({ page }) => {
  const seen = watch(page);
  await open(page);
  await library(page).getByText('Templates', { exact: true }).click();
  await library(page).getByRole('button', { name: 'Cache-aside read path' }).click();
  await expect(page.getByTestId('board-summary')).not.toContainText('Shapes on the board: 0.');
  const placed = (await exported(page)).elements.length;

  await library(page).getByRole('button', { name: 'Save selection as template' }).click();
  await library(page).getByRole('textbox', { name: 'Template name' }).fill('Mine');
  await library(page).getByRole('textbox', { name: 'Template name' }).press('Enter');
  const mine = library(page).getByRole('button', { name: 'Mine', exact: true });
  await expect(mine).toBeVisible();
  await accessible(page);

  await page.reload();
  await page.getByRole('button', { name: 'Components', exact: true }).click();
  await library(page).getByText('Templates', { exact: true }).click();
  await mine.click();
  await saved(page);
  expect((await exported(page)).elements).toHaveLength(placed * 2);

  await library(page).getByRole('button', { name: 'Remove template Mine' }).click();
  await library(page).getByRole('button', { name: 'Really remove template Mine' }).click();
  await expect(mine).toHaveCount(0);
  expect(seen.errors).toEqual([]);
});

test('has readable panels in the dark', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await open(page);
  await find(page).fill('cache');
  await find(page).press('Enter');
  await expect(details(page, 'Cache')).toBeVisible();
  await page.getByRole('button', { name: 'Calculator' }).click();
  await accessible(page);
});
