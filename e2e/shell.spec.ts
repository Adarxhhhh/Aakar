import { readFileSync, writeFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { settled } from './settle';

const ORIGIN = 'http://127.0.0.1:4173';

/** Collects console errors, CSP violations included. */
function watch(page: Page) {
  const errors: string[] = [];
  const hosts = new Set<string>();
  page.on('console', (m) => {
    if (m.type() === 'error' || /content.security.policy/i.test(m.text())) errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.context().on('request', (r) => {
    if (r.url().startsWith('http')) hosts.add(new URL(r.url()).origin);
  });
  return { errors, hosts };
}

test('loads cleanly and contacts only its own origin', async ({ page }) => {
  const seen = watch(page);
  await page.goto('/');
  await expect(page).toHaveTitle('Aakar');
  await expect(page.getByText('A blank canvas.')).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  expect(seen.errors).toEqual([]);
  expect([...seen.hosts]).toEqual([ORIGIN]);
});

test('theme changes by button and shortcut, and survives a reload', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Theme: System' }).click();
  await page.keyboard.press('Shift+Alt+KeyD');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Theme: Dark' })).toBeVisible();
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`has no detectable accessibility violations (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto('/');
    await expect(page.getByRole('main')).toBeVisible();
    await settled(page);
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  });
}

test('the policy blocks injected scripts and outside connections', async ({ page }) => {
  const outside: string[] = [];
  await page.route('https://example.com/**', (route) => {
    outside.push(route.request().url());
    return route.abort();
  });
  await page.goto('/');
  await expect(page.getByRole('main')).toBeVisible();

  const result = await page.evaluate(async () => {
    const blocked: string[] = [];
    document.addEventListener('securitypolicyviolation', (e) => blocked.push(e.effectiveDirective));
    for (const src of ['https://example.com/x.js', 'data:text/javascript,window.pwned=1']) {
      try {
        const script = document.createElement('script');
        script.src = src;
        document.body.append(script);
      } catch {
        // Trusted Types refuses the plain string before anything loads.
      }
    }
    const holder = document.createElement('div');
    document.body.append(holder);
    try {
      // eslint-disable-next-line no-restricted-syntax -- the attack under test
      holder.innerHTML = '<img src="x" onerror="window.pwned=1">';
    } catch {
      // Refused by Trusted Types where supported.
    }
    const reached = await fetch('https://example.com/data').then(
      () => true,
      () => false,
    );
    await new Promise((resolve) => setTimeout(resolve, 300));
    return { pwned: 'pwned' in window, reached, blocked };
  });

  expect(result.pwned).toBe(false);
  expect(result.reached).toBe(false);
  expect(result.blocked).toContain('connect-src');
  expect(outside).toEqual([]);
});

test('refuses to run inside a frame', async ({ page }) => {
  await page.setContent(`<iframe src="${ORIGIN}/" width="600" height="400"></iframe>`);
  await expect(page.frameLocator('iframe').getByRole('alert')).toContainText(
    'does not run inside another page',
  );
});

test('works offline after the first visit', async ({ page, context, browserName }) => {
  // Skipped elsewhere because the test tool cannot do this reliably there.
  test.skip(
    browserName !== 'chromium',
    'Playwright offline mode with service workers is reliable in Chromium only',
  );
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('A blank canvas.')).toBeVisible();
});

test('the service worker caches nothing from elsewhere', async ({ page }) => {
  await page.goto('/');
  const urls = await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    const out: string[] = [];
    for (const name of await caches.keys()) {
      for (const request of await (await caches.open(name)).keys()) out.push(request.url);
    }
    return out;
  });
  expect(urls.length).toBeGreaterThan(3);
  expect(urls.filter((url) => !url.startsWith(`${ORIGIN}/`))).toEqual([]);
});

test('offers a new version without reloading until asked', async ({ page, browserName }) => {
  // Skipped elsewhere because three browsers would edit the same file at once.
  test.skip(browserName !== 'chromium', 'Edits the built worker on disk, so it runs once');
  const worker = 'apps/web/dist/sw.js';
  const original = readFileSync(worker, 'utf8');
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await page.evaluate(() => Object.assign(window, { sameSession: true }));
  try {
    writeFileSync(worker, `${original}\n// next release\n`);
    await page.evaluate(async () => (await navigator.serviceWorker.ready).update().then(() => undefined));
    await expect(page.getByRole('status')).toContainText('A new version is ready.');
    expect(await page.evaluate(() => 'sameSession' in window)).toBe(true);
    await page.getByRole('button', { name: 'Reload' }).click();
    await page.waitForFunction(() => !('sameSession' in window));
  } finally {
    writeFileSync(worker, original);
  }
});
