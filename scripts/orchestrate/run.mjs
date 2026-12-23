#!/usr/bin/env node
// Builds phases 17, 18 and 19 without anyone at the keyboard, and supervises the work as it goes.
// See scripts/orchestrate/README.md. Commands: start | run | status | stop | smoke | help
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runClaude } from './claude.mjs';
import {
  LIMITS,
  ORCH_SCRIPTS,
  PHASES,
  REPO,
  SMOKE_PHASE,
  STATE_DIR,
  WORKTREE,
  reviewerSettings,
  workerPrompt,
  workerSettings,
} from './config.mjs';
import { diffSummary, runGate } from './gate.mjs';
import { review, reviewFeedback } from './review.mjs';
import { Status } from './status.mjs';
import { clip, git, gitOut, isAlive, notify, readJson, run, sleep, stamp, tail, writeJson } from './util.mjs';

const BASELINE_TESTS = 1122; // where phase 16 ended (docs/PLAN.md)
const E2E = path.join(ORCH_SCRIPTS, 'e2e.mjs');

const VALUE_OPTIONS = new Map([
  ['--phases', ['phases', (v) => v.split(',').map(Number)]],
  ['--base', ['base', String]],
  ['--model', ['model', String]],
  ['--reviewer-model', ['reviewerModel', String]],
  ['--effort', ['effort', String]],
  ['--budget', ['budget', Number]],
  ['--max-attempts', ['maxAttempts', Number]],
  ['--reserve', ['reserve', Number]],
  ['--claude-bin', ['bin', String]],
]);
const FLAG_OPTIONS = new Map([
  ['--no-review', 'noReview'],
  ['--fresh', 'fresh'],
  ['--dry-run', 'dryRun'],
  ['--open', 'open'],
]);

function parseArgs(argv) {
  const args = { _: [], phases: [17, 18, 19] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (VALUE_OPTIONS.has(a)) {
      const [key, convert] = VALUE_OPTIONS.get(a);
      args[key] = convert(argv[++i]);
    } else if (FLAG_OPTIONS.has(a)) args[FLAG_OPTIONS.get(a)] = true;
    else if (a.startsWith('--')) throw new Error(`Unknown option ${a}`);
    else args._.push(a);
  }
  return args;
}

function makeCtx(args, smoke) {
  const stateDir = smoke ? path.join(STATE_DIR, 'smoke') : STATE_DIR;
  fs.mkdirSync(stateDir, { recursive: true });
  const status = new Status(stateDir);
  return {
    args,
    smoke,
    stateDir,
    worktree: smoke ? `${WORKTREE}-smoke` : WORKTREE,
    logDir: path.join(stateDir, 'logs'),
    status,
    bin: args.bin ?? process.env.ORCH_CLAUDE_BIN ?? 'claude',
    stopFile: path.join(STATE_DIR, 'STOP'),
    stopSoft: null,
    interrupted: false,
  };
}

const say = (ctx, kind, text) => ctx.status.log(kind, text);

// ---------------------------------------------------------------- preflight and worktree

