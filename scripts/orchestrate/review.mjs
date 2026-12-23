// A second Claude session that did not write the code reads it and looks at the running app.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { runClaude } from './claude.mjs';
import { ORCH_SCRIPTS } from './config.mjs';
import { envFor, freePort, run, sleep } from './util.mjs';

export const SHOOT = path.join(ORCH_SCRIPTS, 'shoot.mjs');

export async function serveBuild(cwd) {
  const port = await freePort();
  const child = spawn(
    path.join(cwd, 'node_modules/.bin/vite'),
    ['preview', 'apps/web', '--host', '127.0.0.1', '--port', String(port), '--strictPort', '--bypass-lock'],
    {
      cwd,
      env: envFor(cwd),
      stdio: 'ignore',
    },
  );
  const url = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(url)).ok) return { url, stop: () => child.kill('SIGTERM') };
    } catch {
      // not up yet
    }
    await sleep(500);
  }
  child.kill('SIGTERM');
  return null;
}

function parseVerdict(text) {
  const fenced = [...text.matchAll(/```(?:json)?([\s\S]*?)```/g)].map((m) => m[1]);
  // From the first brace to the last, when that stretch mentions a verdict.
  const from = text.indexOf('{');
  const to = text.lastIndexOf('}');
  const loose = from >= 0 && to > from ? text.slice(from, to + 1) : '';
  for (const candidate of [...fenced.toReversed(), loose.includes('"verdict"') ? loose : null]) {
    if (!candidate) continue;
    try {
      const value = JSON.parse(candidate);
      if (value && typeof value === 'object' && 'verdict' in value) return value;
    } catch {
      // try the next candidate
    }
  }
  return null;
}

function reviewerPrompt({ phase, spec, focus, base, url, previousIssues }) {
  const issues = previousIssues?.map((i) => `- [${i.severity}] ${i.where}: ${i.problem}`).join('\n');
  const previous = previousIssues?.length
    ? `\nA PREVIOUS REVIEW FOUND THESE; CHECK THEY ARE REALLY FIXED\n${issues}\n`
    : '';
  return `You are the reviewer for phase ${phase} of the Aakar app. A different session built it unattended and nobody is watching, so your review decides whether it goes on to the next phase. Be sceptical and specific. You may not change files.

WHAT THE PHASE WAS ASKED TO DO
${spec}

LOOK CLOSELY AT
${focus.map((line) => `- ${line}`).join('\n')}
${previous}
HOW TO REVIEW
1. Read the change:  git log --oneline ${base}..HEAD ,  git diff --stat ${base}..HEAD , then the files that matter. Read docs/PLAN.md's Status line for this phase and docs/DECISIONS.md's new rows, and check that every claim is true of the code.
2. Check against the specification: PROMPT.md is in the working folder; find the sections by number (grep '^### 10.11' PROMPT.md). Is anything the phase was asked to build missing, half done or stubbed? Is anything built that was not asked for?
3. Look for bugs, unsafe handling of text from a file or a model, a network host that should not be there, a secret stored or logged, tests that cannot fail (no assertions, mocks of the thing under test), and tests or code deleted to get a pass.
4. Look at the app. It is built and running at ${url} . Use the helper to drive it and take pictures, then Read the pictures:
     node ${SHOOT} --viewport 1280x800 --steps '[{"goto":"/"},{"click":"role=button[name=\\"Boards\\"]"},{"wait":500},{"shot":"boards"}]'
   Steps: goto, click (a Playwright selector), fill [selector,text], press, wait (ms), viewport [w,h], text (selector, prints its text), shot (a name). Pictures are written to the folder named by ORCH_SHOTS_DIR, which is already set, as is ORCH_APP_URL, so start the command with the word node and nothing else (no variable prefix, no cd, no pipes, no semicolons). The helper prints the pictures' paths. Two pictures of the home screen (home-1280, home-390) are already there. The app opens on an empty board; its buttons (Boards, Components, Calculator, Search, Export, Submit for feedback) can be reached with selectors like role=button[name="Boards"], and e2e/*.spec.ts shows how the tests reach every other screen, so read it rather than guess. Judge what a person would see: clutter, clipped or overlapping text, unreadable contrast, missing states, unfriendly wording, and anything broken at 390 px wide.
5. Do not run the test suites; they have already passed.

SEVERITY: blocker = wrong, unsafe, or missing something the phase must deliver; major = a real defect or an unmet requirement a user would hit; minor = polish. Do not pad: report only what you have verified, with the file or screen it is in.

End with one fenced json block and nothing after it:
\`\`\`json
{"verdict":"pass","summary":"two sentences","issues":[{"severity":"blocker|major|minor","where":"file:line or screen","problem":"what is wrong","fix":"what to do"}]}
\`\`\`
Use "fail" if there is any blocker or major issue.`;
}

