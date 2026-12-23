// Runs one headless Claude Code session and watches it as it works.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { FORBIDDEN, REPO } from './config.mjs';
import { clip, envFor, sleep, stamp, tail } from './util.mjs';

const oneLine = (text) => text.replace(/\s+/g, ' ').trim();

function describe(block) {
  const input = block.input ?? {};
  switch (block.name) {
    case 'Bash':
      return `Bash: ${clip(oneLine(input.command ?? ''), 160)}`;
    case 'Edit':
    case 'Write':
    case 'Read':
      return `${block.name} ${path.basename(input.file_path ?? '')}`;
    default:
      return `${block.name} ${clip(oneLine(JSON.stringify(input)), 100)}`;
  }
}

/** Why a write should stop the worker at once, or null. */
function writeFlag(input, worktree) {
  // Both sides are resolved so that a worktree given in the form of one system's paths is judged on another's.
  const root = path.resolve(worktree);
  const target = path.resolve(root, input.file_path ?? input.notebook_path ?? '');
  if (target !== root && !target.startsWith(root + path.sep)) return `writes outside the worktree: ${target}`;
  const added = `${input.content ?? ''}\n${input.new_string ?? ''}`;
  const forbidden = FORBIDDEN.find((pattern) => pattern.test(added) || pattern.test(target));
  if (forbidden) return `writes forbidden text (${forbidden})`;
  if (/\.(spec|test)\.[tj]sx?$/.test(target) && /\b(test|it|describe)\.only\(/.test(added))
    return 'adds .only to a test';
  if (/ \d\.[a-z]+$/.test(target)) return `creates a stray copy: ${path.basename(target)}`;
  return null;
}

/** Why a tool call should stop the worker at once, or null. */
export function redFlag(block, worktree) {
  const input = block.input ?? {};
  if (['Edit', 'Write', 'NotebookEdit'].includes(block.name)) return writeFlag(input, worktree);
  // A command that merely names the forbidden word (a grep proving it is absent) is good work; the gate scans every
  // diff, file name and commit message for it.
  const command = input.command ?? '';
  if (
    block.name === 'Bash' &&
    /\bgit\s+push\b|\b(npm|pnpm)\s+publish\b|--no-verify|\bgit\s+tag\b/.test(command)
  )
    return `runs a forbidden command: ${clip(command, 80)}`;
  return null;
}

/**
 * options: cwd, prompt, sessionId, resume, settings, model, effort, budgetUsd, logFile, bin,
 * watch: { worktree, stallMs, maxMs, loopRepeat, say(kind, text), limits(info), tick(), stopRequested() }
 * Resolves { reason: done | error | budget | ratelimit | stall | timeout | redflag | stopped, ... } and never rejects.
 */
export function runClaude(options) {
  const { cwd, prompt, sessionId, resume, settings, model, effort, budgetUsd, logFile, watch } = options;
  const args = [
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
    '--settings',
    settings,
    '--strict-mcp-config',
  ];
  args.push(resume ? '--resume' : '--session-id', sessionId);
  if (options.permissionMode) args.push('--permission-mode', options.permissionMode);
  if (model) args.push('--model', model);
  if (effort) args.push('--effort', effort);
  if (budgetUsd) args.push('--max-budget-usd', String(budgetUsd));

  // The maintainer's own folder is never a place for an unattended session to work.
  if (path.resolve(cwd) === REPO || !fs.existsSync(path.join(cwd, '.git'))) {
    return Promise.resolve({
      reason: 'error',
      detail: `refusing to run in ${cwd}: it is not a separate git worktree`,
      sessionId,
      result: '',
      cost: 0,
      turns: 0,
      subtype: '',
      limit: null,
      stderr: '',
    });
  }
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  const log = fs.createWriteStream(logFile, { flags: 'a' });
  log.write(`${JSON.stringify({ type: 'orchestrator', at: stamp(), args: args.slice(0, -1), resume })}\n`);

  return new Promise((resolve) => {
    // A program may be given as a list, such as a runtime and a script for it, which also works where a script cannot run itself.
    const [program, ...leading] = [options.bin ?? 'claude'].flat();
    const child = spawn(program, [...leading, ...args], {
      cwd,
      env: envFor(cwd, options.env),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let result = null;
    let lastLimit = null;
    let lastEvent = Date.now();
    const startedAt = Date.now();
    let stderr = '';
    let buffer = '';
    let stopping = null;
    let lastCall = '';
    let repeats = 0;
    let finished = false;
    let lastToolAt = Date.now();
    let talkedSinceTool = 0;
    let longest = '';
    let lastBig = '';

    const finish = (reason, detail = '') => {
      if (finished) return;
      finished = true;
      clearInterval(timer);
      log.end();
      resolve({
        reason,
        detail,
        sessionId,
        result: result?.result ?? (reason === 'idle' ? lastBig || longest : ''),
        cost: result?.total_cost_usd ?? 0,
        turns: result?.num_turns ?? 0,
        subtype: result?.subtype ?? '',
        limit: lastLimit,
        stderr: tail(stderr, 15),
      });
    };

    const stop = (reason, detail) => {
      if (stopping) return;
      stopping = { reason, detail };
      watch.say('flag', `${reason}: ${detail}`);
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 8000).unref();
    };

    const onText = (text) => {
      if (!text.trim()) return;
      watch.say('text', oneLine(text));
      talkedSinceTool += 1;
      if (text.length > longest.length) longest = text;
      if (text.length > 1500) lastBig = text;
    };

    const onToolUse = (block) => {
      watch.say('tool', describe(block));
      lastToolAt = Date.now();
      talkedSinceTool = 0;
      const key = `${block.name}:${JSON.stringify(block.input)}`;
      repeats = key === lastCall ? repeats + 1 : 1;
      lastCall = key;
      const flag =
        redFlag(block, watch.worktree) ??
        (repeats >= watch.loopRepeat ? `repeats one call ${repeats} times: ${describe(block)}` : null);
      if (flag) stop('redflag', flag);
    };

    const handle = (event) => {
      if (event.type === 'rate_limit_event') {
        lastLimit = event.rate_limit_info;
        watch.limits?.(event.rate_limit_info);
      } else if (event.type === 'assistant') {
        for (const block of event.message?.content ?? []) {
          if (block.type === 'text') onText(block.text);
          else if (block.type === 'tool_use') onToolUse(block);
        }
      } else if (event.type === 'result') {
        result = event;
      }
    };

    child.stdout.on('data', (chunk) => {
      lastEvent = Date.now();
      buffer += chunk.toString();
      let at;
      while ((at = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, at);
        buffer = buffer.slice(at + 1);
        if (!line.trim()) continue;
        log.write(`${line}\n`);
        try {
          handle(JSON.parse(line));
        } catch {
          // A line that is not an event is kept in the log and otherwise ignored.
        }
      }
    });
    child.stderr.on('data', (chunk) => {
      lastEvent = Date.now();
      stderr += chunk.toString();
      log.write(`${JSON.stringify({ type: 'stderr', text: chunk.toString() })}\n`);
      if (stderr.length > 20000) stderr = stderr.slice(-10000);
    });
    child.on('error', (error) => finish('error', `could not start ${program}: ${error.message}`));
    child.on('close', async () => {
      await sleep(50);
      if (stopping) return finish(stopping.reason, stopping.detail);
      if (!result) return finish('error', 'the session ended without a result');
      if (!result.is_error) return finish('done');
      const text = `${result.subtype} ${result.result ?? ''} ${result.api_error_status ?? ''}`;
      if (/max_budget/.test(text)) return finish('budget', result.subtype);
      if (/429|rate.?limit|usage limit|overloaded/i.test(text) || lastLimit?.status === 'rejected')
        return finish('ratelimit', clip(text, 200));
      return finish('error', clip(text, 300));
    });

    child.stdin.on('error', () => {});
    child.stdin.end(prompt);

    const timer = setInterval(() => {
      const idle = Date.now() - lastEvent;
      if (watch.stopRequested?.()) stop('stopped', 'asked to stop');
      else if (watch.idleMs && talkedSinceTool >= 3 && Date.now() - lastToolAt > watch.idleMs && !result)
        stop('idle', 'finished its work and kept talking without acting');
      else if (idle > watch.stallMs) stop('stall', `no output for ${Math.round(idle / 60000)} minutes`);
      else if (Date.now() - startedAt > watch.maxMs) stop('timeout', 'ran past the time limit for one try');
      try {
        watch.tick?.();
      } catch {
        // A failing status write must not stop the work.
      }
    }, watch.tickMs ?? 10_000);
    timer.unref?.();
  });
}
