/**
 * Milestone M9a in real browsers (section 10.11): the local model's routes, picker, download and fallbacks. No real model
 * is downloaded or run. A server of the person's own is a small fixture on this computer; the in-browser download is
 * held up, answered and refused by the test, so that what the page asks for, and when, can be seen.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import {
  add,
  button,
  checked,
  dialog,
  FIRST_CHECK,
  fixture,
  openPreflight,
  openWindow,
  overview,
  panel,
  start,
  useServer,
} from './localServer';
import { settled } from './settle';

const MODEL_HOSTS = ['huggingface.co', 'us.aws.cdn.hf.co', 'raw.githubusercontent.com'];

async function accessible(page: Page) {
  await settled(page);
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
}

function watch(page: Page) {
  const errors: string[] = [];
  const hosts = new Set<string>();
  page.on('console', (m) => {
    if (m.type() === 'error' || /content.security.policy/i.test(m.text())) errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (r.url().startsWith('http')) hosts.add(new URL(r.url()).host);
  });
  return { errors, hosts };
}

test('a server on this computer judges the design itself, without the built-in check', async ({ page }) => {
  test.slow();
  const server = await fixture();
  const seen = watch(page);
  try {
    await checked(page);
    await panel(page).getByRole('button', { name: 'Get written feedback with a local model' }).click();
    await expect(dialog(page)).toContainText(
      'Get written feedback on this device. Free, private, no account.',
    );
    await useServer(page, server);

    // Set up for the feedback it was opened for, and the feedback goes on at once.
    await expect(panel(page)).toContainText('Judged by fixture:1b on this device', {
      timeout: FIRST_CHECK,
    });
    await expect(panel(page)).toContainText('Feedback ready');
    // The model scored each criterion 3 of 4, and the app added them up: nothing of the built-in check is in it.
    await expect(overview(page)).toContainText('out of 100');
    const card = panel(page).locator('details[data-step="high_level_design"]');
    await card.locator('summary').first().click();
    await expect(card).toContainText('FIXTURE SUMMARY in warm words.');
    await expect(card).toContainText('FIXTURE WHY.');
    await expect(card).toContainText('FIXTURE QUESTION?');

    // The model's elements are real ones, so the suggestion can be shown on the board and pinned.
    await expect(card.getByRole('button', { name: 'Locate on board' }).first()).toBeVisible();
    await panel(page).getByRole('button', { name: 'Show pins' }).click();
    await expect(panel(page).getByRole('button', { name: 'Hide pins' })).toBeVisible();

    // The chip is in the top bar, and the model is ready again after a reload, without being fetched.
    await expect(page.getByRole('button', { name: 'Local model: Local model ready' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Local model: Local model ready' })).toBeVisible();

    // Only the page's own address and this computer were contacted; no board content went into the server's
    // reply to a step, and no picture or whole board went in a question.
    const origin = new URL(page.url()).host;
    expect([...seen.hosts].sort()).toEqual([origin, `127.0.0.1:${server.port}`].sort());
    expect(server.sent.length).toBeGreaterThan(2);
    for (const body of server.sent) expect(body).not.toMatch(/base64|"graph"|"nodes"|"images"/);
    expect(seen.errors).toEqual([]);
  } finally {
    await server.close();
  }
});

test('drafts a Starting point card from the typed name alone', async ({ page }) => {
  test.slow();
  const server = await fixture();
  try {
    await start(page);
    await openWindow(page);
    await useServer(page, server);
    await expect(dialog(page)).toContainText('Ready: fixture:1b');
    await button(dialog(page), 'Done').click();

    await button(page, 'Boards').click();
    await button(page, 'New board').click();
    const naming = page.getByRole('dialog', { name: 'New board' });
    await naming.getByRole('textbox', { name: 'Problem', exact: true }).fill('Pastebin Pro');
    await button(naming, 'Describe this product for me').click();
    await expect(naming).toContainText(
      'Draft written by fixture:1b. Please read it and change anything that is not right.',
    );
    await expect(naming.getByRole('textbox', { name: 'What it is' })).toHaveValue('FIXTURE what it is.');
    await expect(naming.getByRole('textbox', { name: /What people do with it/ })).toHaveValue(
      /FIXTURE action one/,
    );

    // It is text to change, and the Start button works whatever the card holds.
    await naming.getByRole('textbox', { name: 'What it is' }).fill('My own words.');
    await expect(naming).not.toContainText('Draft written by');
    await button(naming, 'Start').click();
    await expect(page.getByRole('textbox', { name: 'Board name' })).toHaveValue('Pastebin Pro');

    // Only the name and the level were sent.
    const asked = server.sent.map(
      (text) => JSON.parse(text) as { messages: { role: string; content: string }[] },
    );
    const draft = asked.find((one) => one.messages[0]!.content.includes('Starting point card'))!;
    expect(draft.messages[1]!.content).toBe('Product: "Pastebin Pro"');
  } finally {
    await server.close();
  }
});

test('has no model to describe a product with until one is ready, and the card stays plain', async ({
  page,
}) => {
  await start(page);
  await button(page, 'Boards').click();
  await button(page, 'New board').click();
  const naming = page.getByRole('dialog', { name: 'New board' });
  await naming.getByRole('textbox', { name: 'Problem', exact: true }).fill('Pastebin Pro');
  await expect(naming.getByRole('textbox', { name: 'What it is' })).toBeVisible();
  await expect(button(naming, 'Describe this product for me')).toHaveCount(0);
});

/** A browser with WebGPU, as far as the page can tell, and a model host that is held up or refuses. */
async function withDownloads(page: Page, mode: { answer: 'hold' | 'refuse' }) {
  await page.addInitScript(() => {
    // Room enough, whatever the browser under test says of its own storage.
    Object.defineProperty(StorageManager.prototype, 'estimate', {
      configurable: true,
      value: () => Promise.resolve({ usage: 0, quota: 100e9 }),
    });
    Object.defineProperty(navigator, 'gpu', {
      configurable: true,
      value: {
        requestAdapter: () =>
          Promise.resolve({
            features: new Set(['shader-f16']),
            limits: {},
            requestDevice: () => Promise.reject(new Error('There is no graphics card here.')),
          }),
      },
    });
  });
  const asked: string[] = [];
  for (const host of MODEL_HOSTS) {
    await page.route(`https://${host}/**`, (route) => {
      asked.push(new URL(route.request().url()).host);
      // Held up, the request is never answered; refused, it is a server that is down.
      if (mode.answer === 'refuse') return route.fulfill({ status: 503, body: 'down' });
      return undefined;
    });
  }
  return asked;
}