async function preflight(ctx) {
  const problems = [];
  const warnings = [];
  const version = await run(ctx.bin, ['--version'], { cwd: os.tmpdir() });
  if (version.code !== 0) problems.push(`Cannot run "${ctx.bin} --version": ${clip(version.out, 200)}`);
  const pnpm = await run('pnpm', ['--version']);
  if (pnpm.code !== 0) problems.push('pnpm is not available (expected in ~/.local/node/bin).');
  if (!fs.existsSync(path.join(REPO, 'PROMPT.md')))
    problems.push('PROMPT.md is missing from the repository folder; the workers need it.');
  const base = ctx.args.base ?? ((await branchExists('phase-16')) ? 'phase-16' : 'main');
  ctx.base = base;
  if (!(await branchExists(base))) problems.push(`Base branch "${base}" does not exist.`);
  const df = await run('df', ['-k', path.dirname(REPO)]);
  const free = Number(df.out.trim().split('\n').pop().split(/\s+/)[3]) / 1024 / 1024;
  if (free < 10) problems.push(`Only ${free.toFixed(1)} GB of disk is free; 10 GB are needed.`);
  if (!ctx.smoke) {
    const exists = await Promise.all(ctx.args.phases.map((n) => branchExists(PHASES[n]?.branch ?? '?')));
    ctx.args.phases.forEach((n, i) => {
      if (!PHASES[n]) problems.push(`There is no phase ${n} in config.mjs.`);
      else if (exists[i] && !ctx.status.data.phases[n] && ctx.status.data.run.prepared !== PHASES[n].branch)
        problems.push(
          `Branch ${PHASES[n].branch} already exists and the orchestrator did not make it. Rename it, or use --fresh after checking it is not needed.`,
        );
    });
  }
  const port = await run('lsof', ['-nP', '-iTCP:4173', '-sTCP:LISTEN']);
  if (port.out.includes('LISTEN'))
    warnings.push(
      'Something is serving on port 4173 (your preview). That is fine: the browser tests use free ports and leave it alone.',
    );
  return { problems, warnings, claude: version.out.trim() };
}

async function branchExists(name) {
  return (await git(REPO, 'rev-parse', '--verify', '--quiet', `refs/heads/${name}`)).code === 0;
}

async function ensureWorktree(ctx, firstBranch) {
  if (!fs.existsSync(path.join(ctx.worktree, '.git'))) {
    const exists = await branchExists(firstBranch);
    const addArgs = exists
      ? ['worktree', 'add', ctx.worktree, firstBranch]
      : ['worktree', 'add', '-b', firstBranch, ctx.worktree, ctx.base];
    await gitOut(REPO, ...addArgs);
    say(ctx, 'info', `Made the worktree ${ctx.worktree} on ${firstBranch}`);
    if (!ctx.smoke) ctx.status.update((d) => (d.run.prepared = firstBranch));
  }
  // Things git does not track that the build and the specification need.
  const copies = ['PROMPT.md', 'apps/web/public/models', 'apps/web/public/ort'];
  for (const rel of copies) {
    const from = path.join(REPO, rel);
    const to = path.join(ctx.worktree, rel);
    if (fs.existsSync(from) && !fs.existsSync(to)) {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.cpSync(from, to, { recursive: true });
    }
  }
  if (ctx.smoke) return;
  const lockHash = (await run('shasum', [path.join(ctx.worktree, 'pnpm-lock.yaml')])).out.split(' ')[0];
  const marker = path.join(ctx.worktree, 'node_modules', '.orch-installed');
  if (!fs.existsSync(marker) || fs.readFileSync(marker, 'utf8') !== lockHash) {
    say(ctx, 'info', 'Installing dependencies in the worktree');
    ctx.status.update((d) => (d.run.message = 'installing dependencies'));
    let install = await run('pnpm', ['install', '--frozen-lockfile', '--prefer-offline'], {
      cwd: ctx.worktree,
      timeoutMs: 15 * 60_000,
    });
    if (install.code !== 0) throw new Error(`pnpm install failed:\n${tail(install.out, 20)}`);
    fs.writeFileSync(marker, lockHash);
  }
}

// ---------------------------------------------------------------- one try of the worker, with supervision