/** ctx: { cwd, base, phase, phaseSpec, shotsDir, settings, model, bin, watch, previousIssues, say } */
export async function review(ctx) {
  fs.mkdirSync(ctx.shotsDir, { recursive: true });
  const server = ctx.noServer ? null : await serveBuild(ctx.cwd);
  const url = server?.url ?? '(not running: the build did not start)';
  const env = { ORCH_APP_URL: server?.url ?? '', ORCH_SHOTS_DIR: ctx.shotsDir };
  try {
    if (server) {
      await run('node', [SHOOT, '--viewport', '1280x800', '--steps', '[{"goto":"/"},{"shot":"home-1280"}]'], {
        cwd: ctx.cwd,
        env: envFor(ctx.cwd, env),
      });
      await run('node', [SHOOT, '--viewport', '390x844', '--steps', '[{"goto":"/"},{"shot":"home-390"}]'], {
        cwd: ctx.cwd,
        env: envFor(ctx.cwd, env),
      });
    }
    const prompt = reviewerPrompt({
      phase: ctx.phase,
      spec: ctx.phaseSpec.spec,
      focus: ctx.phaseSpec.reviewFocus,
      base: ctx.base,
      url,
      previousIssues: ctx.previousIssues,
    });
    const sessionId = randomUUID();
    let outcome = await runClaude({
      cwd: ctx.cwd,
      prompt,
      sessionId,
      resume: false,
      settings: ctx.settings,
      permissionMode: ctx.permissionMode,
      model: ctx.model,
      budgetUsd: ctx.budgetUsd,
      logFile: path.join(ctx.logDir, `phase-${ctx.phase}-review-${Date.now()}.jsonl`),
      bin: ctx.bin,
      env,
      watch: {
        ...ctx.watch,
        say: (kind, text) => ctx.say(kind === 'text' || kind === 'tool' ? `review-${kind}` : kind, text),
      },
    });
    let cost = outcome.cost;
    let verdict = outcome.reason === 'done' ? parseVerdict(outcome.result) : null;
    if (!verdict && outcome.reason === 'done') {
      outcome = await runClaude({
        cwd: ctx.cwd,
        prompt:
          'Reply with only the final fenced json block described in the instructions, and nothing else.',
        sessionId,
        resume: true,
        settings: ctx.settings,
        permissionMode: ctx.permissionMode,
        model: ctx.model,
        budgetUsd: 1,
        logFile: path.join(ctx.logDir, `phase-${ctx.phase}-review-${Date.now()}.jsonl`),
        bin: ctx.bin,
        env,
        watch: { ...ctx.watch, say: () => {} },
      });
      cost += outcome.cost;
      verdict = parseVerdict(outcome.result);
    }
    if (!verdict) {
      return {
        ok: false,
        unreadable: true,
        verdict: 'unreadable',
        summary: `The reviewer ended with "${outcome.reason}" ${outcome.detail}`,
        issues: [],
        cost,
        raw: outcome.result,
      };
    }
    const issues = (Array.isArray(verdict.issues) ? verdict.issues : []).map((i) => ({
      severity: ['blocker', 'major', 'minor'].includes(i?.severity) ? i.severity : 'major',
      where: String(i?.where ?? ''),
      problem: String(i?.problem ?? ''),
      fix: String(i?.fix ?? ''),
    }));
    const blocking = issues.filter((i) => i.severity !== 'minor');
    return {
      ok: blocking.length === 0,
      verdict: blocking.length ? 'fail' : 'pass',
      summary: String(verdict.summary ?? ''),
      issues,
      cost,
      raw: outcome.result,
    };
  } finally {
    server?.stop();
  }
}

export function reviewFeedback(result) {
  const blocking = result.issues.filter((i) => i.severity !== 'minor');
  return blocking
    .map((i, n) => {
      const fix = i.fix ? ` Suggested fix: ${i.fix}` : '';
      return `${n + 1}. [${i.severity}] ${i.where}: ${i.problem}${fix}`;
    })
    .join('\n');
}