test('fetches nothing until Download is pressed, then only from the listed hosts, and can be paused and cancelled', async ({
  page,
  browserName,
}) => {
  const why =
    'The WebKit that Playwright builds for Windows does not report the download request this test counts';
  test.skip(browserName === 'webkit' && process.platform === 'win32', why); // NOSONAR: skipped on one engine and system, for the reason given
  test.slow();
  const asked = await withDownloads(page, { answer: 'hold' });
  await start(page);
  await openWindow(page);
  const window = dialog(page);

  await window.getByRole('radio', { name: /In this browser/ }).check();
  await expect(window.getByRole('radio', { name: /Light/ })).toBeChecked();
  await expect(window).toContainText('Better quality, bigger download.');
  await expect(window.getByRole('link', { name: 'Apache-2.0' })).toHaveAttribute(
    'href',
    /^https:\/\/huggingface\.co\/Qwen\/Qwen3\.5-2B\//,
  );
  await window.getByRole('radio', { name: /Tiny/ }).check();
  await expect(window.getByRole('link', { name: 'Gemma Terms of Use' })).toBeVisible();
  await window.getByRole('radio', { name: /Light/ }).check();
  await accessible(page);
  // Looking at the choices has fetched nothing.
  await page.waitForTimeout(500); // NOSONAR: that nothing was asked for can only be shown by waiting a little
  expect(asked).toEqual([]);

  await button(window, 'Download (1.1 GB)').click();
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  expect(asked.every((host) => MODEL_HOSTS.includes(host))).toBe(true);
  await expect(button(window, 'Pause')).toBeVisible();
  await expect(button(window, 'Cancel')).toBeVisible();
  await expect(button(window, 'Keep drawing')).toBeVisible();
  await accessible(page);

  // The app is usable meanwhile, and the chip says what is happening.
  await button(window, 'Keep drawing').click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Local model: Downloading/ })).toBeVisible();
  await add(page, 'web client');
  await expect(page.getByTestId('board-summary')).toContainText('Shapes on the board: 1.');

  // Paused, it can be resumed; cancelled, it goes back to the offer.
  await page.getByRole('button', { name: /Local model: Downloading/ }).click();
  await button(dialog(page), 'Pause').click();
  await expect(dialog(page)).toContainText('Paused');
  await button(dialog(page), 'Resume').click();
  await expect(button(dialog(page), 'Pause')).toBeVisible();
  await button(dialog(page), 'Cancel').click();
  await expect(button(dialog(page), 'Download (1.1 GB)')).toBeVisible();
  await expect(page.getByRole('button', { name: /Local model:/ })).toHaveCount(0);
  expect(asked.every((host) => MODEL_HOSTS.includes(host))).toBe(true);
});

