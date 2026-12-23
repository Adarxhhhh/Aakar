/**
 * Section 15.4 item 11: no secret of any kind is stored, and nothing sensitive is in logs, exports or review records.
 * A session that draws, saves, exports, checks and has a local model write feedback is gone through afterwards: every
 * request, every console line, everything the page stored and everything it exported.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page, type Request } from '@playwright/test';
import { add, button, dialog, fixture, FIRST_CHECK, openPreflight, panel } from './localServer';

const { unzipSync, strFromU8 } = createRequire(new URL('../apps/web/package.json', import.meta.url))(
  'fflate',
) as {
  unzipSync(data: Uint8Array): Record<string, Uint8Array>;
  strFromU8(data: Uint8Array): string;
};

/** What a secret looks like, in a value or as the name of a field. */
const SECRET_VALUE =
  /\bbearer\s+[\w.~+/=-]{8,}|\bsk-[\w-]{8,}|\bAIza[\w-]{20,}|\bgh[pousr]_\w{20,}|\beyJ[\w-]+\.[\w-]+\.[\w-]+|-----BEGIN [A-Z ]*PRIVATE KEY-----/i;
const SECRET_NAME =
  /"(?:api[_-]?key|apikey|password|passwd|secret|authorization|access[_-]?token|auth[_-]?token)"\s*:/i;
const looksSecret = (text: string) => SECRET_VALUE.test(text) || SECRET_NAME.test(text);

/** Everything in the page's databases, its small stores and its cache names, as text. */
async function everythingStored(page: Page) {
  return page.evaluate(async () => {
    const databases: Record<string, Record<string, unknown[]>> = {};
    for (const { name } of (await indexedDB.databases?.()) ?? []) {
      if (!name) continue;
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const opening = indexedDB.open(name);
        opening.onsuccess = () => resolve(opening.result);
        opening.onerror = () => reject(new Error('open failed'));
      });
      const tables: Record<string, unknown[]> = {};
      for (const table of Array.from(db.objectStoreNames)) {
        tables[table] = await new Promise<unknown[]>((resolve) => {
          const reading = db.transaction(table).objectStore(table).getAll();
          reading.onsuccess = () => resolve(reading.result);
        });
      }
      db.close();
      databases[name] = tables;
    }
    const caches: string[] = [];
    for (const key of await globalThis.caches.keys()) {
      for (const request of await (await globalThis.caches.open(key)).keys()) caches.push(request.url);
    }
    return {
      databases: JSON.stringify(databases, (_key, value: unknown) =>
        // Pictures and files are stored as bytes, which are not words.
        value instanceof Blob || value instanceof ArrayBuffer ? `[${typeof value}]` : value,
      ),
      local: Object.fromEntries(Object.entries(localStorage)),
      session: Object.fromEntries(Object.entries(sessionStorage)),
      caches,
      cookie: document.cookie,
    };
  });
}

test('stores, logs, sends and exports no secret in a full session with a local model', async ({
  page,
  context,
}) => {
  test.slow();
  const server = await fixture();
  const logs: string[] = [];
  page.on('console', (message) => logs.push(`${message.type()}: ${message.text()}`));
  page.on('pageerror', (error) => logs.push(`pageerror: ${error.message}`));
  const headers: Record<string, string>[] = [];
  const note = (request: Request) => {
    // A request still being read when the test ends has nothing more to say, and is no failure of the test.
    void request
      .allHeaders()
      .then((all) => headers.push(all))
      .catch(() => undefined);
  };
  context.on('request', note);
  try {
    await page.goto('/');
    await expect(page.getByRole('img', { name: 'Drawing canvas' })).toBeVisible();
    await add(page, 'web client');
    await add(page, 'service');
    await add(page, 'sql');
    await expect(page.getByTestId('board-summary')).toContainText('Shapes on the board: 3.');
    await page.reload();
    await expect(page.getByTestId('board-summary')).toContainText('Shapes on the board: 3.');
    await openPreflight(page);
    await dialog(page).getByRole('button', { name: 'Get feedback' }).click();
    await expect(panel(page)).toContainText('Feedback ready', { timeout: FIRST_CHECK });
    await panel(page).getByRole('button', { name: 'Get written feedback with a local model' }).click();
    await dialog(page)
      .getByRole('radio', { name: /A server on this computer/ })
      .check();
    await dialog(page).getByRole('textbox', { name: 'Address of your server' }).fill(`${server.url}/v1`);
    await button(dialog(page), 'Find models').click();
    await button(dialog(page), 'Use this model').click();
    await expect(panel(page)).toContainText('Judged by fixture:1b', { timeout: FIRST_CHECK });

    // The saved review is on the page; everything is then taken from it.
    const stored = await everythingStored(page);
    expect(looksSecret(stored.databases)).toBe(false);
    expect(stored.databases).toContain('"engine":"local"');
    // The small stores hold preferences of the app's own, named for it, and nothing that looks like a secret.
    for (const [key, value] of Object.entries({ ...stored.local, ...stored.session })) {
      expect(key, `${key} is not one of the app's own`).toMatch(/^aakar\./);
      expect(looksSecret(`"${key}":${value}`), key).toBe(false);
    }
    expect(stored.cookie).toBe('');
    expect(stored.caches.filter(looksSecret)).toEqual([]);

    // What goes out as a file: the board, then everything.
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const exported = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export everything' }).click();
    const archive = unzipSync(new Uint8Array(readFileSync(await (await exported).path())));
    expect(Object.keys(archive).length).toBeGreaterThan(1);
    for (const [file, bytes] of Object.entries(archive)) {
      expect(looksSecret(strFromU8(bytes)), file).toBe(false);
    }
    const settings = JSON.parse(strFromU8(archive['settings.json']!)) as Record<string, unknown>;
    expect(Object.keys(settings).filter((key) => !['theme', 'type', 'version'].includes(key))).toEqual([]);

    // What was said on the way: no line of the console, and no request carried a credential.
    expect(logs.filter((line) => looksSecret(line))).toEqual([]);
    await expect.poll(() => headers.length).toBeGreaterThan(5);
    for (const sent of headers) {
      expect(
        Object.keys(sent).filter((name) =>
          /^(authorization|cookie|x-api-key|x-goog-api-key|proxy-authorization)$/i.test(name),
        ),
      ).toEqual([]);
    }
    // And what the local server was sent holds the board, not anything the app keeps for itself.
    expect(server.sent.length).toBeGreaterThan(0);
    for (const body of server.sent) expect(looksSecret(body)).toBe(false);
  } finally {
    context.off('request', note);
    await server.close();
  }
});
