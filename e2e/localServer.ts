/**
 * A server of the person's own for the browser tests: an OpenAI-style server on 127.0.0.1 that answers with fixed
 * words and notes what it was sent. It stands where Ollama would.
 */
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { expect, type Page } from '@playwright/test';

// The first check of a page loads the meaning model, which a busy machine can take a while over.
export const FIRST_CHECK = 30_000;

export interface Fixture {
  url: string;
  port: number;
  /** What the page sent, in order. */
  sent: string[];
  close(): Promise<void>;
}

const readBody = (request: IncomingMessage) =>
  new Promise<string>((resolve) => {
    let text = '';
    request.on('data', (chunk: Buffer) => (text += chunk.toString()));
    request.on('end', () => resolve(text));
  });

/** An OpenAI-style server that answers with fixed words, and notes what it was sent. */
export async function fixture(): Promise<Fixture> {
  const sent: string[] = [];
  const server: Server = createServer((request, response) => {
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'content-type',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'content-type': 'application/json',
    };
    if (request.method === 'OPTIONS') return void response.writeHead(204, headers).end();
    if (request.url === '/api/tags' || request.url === '/v1/models') {
      const body =
        request.url === '/api/tags' ? { models: [{ name: 'fixture:1b' }] } : { data: [{ id: 'fixture:1b' }] };
      return void response.writeHead(200, headers).end(JSON.stringify(body));
    }
    void readBody(request).then((text) => {
      sent.push(text);
      const { messages } = JSON.parse(text) as { messages: { content: string }[] };
      const [system, user] = [messages[0]!.content, messages[1]!.content];
      let reply: object;
      if (user.startsWith('Return {"ok"')) reply = { ok: true, word: 'ready' };
      else if (system.includes('Starting point card')) {
        reply = {
          whatItIs: 'FIXTURE what it is.',
          keyActions: [
            'FIXTURE action one',
            'FIXTURE action two',
            'FIXTURE action three',
            'FIXTURE action four',
          ],
          scaleNotes: ['FIXTURE scale one', 'FIXTURE scale two'],
          askTheInterviewer: ['FIXTURE question one', 'FIXTURE question two'],
        };
      } else {
        // A judgement of the step: a score for each criterion it was asked about, and one finding and suggestion.
        const criteria = [...user.matchAll(/^- (c\d+) "/gm)].map((one) => ({
          id: one[1]!,
          score: 3,
          evidence: 'FIXTURE EVIDENCE.',
        }));
        const target = /Parts on the board:\n(n\d+)/.exec(user)?.[1];
        reply = {
          coverage: 'partial',
          summary: 'FIXTURE SUMMARY in warm words.',
          criteria,
          didWell: [],
          gaps: [
            {
              severity: 'minor',
              title: 'FIXTURE GAP.',
              detail: 'FIXTURE DETAIL.',
              targets: target ? [target] : [],
            },
          ],
          suggestions: [
            {
              priority: 2,
              kind: 'add',
              title: 'FIXTURE TITLE.',
              why: 'FIXTURE WHY.',
              how: 'FIXTURE HOW.',
              targets: target ? [target, 'n999'] : [],
            },
          ],
          followUp: 'FIXTURE QUESTION?',
        };
      }
      response
        .writeHead(200, headers)
        .end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${port}`,
    port,
    sent,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

export const panel = (page: Page) => page.getByRole('complementary', { name: 'Interview notes' });
export const overview = (page: Page) => panel(page).getByRole('region', { name: 'Overview' });
export const dialog = (page: Page) => page.getByRole('dialog');
export const button = (scope: Pick<Page, 'getByRole'>, name: string) =>
  scope.getByRole('button', { name, exact: true });

/** Opens the pre-flight dialog by its shortcut, pressing again if the page was not ready for the first press. */
export async function openPreflight(page: Page) {
  await expect(async () => {
    if (!(await dialog(page).isVisible())) await page.keyboard.press('ControlOrMeta+Shift+Enter');
    await expect(dialog(page)).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 20_000 });
}

export async function add(page: Page, words: string) {
  const find = page.getByRole('searchbox', { name: 'Find a component' });
  // A key pressed just after a dialog closes can reach the page before it takes the focus back, so press again until
  // the search has the focus, and never when it already has: a second press would be typed into it.
  await expect(async () => {
    const focused =
      (await find.count()) > 0 && (await find.evaluate((el) => el === el.ownerDocument.activeElement));
    if (!focused) await page.keyboard.press('/');
    await expect(find).toBeFocused({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await find.fill(words);
  await find.press('Enter');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
}

export async function start(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('img', { name: 'Drawing canvas' })).toBeVisible();
}

/** A small board, submitted to the built-in check. */
export async function checked(page: Page) {
  await start(page);
  await add(page, 'web client');
  await add(page, 'service');
  await add(page, 'sql');
  await expect(page.getByTestId('board-summary')).toContainText('Shapes on the board: 3.');
  await openPreflight(page);
  await dialog(page).getByRole('button', { name: 'Get feedback' }).click();
  await expect(panel(page)).toContainText('Feedback ready', { timeout: FIRST_CHECK });
}

/** Opens the model's window from the command list. */
export async function openWindow(page: Page) {
  await page.keyboard.press('ControlOrMeta+K');
  const search = page.getByRole('combobox', { name: 'Search for anything' });
  await search.fill('local model');
  await page.getByRole('option', { name: /Set up a local model/ }).click();
  await expect(dialog(page)).toContainText('Get written feedback on this device. Free, private, no account.');
}

export async function useServer(page: Page, server: Fixture) {
  await dialog(page)
    .getByRole('radio', { name: /A server on this computer/ })
    .check();
  await dialog(page).getByRole('textbox', { name: 'Address of your server' }).fill(`${server.url}/v1`);
  await button(dialog(page), 'Find models').click();
  await button(dialog(page), 'Use this model').click();
}