test('says kindly when the download fails, and leaves the built-in check and copy and paste working', async ({
  page,
}) => {
  test.slow();
  const asked = await withDownloads(page, { answer: 'refuse' });
  await checked(page);
  await panel(page).getByRole('button', { name: 'Get written feedback with a local model' }).click();
  const window = dialog(page);
  await window.getByRole('radio', { name: /In this browser/ }).check();
  await button(window, 'Download (1.1 GB)').click();

  await expect(window.getByRole('alert')).toBeVisible();
  await expect(window).toContainText('The built-in check and copy and paste still work.');
  // The browser's own words are there to open, not in the person's way.
  const technical = window.locator('details', { hasText: 'Show technical details' });
  await expect(technical).toBeVisible();
  await expect(technical.locator('summary')).toHaveText('Show technical details');
  await expect(window).not.toContainText('Details:');
  await technical.locator('summary').click();
  await expect(technical).toContainText(/Error|failed|refused|503/i);
  await accessible(page);
  expect(asked.every((host) => MODEL_HOSTS.includes(host))).toBe(true);
  await expect(button(window, 'Try again')).toBeVisible();

  // The built-in result is as it was, and the way to copy and paste is one press away.
  await button(window, 'Use copy and paste instead').click();
  await expect(dialog(page)).toContainText('Copy and paste');
  await expect(dialog(page).getByRole('radio', { name: /Copy and paste/ })).toBeChecked();
  await button(dialog(page), 'Cancel').click();
  await expect(overview(page)).toContainText('out of 100');
});

test('has no model offered where none can run, and still offers a server of the person’s own', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'gpu', { configurable: true, value: undefined });
    Object.defineProperty(globalThis, 'LanguageModel', { configurable: true, value: undefined });
  });
  await start(page);
  await openWindow(page);
  await expect(dialog(page)).toContainText(
    'This browser cannot run the small model. Try Chrome or Edge, or keep using the built-in check, which works everywhere.',
  );
  await expect(dialog(page).getByRole('radio', { name: /In this browser/ })).toHaveCount(0);
  await expect(dialog(page).getByRole('radio', { name: /A server on this computer/ })).toBeVisible();
  await expect(button(dialog(page), 'Download')).toHaveCount(0);
  // With no Download button, the window does not talk about one.
  await expect(dialog(page)).not.toContainText('until you press Download');
  await expect(dialog(page)).toContainText('The only thing contacted is the server at the address above.');
});