function watcher(ctx, phaseNumber) {
  let lastBeat = 0;
  let busy = false;
  return {
    worktree: ctx.worktree,
    stallMs: LIMITS.stallMinutes * 60_000,
    idleMs: 5 * 60_000,
    maxMs: LIMITS.attemptHours * 3_600_000,
    loopRepeat: LIMITS.loopRepeat,
    say: (kind, text) => say(ctx, kind, text),
    stopRequested: () => ctx.interrupted || fs.existsSync(ctx.stopFile) || Boolean(ctx.stopSoft),
    limits: (info) => {
      const windows = info.unifiedWindows ?? {};
      ctx.status.data.limits = {
        sevenDay: windows.seven_day?.utilization ?? ctx.status.data.limits?.sevenDay,
        fiveHour: windows.five_hour?.utilization ?? ctx.status.data.limits?.fiveHour,
        sevenDayResets: windows.seven_day?.resetsAt,
      };
      const used = windows.seven_day?.utilization ?? 0;
      if (used >= 1 - (ctx.args.reserve ?? 0.05) && !ctx.smoke)
        ctx.stopSoft = `The weekly usage limit is ${Math.round(used * 100)}% used; stopping to keep the reserve.`;
    },
    tick: () => {
      ctx.status.render(true);
      if (busy || Date.now() - lastBeat < 60_000 || !ctx.base) return;
      busy = true;
      lastBeat = Date.now();
      const ps = ctx.status.phase(phaseNumber);
      diffSummary(ctx.worktree, ps.base ?? ctx.base)
        .then((d) =>
          ctx.status.update((data) =>
            Object.assign(data.phases[phaseNumber], { diff: d.stat, commits: d.commits }),
          ),
        )
        .catch(() => {})
        .finally(() => (busy = false));
    },
  };
}

async function waitForReset(ctx, outcome) {
  const windows = outcome.limit?.unifiedWindows ?? {};
  const blocked = Object.values(windows).find((w) => w.status === 'rejected') ?? windows.five_hour;
  const resetAt = (blocked?.resetsAt ?? outcome.limit?.resetsAt ?? Date.now() / 1000 + 1800) * 1000 + 60_000;
  const hours = (resetAt - Date.now()) / 3_600_000;
  if (hours > 9)
    return {
      paused: `The usage limit resets at ${new Date(resetAt).toLocaleString()}; run "start" again after that.`,
    };
  say(ctx, 'info', `Usage limit reached; waiting until ${new Date(resetAt).toLocaleTimeString()}`);
  ctx.status.update(
    (d) =>
      (d.run.message = `waiting for the usage limit to reset at ${new Date(resetAt).toLocaleTimeString()}`),
  );
  while (Date.now() < resetAt) {
    if (ctx.interrupted || fs.existsSync(ctx.stopFile)) return { stopped: true };
    await sleep(15_000);
    ctx.status.render(true);
  }
  return {};
}

/** One session of the worker, with its cost taken into the status. */
async function session(ctx, n, ps, prompt) {
  const resume = Boolean(ps.sessionId);
  ps.sessionId ??= randomUUID();
  ctx.status.update((d) => Object.assign(d.phases[n], { sessionId: ps.sessionId, status: 'working' }));
  const outcome = await runClaude({
    cwd: ctx.worktree,
    prompt,
    sessionId: ps.sessionId,
    resume,
    settings: path.join(ctx.stateDir, 'worker-settings.json'),
    permissionMode: 'acceptEdits',
    model: ctx.args.model ?? (ctx.smoke ? 'haiku' : undefined),
    effort: ctx.args.effort,
    budgetUsd: ctx.args.budget ?? (ctx.smoke ? 1 : LIMITS.workerBudgetUsd),
    logFile: path.join(ctx.logDir, `phase-${n}-try-${ps.attempt}.jsonl`),
    bin: ctx.bin,
    watch: watcher(ctx, n),
  });
  ctx.status.update((d) => {
    d.phases[n].cost += outcome.cost;
    d.run.cost = (d.run.cost ?? 0) + outcome.cost;
  });
  return outcome;
}

/** What to tell a worker whose session ended for a reason that was not its finishing. */
function restartPrompt(outcome) {
  if (outcome.reason === 'redflag')
    return `STOP. The orchestrator ended your last action because it ${outcome.detail}. Undo it if it did any harm (git status will show), do not do it again, and carry on with the phase.`;
  return `Your session ended (${outcome.reason}: ${outcome.detail}). Run git status and git log to see where you got to, then carry on with the phase, committing as you go.`;
}

