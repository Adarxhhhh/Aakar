// The reviewer's eyes: opens the built app in a browser, follows a few steps and writes pictures.
// usage: node shoot.mjs [--viewport 1280x800] --steps '<json array>'
// Steps: {"goto":"/"}  {"click":"text=New board"}  {"fill":["selector","text"]}  {"press":"Escape"}
//        {"wait":500}  {"viewport":[390,844]}  {"shot":"name"}  {"text":"selector"} (prints the text)
// The app address and the folder for pictures come from ORCH_APP_URL and ORCH_SHOTS_DIR, so a step can
// never leave the app or write elsewhere.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const base = process.env.ORCH_APP_URL;
const dir = process.env.ORCH_SHOTS_DIR;
if (!base || !dir) {
  console.error('ORCH_APP_URL and ORCH_SHOTS_DIR must be set');
  process.exit(2);
}
const argv = process.argv.slice(2);
const flag = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
const [width, height] = (flag('--viewport') ?? '1280x800').split('x').map(Number);
const steps = JSON.parse(flag('--steps') ?? '[{"goto":"/"},{"shot":"home"}]');
fs.mkdirSync(dir, { recursive: true });

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
const problems = [];
page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
page.on(
  'console',
  (message) => message.type() === 'error' && problems.push(`console error: ${message.text()}`),
);
page.on('request', (request) => {
  if (!request.url().startsWith(base) && !/^(data|blob):/.test(request.url()))
    problems.push(`left the app: ${request.url()}`);
});

let code = 0;
try {
  for (const step of steps) {
    if (step.goto !== undefined) {
      const url = new URL(step.goto, base);
      if (url.origin !== new URL(base).origin) throw new Error(`refusing to leave the app: ${url}`);
      await page.goto(url.href, { waitUntil: 'load' });
      await page.waitForTimeout(600);
    } else if (step.click) await page.click(step.click, { timeout: 5000 });
    else if (step.fill) await page.fill(step.fill[0], step.fill[1], { timeout: 5000 });
    else if (step.press) await page.keyboard.press(step.press);
    else if (step.wait) await page.waitForTimeout(Math.min(Number(step.wait), 5000));
    else if (step.viewport) await page.setViewportSize({ width: step.viewport[0], height: step.viewport[1] });
    else if (step.text)
      console.log(
        `${step.text}: ${(await page.textContent(step.text, { timeout: 5000 }))?.trim().slice(0, 500)}`,
      );
    else if (step.shot) {
      if (!/^[\w.-]{1,60}$/.test(step.shot))
        throw new Error('a picture name is letters, digits, dot, dash and underscore');
      const file = path.join(dir, `${step.shot.replace(/\.png$/, '')}.png`);
      await page.screenshot({ path: file });
      console.log(`wrote ${file}`);
    } else throw new Error(`unknown step ${JSON.stringify(step)}`);
  }
} catch (error) {
  console.error(`step failed: ${error.message}`);
  code = 1;
}
for (const problem of problems.slice(0, 10)) console.log(problem);
await browser.close();
process.exit(code);