test('keeps the model chip to one short line at phone width', async ({ page }) => {
  test.slow();
  await withDownloads(page, { answer: 'hold' });
  await page.setViewportSize({ width: 390, height: 844 });
  await start(page);
  await openWindow(page);
  await dialog(page)
    .getByRole('radio', { name: /In this browser/ })
    .check();
  await button(dialog(page), 'Download (1.1 GB)').click();
  await button(dialog(page), 'Keep drawing').click();
  const chip = page.getByRole('button', { name: /Local model: Downloading/ });
  await expect(chip).toBeVisible();
  // What is shown, not the longer words kept out of sight.
  expect(await chip.innerText()).toBe('0%');
  const box = (await chip.boundingBox())!;
  expect(box.height).toBeLessThan(40);
  // Nothing in the top bar is pushed past the edge of the screen.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const edge = await page.getByRole('button', { name: 'Submit for feedback' }).boundingBox();
  expect(edge!.x + edge!.width).toBeLessThanOrEqual(390);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  // Paused has more to say than a number, and still fits on the screen.
  await chip.click();
  await button(dialog(page), 'Pause').click();
  await button(dialog(page), 'Keep drawing').click();
  const paused = page.getByRole('button', { name: 'Local model: Download paused' });
  await expect(paused).toBeVisible();
  const where = (await paused.boundingBox())!;
  expect(where.x).toBeGreaterThanOrEqual(0);
  expect(where.x + where.width).toBeLessThanOrEqual(390);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
});

test('says there is not enough room, without fetching, and lets the person try anyway', async ({ page }) => {
  const asked = await withDownloads(page, { answer: 'hold' });
  await page.addInitScript(() => {
    Object.defineProperty(StorageManager.prototype, 'estimate', {
      configurable: true,
      value: () => Promise.resolve({ usage: 99e9, quota: 100e9 }),
    });
  });
  await start(page);
  await openWindow(page);
  await dialog(page)
    .getByRole('radio', { name: /In this browser/ })
    .check();
  await button(dialog(page), 'Download (1.1 GB)').click();
  await expect(dialog(page).getByRole('alert')).toContainText('not enough room');
  await expect(dialog(page)).toContainText('The download is 1.1 GB.');
  await expect(dialog(page)).toContainText('The built-in check and copy and paste still work.');
  await expect(button(dialog(page), 'Use copy and paste instead')).toBeVisible();
  expect(asked).toEqual([]);

  await button(dialog(page), 'Try anyway').click();
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  await button(dialog(page), 'Cancel').click();
});

test('offers the local model in the pre-flight dialog once it is set up, and judges without the built-in check', async ({
  page,
}) => {
  test.slow();
  const server = await fixture();
  try {
    await start(page);
    await openWindow(page);
    await useServer(page, server);
    await expect(dialog(page)).toContainText('Ready: fixture:1b');
    await accessible(page);
    await button(dialog(page), 'Done').click();

    await add(page, 'web client');
    await add(page, 'service');
    await add(page, 'sql');
    await openPreflight(page);
    await dialog(page)
      .getByRole('radio', { name: /Local model/ })
      .check();
    await expect(dialog(page)).toContainText('Ready: fixture:1b');
    await accessible(page);
    await button(dialog(page), 'Get written feedback').click();

    await expect(panel(page)).toContainText('Judged by fixture:1b on this device', {
      timeout: FIRST_CHECK,
    });
    await expect(panel(page)).toContainText('Feedback ready');
    // Only the model's own review is kept: the built-in check was not run.
    await expect(panel(page).getByRole('combobox')).toHaveCount(0);
    await expect(panel(page)).not.toContainText('This check looks for the expected parts');
  } finally {
    await server.close();
  }
});