async function work(ctx, n, phase, ps, prompt) {
  let restarts = 0;
  const report = ps.report ?? '';
  for (;;) {
    const outcome = await session(ctx, n, ps, prompt);
    if (outcome.reason === 'done' || outcome.reason === 'idle')
      return { ok: true, report: outcome.result || report };
    if (outcome.reason === 'stopped') return { stopped: ctx.stopSoft ?? 'Stopped on request.' };
    if (outcome.reason === 'ratelimit') {
      const waited = await waitForReset(ctx, outcome);
      if (waited.stopped || waited.paused) return { stopped: waited.paused ?? 'Stopped on request.' };
      prompt = 'The usage limit has reset. Carry on where you stopped.';
      continue;
    }
    if (outcome.reason === 'budget')
      return {
        ok: false,
        why: 'The spending limit for one try was reached before you finished. Finish the remaining work efficiently: commit what passes first.',
      };
    if (++restarts > 3)
      return {
        ok: false,
        why: `The session ended ${restarts} times in a row: ${outcome.reason} ${outcome.detail}`,
      };
    say(ctx, 'flag', `Restarting the worker (${outcome.reason}: ${outcome.detail})`);
    prompt = restartPrompt(outcome);
  }
}

// ---------------------------------------------------------------- one phase

async function switchToBranch(ctx, phase) {
  const current = await gitOut(ctx.worktree, 'rev-parse', '--abbrev-ref', 'HEAD');
  if (current === phase.branch) return;
  const exists =
    (await git(ctx.worktree, 'rev-parse', '--verify', '--quiet', `refs/heads/${phase.branch}`)).code === 0;
  await gitOut(ctx.worktree, 'switch', ...(exists ? [phase.branch] : ['-c', phase.branch]));
}

/** What the worker is told at the start of a try. */
function attemptPrompt(ps, n, phase, feedback) {
  if (!ps.sessionId) return workerPrompt(phase, E2E);
  if (feedback)
    return `The orchestrator checked your phase ${n} work and it is not accepted yet. Fix every problem below, re-run the failing checks yourself, commit with explicit paths, keep docs/PLAN.md and docs/DECISIONS.md true, leave the tree clean, and end with your report.\n\n${feedback}`;
  return 'The run was interrupted. Run git status and git log to see where you got to, then carry on with the phase and finish with your report.';
}

/** Runs the checks on the work. Resolves { feedback } (null when every check passed) and the count of tests seen. */
async function gatePhase(ctx, n, ps, report) {
  ctx.status.update((d) => Object.assign(d.phases[n], { status: 'gating', gate: [], report }));
  const gateCtx = {
    say: (kind, text) => say(ctx, kind, text),
    cwd: ctx.worktree,
    base: ps.base,
    phase: n,
    smoke: ctx.smoke,
    baselineTests: ctx.status.data.run.testCount ?? BASELINE_TESTS,
  };
  const gate = await runGate(gateCtx, {
    only: ctx.smoke ? ['committed', 'static'] : undefined,
    onStep: (name, state) => {
      say(ctx, state === 'failed' ? 'error' : 'info', `Check "${name}": ${state}`);
      ctx.status.update((d) => {
        if (state === 'start') d.phases[n].gate.push({ name, ok: null });
      });
    },
  });
  ctx.status.update((d) => (d.phases[n].gate = gate.steps));
  if (gate.ok) return { feedback: null, testCount: gateCtx.testCount };
  const failed = gate.steps
    .filter((s) => !s.ok)
    .map((s) => s.name)
    .join(', ');
  say(ctx, 'error', `Try ${ps.attempt}: checks failed (${failed})`);
  return { feedback: gate.failureText };
}

