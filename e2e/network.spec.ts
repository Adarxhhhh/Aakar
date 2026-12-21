/**
 * The network allowlist test (section 14.1, 15.4 items 10 and 22): every request of a full session, which draws,
 * saves, exports, runs the built-in check and runs a local model against a mocked local server, goes to the app's
 * own address or to 127.0.0.1, and no model-download host is contacted without the person pressing Download.
 * The second test runs the same session through the `aakar` command, where the page reaches the local server by
 * the command's same-origin path and no other address.
 */
import { join } from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { createCommandServer } from '../packages/aakar/lib/server.mjs';
import { add, button, dialog, fixture, FIRST_CHECK, panel } from './localServer';

const MODEL_HOSTS = ['huggingface.co', 'us.aws.cdn.hf.co', 'raw.githubusercontent.com'];

/** Every address any request of the page, its workers and its service worker went to. */
function record(context: BrowserContext) {
  const urls: string[] = [];
  context.on('request', (request) => void urls.push(request.url()));
  return {
    urls,
    /** `127.0.0.1:5757`, one for each address that was asked, for web addresses only. */
    hosts: () => [
      ...new Set(urls.filter((url) => /^(https?|wss?):/.test(url)).map((url) => new URL(url).host)),
    ],
  };
}

/** Holds back the model hosts, and notes any that is asked. */
async function guardModelHosts(page: Page) {
  const asked: string[] = [];
  for (const host of MODEL_HOSTS) {
    await page.route(`https://${host}/**`, (route) => {
      asked.push(route.request().url());
      return route.abort();
    });
  }
  return asked;
}

async function saveAndExport(page: Page) {
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save picture' }).click();
  await waiting;
}

/** A small board, saved, exported, checked, and then explained by the local model. */
async function session(page: Page, entry: string, setUp: () => Promise<void>) {
  await page.goto(entry);
  await expect(page.getByRole('img', { name: 'Drawing canvas' })).toBeVisible();
  await add(page, 'web client');
  await add(page, 'service');
  await add(page, 'sql');
  await expect(page.getByTestId('board-summary')).toContainText('Shapes on the board: 3.');
  await saveAndExport(page);
  await page.reload();
  await expect(page.getByTestId('board-summary')).toContainText('Shapes on the board: 3.');

  await page.keyboard.press('ControlOrMeta+Shift+Enter');
  await dialog(page).getByRole('button', { name: 'Get feedback' }).click();
  await expect(panel(page)).toContainText('Feedback ready', { timeout: FIRST_CHECK });
  await panel(page).getByRole('button', { name: 'Get written feedback with a local model' }).click();
  await setUp();
  await expect(panel(page)).toContainText('Built-in check, explained by fixture:1b on this device.', {
    timeout: FIRST_CHECK,
  });
}

test('a full session with a local model on a mocked server contacts only the app and 127.0.0.1', async ({
  page,
  context,
}) => {
  test.slow();
  const server = await fixture();
  const seen = record(context);
  const asked = await guardModelHosts(page);
  try {
    await session(page, '/', async () => {
      await dialog(page)
        .getByRole('radio', { name: /A server on this computer/ })
        .check();
      await dialog(page).getByRole('textbox', { name: 'Address of your server' }).fill(`${server.url}/v1`);
      await button(dialog(page), 'Find models').click();
      await button(dialog(page), 'Use this model').click();
    });

    expect(server.sent.length).toBeGreaterThan(0);
    // Only this computer: the app's address and the mocked server's, both 127.0.0.1, and not one model host.
    expect(
      new Set(seen.urls.filter((url) => /^https?:/.test(url)).map((url) => new URL(url).hostname)),
    ).toEqual(new Set(['127.0.0.1']));
    expect(seen.hosts().every((host) => host.startsWith('127.0.0.1:'))).toBe(true);
    expect(seen.urls.some((url) => /^wss?:/.test(url))).toBe(false);
    expect(asked).toEqual([]);
  } finally {
    await server.close();
  }
});

test('the same session through the aakar command reaches the local server by its one path, and nothing else', async ({
  page,
  context,
}) => {
  test.slow();
  const server = await fixture();
  const command = createCommandServer({
    appDir: join(process.cwd(), 'apps/web/dist'),
    upstreamPort: server.port,
  });
  const port = await command.listen(0);
  const origin = `http://127.0.0.1:${port}`;
  const seen = record(context);
  const asked = await guardModelHosts(page);
  try {
    await session(page, `${origin}/`, async () => {
      await dialog(page)
        .getByRole('radio', { name: /A server on this computer/ })
        .check();
      // The page found the command, so the address is its own path, and no Ollama set-up is asked of the person.
      await expect(dialog(page).getByRole('textbox', { name: 'Address of your server' })).toHaveValue(
        `${origin}/ollama/v1`,
      );
      await expect(dialog(page)).toContainText('opened by the aakar command');
      await button(dialog(page), 'Find models').click();
      await expect(dialog(page)).toContainText('fixture:1b');
      await button(dialog(page), 'Use this model').click();
    });

    expect(server.sent.length).toBeGreaterThan(0);
    // The page never spoke to the server's own port. The command did, and said nothing else on the way.
    expect(seen.hosts()).toEqual([`127.0.0.1:${port}`]);
    expect(seen.urls.some((url) => url.includes(`:${server.port}`))).toBe(false);
    expect(seen.urls.some((url) => url.includes('/ollama/api/tags'))).toBe(true);
    expect(seen.urls.some((url) => url.includes('/ollama/v1/chat/completions'))).toBe(true);
    expect(asked).toEqual([]);
  } finally {
    await command.close();
    await server.close();
  }
});
