import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { REPO } from './config.mjs';
import { redFlag, runClaude } from './claude.mjs';

// A folder that is the same on every system, so that the red-flag checks read the same paths everywhere.
const WORKTREE = path.join(os.tmpdir(), 'work', 'tree');
// The name that must never appear in a written file, kept in pieces so that it is not in this one.
const OTHER = ['excali', 'draw'].join('');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orch-test-'));
fs.mkdirSync(path.join(dir, '.git'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

/** A stand-in for the `claude` program that prints the events a script gives it, then waits or exits. */
function fake(name: string, lines: object[], then: 'exit' | 'hang' = 'exit') {
  const file = path.join(dir, name);
  const body = `process.stdin.resume();
for (const line of ${JSON.stringify(lines)}) console.log(JSON.stringify(line));
${then === 'hang' ? 'setInterval(() => {}, 1000);' : 'process.exit(0);'}
`;
  fs.writeFileSync(file, body);
  // Run by the runtime that is running this, because a script cannot run itself on Windows.
  return [process.execPath, file];
}

const tool = (name: string, input: object) => ({
  type: 'assistant',
  message: { content: [{ type: 'tool_use', name, input }] },
});
const result = (extra: object = {}) => ({
  type: 'result',
  subtype: 'success',
  is_error: false,
  result: 'all done',
  total_cost_usd: 1.5,
  num_turns: 3,
  ...extra,
});

const go = (bin: string[], watch: object = {}) =>
  runClaude({
    cwd: dir,
    prompt: 'go',
    sessionId: 'abc',
    resume: false,
    settings: path.join(dir, 's.json'),
    logFile: path.join(dir, 'log.jsonl'),
    bin,
    watch: {
      worktree: WORKTREE,
      stallMs: 60_000,
      maxMs: 60_000,
      loopRepeat: 3,
      tickMs: 50,
      say: () => {},
      ...watch,
    },
  });

describe('red flags', () => {
  it('stops writes outside the worktree and forbidden text', () => {
    expect(redFlag({ name: 'Write', input: { file_path: '/etc/hosts', content: 'x' } }, WORKTREE)).toMatch(
      /outside/,
    );
    expect(
      redFlag({ name: 'Edit', input: { file_path: `${WORKTREE}/a.ts`, new_string: OTHER } }, WORKTREE),
    ).toMatch(/forbidden/);
    expect(
      redFlag(
        {
          name: 'Write',
          input: { file_path: `${WORKTREE}/e2e/a.spec.ts`, content: "test.only('x', () => {})" },
        },
        WORKTREE,
      ),
    ).toMatch(/only/);
    expect(
      redFlag({ name: 'Write', input: { file_path: `${WORKTREE}/notes 2.md`, content: 'x' } }, WORKTREE),
    ).toMatch(/stray/);
  });

  it('stops pushes and publishing, and lets ordinary work through', () => {
    expect(redFlag({ name: 'Bash', input: { command: 'git push origin phase-17' } }, WORKTREE)).toMatch(
      /forbidden command/,
    );
    expect(redFlag({ name: 'Bash', input: { command: 'pnpm publish' } }, WORKTREE)).toMatch(
      /forbidden command/,
    );
    expect(
      redFlag(
        { name: 'Edit', input: { file_path: `${WORKTREE}/apps/web/src/a.ts`, new_string: 'const x = 1;' } },
        WORKTREE,
      ),
    ).toBeNull();
    expect(
      redFlag({ name: 'Bash', input: { command: 'git commit -m "Add the picker"' } }, WORKTREE),
    ).toBeNull();
    // Checking that the forbidden name is absent is good work; the gate scans every diff and message for it.
    expect(redFlag({ name: 'Bash', input: { command: `grep -ri ${OTHER} apps docs` } }, WORKTREE)).toBeNull();
  });
});

describe('a supervised session', () => {
  it('reports a finished session with its report and cost', async () => {
    const out = await go(
      fake('ok.mjs', [
        { type: 'system', subtype: 'init' },
        tool('Read', { file_path: `${WORKTREE}/a` }),
        result(),
      ]),
    );
    expect(out).toMatchObject({ reason: 'done', result: 'all done', cost: 1.5, turns: 3 });
  });

  it('ends a session at once when it writes forbidden text', async () => {
    const bin = fake(
      'flag.mjs',
      [tool('Write', { file_path: `${WORKTREE}/a.md`, content: `see ${OTHER}` })],
      'hang',
    );
    const out = await go(bin);
    expect(out.reason).toBe('redflag');
  });

  it('ends a session that repeats one call', async () => {
    const same = tool('Bash', { command: 'pnpm test' });
    const out = await go(fake('loop.mjs', [same, same, same, same], 'hang'));
    expect(out.reason).toBe('redflag');
    expect(out.detail).toMatch(/repeats/);
  });

  it('tells a spent budget, a usage limit and a silent session apart', async () => {
    const budget = await go(
      fake('budget.mjs', [result({ is_error: true, subtype: 'error_max_budget_usd', result: '' })]),
    );
    expect(budget.reason).toBe('budget');
    const limit = await go(
      fake('limit.mjs', [
        result({ is_error: true, subtype: 'error', result: 'usage limit reached', api_error_status: 429 }),
      ]),
    );
    expect(limit.reason).toBe('ratelimit');
    const silent = await go(fake('silent.mjs', [], 'hang'), { stallMs: 100 });
    expect(silent.reason).toBe('stall');
  });

  it("never runs inside the maintainer's own folder", async () => {
    const out = await runClaude({
      cwd: REPO,
      prompt: 'go',
      sessionId: 'abc',
      resume: false,
      settings: 's.json',
      logFile: path.join(dir, 'never.jsonl'),
      bin: fake('never.mjs', [result()]),
      watch: { worktree: REPO },
    });
    expect(out.reason).toBe('error');
    expect(out.detail).toMatch(/refusing/);
  });

  it('treats a session that finished and keeps talking as done, with its longest report', async () => {
    const report = 'The report. '.repeat(200);
    const talk = (text: string) => ({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
    const bin = fake(
      'idle.mjs',
      [talk(report), talk('Nothing to act on.'), talk('Nothing to act on.'), talk('Nothing to act on.')],
      'hang',
    );
    const out = await go(bin, { idleMs: 100 });
    expect(out.reason).toBe('idle');
    expect(out.result).toBe(report);
  });

  it('stops when asked to', async () => {
    const out = await go(fake('stop.mjs', [], 'hang'), { stopRequested: () => true });
    expect(out.reason).toBe('stopped');
  });
});