/** Has the independent reviewer look at the work. Resolves the feedback for the worker, or null when it is accepted. */
async function reviewPhase(ctx, n, phase, ps) {
  ctx.status.update((d) => (d.phases[n].status = 'reviewing'));
  const verdict = await review({
    cwd: ctx.worktree,
    base: ps.base,
    phase: n,
    phaseSpec: phase,
    shotsDir: path.join(ctx.stateDir, 'shots', `phase-${n}`),
    settings: path.join(ctx.stateDir, 'reviewer-settings.json'),
    permissionMode: 'dontAsk',
    model: ctx.args.reviewerModel ?? (ctx.smoke ? 'haiku' : undefined),
    budgetUsd: ctx.smoke ? 1 : LIMITS.reviewerBudgetUsd,
    bin: ctx.bin,
    logDir: ctx.logDir,
    previousIssues: ps.review?.issues?.filter((i) => i.severity !== 'minor'),
    noServer: ctx.smoke,
    say: (kind, text) => say(ctx, kind, text),
    watch: { ...watcher(ctx, n), maxMs: 40 * 60_000 },
  });
  ctx.status.update((d) => {
    d.phases[n].review = { verdict: verdict.verdict, summary: verdict.summary, issues: verdict.issues };
    d.phases[n].cost += verdict.cost;
    d.run.cost = (d.run.cost ?? 0) + verdict.cost;
  });
  if (verdict.unreadable) {
    say(
      ctx,
      'flag',
      `The reviewer gave no readable verdict (${verdict.summary}); continuing on the checks alone.`,
    );
    return null;
  }
  if (verdict.ok) return null;
  const problems = verdict.issues.filter((i) => i.severity !== 'minor').length;
  say(ctx, 'error', `Try ${ps.attempt}: the reviewer found ${problems} problems`);
  return `An independent reviewer looked at the code and the running app and found these problems:\n${reviewFeedback(verdict)}`;
}

/** Writes the report of a phase that was accepted and marks it so. */
async function acceptPhase(ctx, n, phase, ps, testCount) {
  const head = await gitOut(ctx.worktree, 'rev-parse', '--short', 'HEAD');
  const summary = await diffSummary(ctx.worktree, ps.base);
  fs.mkdirSync(path.join(ctx.stateDir, 'reports'), { recursive: true });
  fs.writeFileSync(
    path.join(ctx.stateDir, 'reports', `phase-${n}.md`),
    `# Phase ${n}: ${phase.title}\n\nBranch ${phase.branch} at ${head}. ${summary.commits} commits, ${summary.stat}.\n\n${ps.report}\n`,
  );
  ctx.status.update((d) => {
    Object.assign(d.phases[n], {
      status: 'passed',
      commit: head,
      commits: summary.commits,
      diff: summary.stat,
      note: 'Accepted by the checks and the reviewer.',
      finishedAt: stamp(),
    });
    if (testCount) d.run.testCount = testCount;
  });
  say(ctx, 'info', `Phase ${n} accepted at ${head}`);
  return { state: 'passed' };
}

async function runPhase(ctx, n, phase) {
  const ps = ctx.status.phase(n);
  const first = ps.status === 'pending';
  await switchToBranch(ctx, phase);
  ps.base ??= await gitOut(ctx.worktree, 'rev-parse', 'HEAD');
  ctx.base = ps.base;
  ctx.status.update((d) => {
    Object.assign(d.phases[n], {
      title: phase.title,
      status: 'working',
      base: ps.base,
      startedAt: d.phases[n].startedAt ?? stamp(),
    });
    d.run.message = `phase ${n}: ${phase.title}`;
  });
  say(ctx, 'info', `${first ? 'Starting' : 'Resuming'} phase ${n} on ${phase.branch}`);

  let feedback = ps.feedback ?? null;
  const maxAttempts = ctx.args.maxAttempts ?? LIMITS.maxAttempts;
  while (ps.attempt < maxAttempts) {
    // Picking up an interrupted try is not a new try.
    if (!(ps.sessionId && !feedback && ps.attempt > 0)) ps.attempt += 1;
    const prompt = attemptPrompt(ps, n, phase, feedback);
    ctx.status.update((d) => (d.phases[n].attempt = ps.attempt));

    const worked = await work(ctx, n, phase, ps, prompt);
    if (worked.stopped) return { state: 'stopped', message: worked.stopped };
    if (!worked.ok) {
      feedback = worked.why;
      ps.feedback = feedback;
      say(ctx, 'error', `Try ${ps.attempt} did not finish: ${feedback}`);
      continue;
    }
    ps.report = worked.report;

    const checked = await gatePhase(ctx, n, ps, worked.report);
    feedback = checked.feedback ?? (ctx.args.noReview ? null : await reviewPhase(ctx, n, phase, ps));
    ps.feedback = feedback;
    if (feedback) continue;
    return acceptPhase(ctx, n, phase, ps, checked.testCount);
  }
  ctx.status.update((d) =>
    Object.assign(d.phases[n], { status: 'failed', note: `Not accepted after ${ps.attempt} tries.` }),
  );
  return { state: 'failed', message: `Phase ${n} was not accepted after ${ps.attempt} tries.` };
}

