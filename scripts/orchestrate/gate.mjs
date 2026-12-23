// The orchestrator's own checks after each try. It never takes the worker's word that something passes.
import os from 'node:os';
import path from 'node:path';
import { FORBIDDEN, LIMITS, ORCH_SCRIPTS } from './config.mjs';
import { git, gitOut, run, sleep, tail } from './util.mjs';

const SCRATCH = /(^|\/)(e2e-orch|playwright\.orch\.config\.ts|test-results|playwright-report|dist-e2e)(\/|$)/;

async function committed(ctx) {
  const status = (await gitOut(ctx.cwd, 'status', '--porcelain', '--untracked-files=all'))
    .split('\n')
    .filter((line) => line && !SCRATCH.test(line.slice(3)));
  const head = await gitOut(ctx.cwd, 'rev-parse', 'HEAD');
  const problems = [];
  if (head === ctx.base) problems.push('No commit was made since the phase began.');
  if (status.length)
    problems.push(
      `Uncommitted changes (commit them with explicit paths, or remove them):\n${status.slice(0, 30).join('\n')}`,
    );
  return { ok: problems.length === 0, out: problems.join('\n') };
}

async function staticChecks(ctx) {
  const problems = [];
  const diff = await gitOut(
    ctx.cwd,
    'diff',
    '-U0',
    `${ctx.base}..HEAD`,
    '--',
    '.',
    ':(exclude)pnpm-lock.yaml',
  );
  const added = diff.split('\n').filter((line) => line.startsWith('+') && !line.startsWith('+++'));
  const files = (await gitOut(ctx.cwd, 'diff', '--name-only', `${ctx.base}..HEAD`))
    .split('\n')
    .filter(Boolean);
  const log = await gitOut(ctx.cwd, 'log', '--format=%B', `${ctx.base}..HEAD`);
  for (const pattern of FORBIDDEN) {
    if (
      added.some((line) => pattern.test(line)) ||
      files.some((file) => pattern.test(file)) ||
      pattern.test(log)
    ) {
      problems.push(
        `Forbidden text (${pattern}) appears in the changes, a file name or a commit message. Remove it (D11).`,
      );
    }
  }
  if (added.some((line) => /\b(test|it|describe)\.only\(/.test(line))) problems.push('A test uses .only.');
  const stray = files.filter((file) => / \d(\.[^/]*)?$/.test(file));
  if (stray.length) problems.push(`Stray copies of files were added: ${stray.join(', ')}`);
  if (!ctx.smoke) {
    const plan = await run('grep', ['-E', String.raw`\[x\] Phase ${ctx.phase} `, 'docs/PLAN.md'], {
      cwd: ctx.cwd,
    });
    if (plan.code !== 0)
      problems.push(`docs/PLAN.md has no "- [x] Phase ${ctx.phase} ..." line under Status.`);
    if (!added.some((line) => /^\+\| D\d+ /.test(line)))
      problems.push('docs/DECISIONS.md has no new decision row (| D<number> | ...).');
    const removedTests = diff.split('\n').filter((line) => /^-\s*(it|test)\(/.test(line)).length;
    const addedTests = added.filter((line) => /^\+\s*(it|test)\(/.test(line)).length;
    if (removedTests > 5 && removedTests > addedTests)
      problems.push(
        `${removedTests} tests were removed and ${addedTests} added. Do not delete tests to make checks pass.`,
      );
  }
  return { ok: problems.length === 0, out: problems.join('\n') };
}

function pnpm(script, ...args) {
  return async (ctx) =>
    run('pnpm', [script, ...args], { cwd: ctx.cwd, timeoutMs: LIMITS.gateTimeoutMinutes * 60_000 });
}

/** The maintainer's other work shares this machine. Timing tests fail for no fault of the code when it is busy. */
async function quiet(ctx, what) {
  const limit = os.cpus().length * 2;
  const deadline = Date.now() + 10 * 60_000;
  if (os.loadavg()[0] <= limit) return;
  ctx.say?.('info', `The machine is busy (load ${os.loadavg()[0].toFixed(0)}); waiting before ${what}`);
  while (os.loadavg()[0] > limit && Date.now() < deadline) await sleep(20_000);
}

const failingFiles = (out) => [
  ...new Set([...out.matchAll(/FAIL\s+(\S+\.test\.[cm]?[jt]sx?)/g)].map((m) => m[1])),
];

async function unitTests(ctx) {
  const timeoutMs = LIMITS.gateTimeoutMinutes * 60_000;
  await quiet(ctx, 'the unit tests');
  let outcome = await run('pnpm', ['test'], { cwd: ctx.cwd, timeoutMs });
  const count = /Tests\s+(?:\d+ failed \| )?(\d+) passed/.exec(outcome.out);
  // A test that fails only for want of time is run again, alone, once the machine is quieter. A real fault fails again.
  for (let again = 0; again < 2 && outcome.code !== 0 && !outcome.timedOut; again++) {
    const files = failingFiles(outcome.out);
    if (!files.length) break;
    await quiet(ctx, 'running the failed tests again');
    const second = await run('pnpm', ['exec', 'vitest', 'run', '--testTimeout=30000', ...files], {
      cwd: ctx.cwd,
      timeoutMs,
    });
    if (second.code === 0) {
      outcome = { code: 0, out: `${outcome.out}\nRe-run alone and passed: ${files.join(', ')}` };
      break;
    }
    outcome = second;
  }
  if (outcome.code === 0 && count && Number(count[1]) < ctx.baselineTests) {
    return {
      code: 1,
      out: `${outcome.out}\nOnly ${count[1]} tests ran; the last phase ended with ${ctx.baselineTests}. Tests must not be removed.`,
    };
  }
  ctx.testCount = count ? Number(count[1]) : ctx.testCount;
  return outcome;
}

async function e2e(ctx) {
  const timeoutMs = LIMITS.gateTimeoutMinutes * 60_000;
  const script = path.join(ORCH_SCRIPTS, 'e2e.mjs');
  await quiet(ctx, 'the browser tests');
  let outcome = await run(
    'node',
    [script, '--cwd', ctx.cwd, '--no-build', '--retries', '1', '--workers', '3'],
    { cwd: ctx.cwd, timeoutMs },
  );
  // Only what failed is run again, one at a time, with the machine quiet. A real fault fails again.
  for (let again = 0; again < 2 && outcome.code !== 0 && !outcome.timedOut; again++) {
    await quiet(ctx, 'running the failed browser tests again');
    const second = await run(
      'node',
      [script, '--cwd', ctx.cwd, '--no-build', '--retries', '1', '--workers', '1', '--last-failed'],
      { cwd: ctx.cwd, timeoutMs },
    );
    if (second.code === 0)
      return { code: 0, out: `${tail(outcome.out, 30)}\nThe failed tests passed when run again alone.` };
    outcome = second;
  }
  return outcome;
}

const wrap = (fn) => async (ctx) => {
  const outcome = await fn(ctx);
  return outcome.code === undefined ? { code: outcome.ok ? 0 : 1, out: outcome.out } : outcome;
};

export const STEPS = [
  { name: 'committed', run: wrap(committed), needs: [] },
  { name: 'static', run: wrap(staticChecks), needs: [] },
  { name: 'typecheck', run: pnpm('typecheck'), needs: [] },
  { name: 'lint', run: pnpm('lint'), needs: [] },
  { name: 'format', run: pnpm('format:check'), needs: [] },
  { name: 'unit tests', run: unitTests, needs: [] },
  { name: 'licences', run: pnpm('check:licenses'), needs: [] },
  { name: 'vectors', run: pnpm('build:vectors', '--check'), needs: [] },
  { name: 'meaning', run: pnpm('check:meaning'), needs: [] },
  { name: 'build', run: pnpm('build'), needs: [] },
  { name: 'bundle', run: pnpm('check:bundle'), needs: ['build'] },
  { name: 'browser tests', run: e2e, needs: ['build', 'typecheck'] },
];

/** ctx: { cwd, base, phase, baselineTests, smoke }. onStep(name, state) is told as each step starts and ends. */
export async function runGate(ctx, { only, onStep } = {}) {
  const results = [];
  for (const step of STEPS) {
    if (only && !only.includes(step.name)) continue;
    const blocked = step.needs.find((need) => results.some((r) => r.name === need && !r.ok));
    if (blocked) {
      results.push({
        name: step.name,
        ok: false,
        seconds: 0,
        tail: `Skipped: ${blocked} failed.`,
        skipped: true,
      });
      continue;
    }
    onStep?.(step.name, 'start');
    const started = Date.now();
    let outcome;
    try {
      outcome = await step.run(ctx);
    } catch (error) {
      outcome = { code: 1, out: String(error.stack ?? error) };
    }
    const ok = outcome.code === 0 && !outcome.timedOut;
    const result = {
      name: step.name,
      ok,
      seconds: Math.round((Date.now() - started) / 1000),
      tail: tail(outcome.out ?? '', 60),
    };
    if (outcome.timedOut)
      result.tail = `Timed out after ${LIMITS.gateTimeoutMinutes} minutes.\n${result.tail}`;
    results.push(result);
    onStep?.(step.name, ok ? 'ok' : 'failed');
  }
  const failed = results.filter((r) => !r.ok && !r.skipped);
  return {
    ok: failed.length === 0,
    steps: results,
    failureText: failed.map((r) => `### ${r.name} failed\n${r.tail}`).join('\n\n'),
  };
}

export async function diffSummary(cwd, base) {
  const stat = await git(cwd, 'diff', '--shortstat', `${base}..HEAD`);
  const count = await git(cwd, 'rev-list', '--count', `${base}..HEAD`);
  return { stat: stat.out.trim(), commits: Number(count.out.trim()) || 0 };
}