// ---------------------------------------------------------------- the run

function handoff(ctx, list) {
  const { phases, run: info } = ctx.status.data;
  const lines = [
    `# Orchestrator hand-off`,
    '',
    `State: **${info.state}**. ${info.message ?? ''}`,
    `Spent about $${Number(info.cost ?? 0).toFixed(2)}. Worktree: ${ctx.worktree}`,
    '',
  ];
  for (const n of list) {
    const p = phases[n];
    if (!p) continue;
    const at = p.commit ? ` at ${p.commit}` : '';
    lines.push(
      `## Phase ${n}: ${p.title ?? ''}`,
      `Status: ${p.status}. Branch ${PHASES[n].branch}${at}. ${p.diff ?? ''}`,
      '',
    );
    if (p.status !== 'passed' && p.feedback)
      lines.push('Last problem found:', '```', clip(p.feedback, 3000), '```', '');
    const minors = (p.review?.issues ?? []).filter((i) => i.severity === 'minor');
    if (minors.length)
      lines.push('Polish the reviewer noted:', ...minors.map((i) => `- ${i.where}: ${i.problem}`), '');
    lines.push('Needs you:', ...PHASES[n].needsHuman.map((h) => `- ${h}`), '');
    if (p.report) lines.push('Worker report:', '', p.report, '');
  }
  lines.push(
    '## To take the work',
    '',
    `The branches are chained (each starts from the one before). From the main folder: \`git log --oneline ${PHASES[list[0]].branch}\`, review, then merge ${PHASES[list.at(-1)].branch} into the branch you want. Remove the worktree afterwards with \`git worktree remove ${ctx.worktree}\`.`,
    'Nothing was pushed, tagged or published.',
  );
  fs.writeFileSync(path.join(ctx.stateDir, 'HANDOFF.md'), `${lines.join('\n')}\n`);
}

async function dryRun(ctx) {
  const pre = await preflight(ctx);
  console.log(
    `Claude: ${pre.claude}\nBase branch: ${ctx.base}\nWorktree: ${ctx.worktree}\nPhases: ${ctx.args.phases.join(', ')}`,
  );
  for (const w of pre.warnings) console.log(`note: ${w}`);
  for (const p of pre.problems) console.log(`PROBLEM: ${p}`);
  console.log(pre.problems.length ? 'Not ready.' : 'Ready.');
  if (pre.problems.length) process.exitCode = 1;
}

/** Checks the settings and the worktree, then builds each phase in turn. Resolves how the run ended. */
async function buildPhases(ctx, smoke, list) {
  const pre = await preflight(ctx);
  for (const w of pre.warnings) say(ctx, 'info', w);
  if (pre.problems.length) throw new Error(`Cannot start:\n- ${pre.problems.join('\n- ')}`);
  say(ctx, 'info', `Using ${pre.claude}; base branch ${ctx.base}`);
  writeJson(path.join(ctx.stateDir, 'worker-settings.json'), workerSettings());
  writeJson(
    path.join(ctx.stateDir, 'reviewer-settings.json'),
    reviewerSettings(path.join(ORCH_SCRIPTS, 'shoot.mjs')),
  );
  const defs = smoke ? { smoke: SMOKE_PHASE } : PHASES;
  await ensureWorktree(ctx, defs[list[0]].branch);
  for (const n of list) {
    if (ctx.status.phase(n).status === 'passed') continue;
    const outcome = await runPhase(ctx, n, defs[n]);
    if (outcome.state === 'stopped' || outcome.state === 'failed')
      return { state: outcome.state, message: outcome.message };
  }
  return { state: 'done', message: 'All phases accepted.' };
}

async function runAll(ctx, smoke) {
  if (ctx.args.dryRun) return dryRun(ctx);
  const lockFile = path.join(STATE_DIR, 'lock.json');
  const lock = readJson(lockFile, null);
  if (lock && lock.pid !== process.pid && isAlive(lock.pid))
    throw new Error(`Another orchestrator is running (pid ${lock.pid}). Use "stop" first.`);
  writeJson(lockFile, { pid: process.pid, at: stamp() });
  fs.rmSync(ctx.stopFile, { force: true });
  const list = smoke ? ['smoke'] : ctx.args.phases;
  ctx.status.update((d) =>
    Object.assign(d.run, {
      state: 'running',
      pid: process.pid,
      started: d.run.started ?? stamp(),
      message: 'starting',
    }),
  );
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => (ctx.interrupted = true));

  let final;
  try {
    final = await buildPhases(ctx, smoke, list);
  } catch (error) {
    final = { state: 'failed', message: String(error.message ?? error) };
    say(ctx, 'error', final.message);
  } finally {
    ctx.status.update((d) => Object.assign(d.run, final, { finished: stamp() }));
    ctx.status.render(true);
    if (!smoke) handoff(ctx, list);
    fs.rmSync(lockFile, { force: true });
    fs.rmSync(ctx.stopFile, { force: true });
  }
  notify('Aakar orchestrator', `${final.state}: ${final.message}`);
  console.log(`${final.state}: ${final.message}\nDashboard: ${path.join(ctx.stateDir, 'dashboard.html')}`);
  if (final.state === 'failed') process.exitCode = 1;
}

async function smokeTest(args) {
  const ctx = makeCtx({ ...args, noReview: args.noReview ?? false }, true);
  ctx.status.data = { run: {}, phases: {}, activity: [], limits: {} };
  fs.rmSync(ctx.worktree, { recursive: true, force: true });
  await git(REPO, 'worktree', 'prune');
  await git(REPO, 'branch', '-D', SMOKE_PHASE.branch);
  await runAll(ctx, true);
  const p = ctx.status.data.phases.smoke;
  console.log(p ? `smoke phase: ${p.status}, $${p.cost.toFixed(3)}` : 'smoke phase did not start');
  await git(REPO, 'worktree', 'remove', '--force', ctx.worktree);
  await git(REPO, 'branch', '-D', SMOKE_PHASE.branch);
  if (p?.status !== 'passed') process.exitCode = 1;
}

async function prepare(args) {
  const ctx = makeCtx(args, false);
  const pre = await preflight(ctx);
  if (pre.problems.length) throw new Error(`Cannot prepare:\n- ${pre.problems.join('\n- ')}`);
  await ensureWorktree(ctx, PHASES[args.phases[0]].branch);
  ctx.status.update((d) => Object.assign(d.run, { state: 'ready', message: 'worktree prepared; run start' }));
  console.log(`The worktree is ready: ${ctx.worktree}`);
}

/** Runs the whole gate on a commit known to be good (the last commit of the base branch), to prove the gate itself works. */
async function selftest(args) {
  const ctx = makeCtx(args, false);
  if (!fs.existsSync(path.join(ctx.worktree, '.git'))) throw new Error('Run "prepare" first.');
  const phase = args.phases.length === 1 ? args.phases[0] : 16;
  const base = await gitOut(ctx.worktree, 'rev-parse', 'HEAD~1');
  const gate = await runGate(
    { cwd: ctx.worktree, base, phase, baselineTests: 1000 },
    { onStep: (name, state) => console.log(`${new Date().toISOString().slice(11, 19)} ${name}: ${state}`) },
  );
  for (const step of gate.steps)
    console.log(`${step.ok ? 'ok    ' : 'FAILED'} ${step.name} (${step.seconds}s)`);
  if (!gate.ok) console.log(`\n${gate.failureText}`);
  process.exitCode = gate.ok ? 0 : 1;
}

function printStatus() {
  const s = readJson(path.join(STATE_DIR, 'status.json'), null);
  if (!s) return console.log('Nothing has run yet.');
  const alive = s.run.pid && isAlive(s.run.pid);
  const running = alive ? ` (pid ${s.run.pid} is running)` : '';
  console.log(`State: ${s.run.state}${running}. ${s.run.message ?? ''}`);
  console.log(`Spent $${Number(s.run.cost ?? 0).toFixed(2)}; updated ${s.run.updated}`);
  for (const [n, p] of Object.entries(s.phases))
    console.log(`  phase ${n}: ${p.status}, try ${p.attempt}, ${p.commits ?? 0} commits ${p.diff ?? ''}`);
  for (const a of s.activity.slice(-8)) console.log(`  ${a.at.slice(11, 19)} ${a.text}`);
  console.log(`Dashboard: ${path.join(STATE_DIR, 'dashboard.html')}`);
}

const HELP = `usage: node scripts/orchestrate/run.mjs <command> [options]
  start    run in the background (keeps the Mac awake) and open the dashboard
  run      run in this terminal
  status   what is happening now        stop   finish the current step safely and stop (resume with start)
  prepare  make the worktree and install dependencies now (start does this anyway)
  selftest run every check on phase 16, which is known to be good, to prove the checks work
  smoke    a two-minute trial of the whole setup on a throwaway branch, using a small model
options: --phases 17,18,19  --base <branch>  --model <m>  --reviewer-model <m>  --effort <level>
         --budget <usd per try>  --max-attempts <n>  --reserve <0.05>  --no-review  --fresh  --dry-run`;

/** Runs the whole thing apart from this terminal, with the programs that keep the Mac awake and open the dashboard. */
function startInBackground(args) {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  const out = fs.openSync(path.join(STATE_DIR, 'run.log'), 'a');
  const rest = process.argv.slice(3);
  const child = spawn(
    '/usr/bin/caffeinate',
    ['-i', process.execPath, path.join(ORCH_SCRIPTS, 'run.mjs'), 'run', ...rest],
    { detached: true, stdio: ['ignore', out, out], cwd: REPO },
  );
  child.unref();
  console.log(
    `Started (pid ${child.pid}). Watch:  open ${path.join(STATE_DIR, 'dashboard.html')}\nStop:   node scripts/orchestrate/run.mjs stop\nLog:    ${path.join(STATE_DIR, 'run.log')}`,
  );
  if (args.open)
    spawn('/usr/bin/open', [path.join(STATE_DIR, 'dashboard.html')], { stdio: 'ignore' }).unref();
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const command = args._[0] ?? 'help';
  if (command === 'status') return printStatus();
  if (command === 'stop') {
    fs.mkdirSync(STATE_DIR, { recursive: true });
    fs.writeFileSync(path.join(STATE_DIR, 'STOP'), stamp());
    return console.log('Asked it to stop; it ends the current step within a minute. Start again to resume.');
  }
  if (command === 'smoke') return smokeTest(args);
  if (command === 'prepare') return prepare(args);
  if (command === 'selftest') return selftest(args);
  if (command === 'start') return startInBackground(args);
  if (command === 'run') {
    if (args.fresh) fs.rmSync(STATE_DIR, { recursive: true, force: true });
    return runAll(makeCtx(args, false), false);
  }
  console.log(HELP);
}

try {
  await main();
} catch (error) {
  console.error(error.message ?? error);
  process.exit(1);
}
