// What the orchestrator knows about the last three phases, and the limits it works within.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ORCH_SCRIPTS = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(ORCH_SCRIPTS, '..', '..');
export const STATE_DIR = path.join(REPO, '.orchestrator');
/** The worktree the phases are built in, beside the repository so that the maintainer's own tree is never touched. */
export const WORKTREE = path.join(path.dirname(REPO), `${path.basename(REPO)}-orchestrator`);
export const NODE_BIN = path.join(process.env.HOME ?? '', '.local', 'node', 'bin');

export const LIMITS = {
  /** Worker tries per phase: the first, then fixes for what the checks or the reviewer found. */
  maxAttempts: 3,
  /** Dollars one worker try may spend (`--max-budget-usd`). */
  workerBudgetUsd: 40,
  reviewerBudgetUsd: 6,
  /** No event from the worker for this long means it is stuck. */
  stallMinutes: 20,
  /** A single try may not run longer than this. */
  attemptHours: 6,
  /** The same tool call this many times in a row is a loop. */
  loopRepeat: 8,
  gateTimeoutMinutes: 45,
};

/** Text that must not appear in anything the workers write (the maintainer's standing rule, D11). */
// The other whiteboard product's name must not appear anywhere in this project (D11), not even here, so the
// patterns are put together from pieces.
const OTHER = ['excali', 'draw'].join('');
export const FORBIDDEN = [new RegExp(OTHER, 'i'), new RegExp(['excali', 'font'].join(''), 'i')];

const HOUSE_RULES = `
HOUSE RULES (the maintainer's, not optional)
- Read docs/PLAN.md (the phase table, the notes for your phase, "Status"), docs/DECISIONS.md (add your own decisions as the next free D-numbers) and the architecture rules the plan names. PROMPT.md is in the working folder but is not tracked; its line numbers in PLAN.md are out of date, so find sections by their number (grep '^### 10.11' PROMPT.md) and read only those.
- Never write the name of any other whiteboard product, nor support its file format, in code, docs, tests or commit messages (D11).
- Node is at ~/.local/node/bin and pnpm, npx and node are not on PATH: run  export PATH="$HOME/.local/node/bin:$PWD/node_modules/.bin:$PATH"  first, then call tsc, eslint, prettier and vitest directly.
- Port 4173 belongs to the maintainer. Never run \`pnpm e2e\`, \`pnpm preview\` or \`pnpm bench\`. For browser tests run  node {{E2E}} --cwd "$PWD" [spec files] [--project chromium]  which builds and serves on a free port. Never kill a process you did not start.
- You are in a git worktree on branch {{BRANCH}}. Commit there with explicit paths (never \`git add -A\`), end each commit message with the line  Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>. Never push, tag, publish, change git config, or touch other branches or worktrees. Nobody will answer questions: where the specification is silent, choose the simplest safe option and record it as a decision.
- Work in small steps and commit when a step passes typecheck, lint, format and its tests. Run prettier --write on every file you change (docs/DECISIONS.md already fails prettier --check at the start; leave it passing). Do not delete or weaken a test to make it pass; do not add .only or .skip. Never leave stray copies of files (names like "x 2.ts").
- Run every command in the foreground. Do not start background watchers, monitors or timers: your session ends when you send your final report, and each background task that finishes after your work is done wakes you for nothing.
- Section 15.4 items are ticked only when their tests pass. An item that needs a person, an account or hardware you do not have (a stranger trying the app, a Windows PC, an npm account, a GPU) stays unticked, and goes in your report under "Needs you" with the exact steps for them.
- Security check before you finish (section 14.1): no new network host that is not on the allowlist test, no secret stored or logged, nothing rendered as markup from a file or a model, new dependencies pinned and licence-checked (pnpm check:licenses).
- Finish by updating the phase's line under "Status" in docs/PLAN.md, committing everything, and leaving the tree clean. Your final message is the report: what was built, what was deferred, which tests ran, which items need the maintainer (with steps), and decisions made.
`.trim();

export const PHASES = {
  17: {
    branch: 'phase-17',
    title: 'Local model routes, picker, download, fallbacks (M9a)',
    spec: `Build phase 17 of docs/PLAN.md: local model routes, the picker, the download and the fallbacks.
Read PROMPT.md sections 10.11 (the local model) and 11.x as they apply to a model reply, 14.1 (controls and the network allowlist) and 14.3 (offline), and PLAN's "Phase 17 notes":
- the local model's cache joins the \`aakar-meaning-\` caches (D99); \`trusted-types\` and \`wasm-unsafe-eval\` are already set (D100);
- add the "Get written feedback with a local model" link under the built-in result;
- add "Describe this product for me" to the Starting point card (section 6.2);
- the built-in check gives suggestions no targets, so pins and Locate show only for pasted replies; a local model's reply should carry targets (phase 16's note).
Read the real download hosts the model files redirect to and put exactly those in connect-src; the network test enforces the list. Provide fallbacks (no WebGPU, download cancelled or failed, out of space) that leave the built-in check and copy-and-paste working. Acceptance items 5 and 21.
Do not make a real model download part of the automated tests; use a local fixture server or stubs, and say in your report what only a person on Chrome with WebGPU can check.`,
    needsHuman: [
      'Item 21: download and fall back on a real browser with WebGPU',
      'Item 5: first card within 8 s with a real model',
    ],
    reviewFocus: [
      'The picker, download progress, cancel and resume, and every fallback message: are they friendly, readable and consistent with the rest of the app?',
      'The new link under the built-in result and "Describe this product for me" on the Starting point card.',
      'Pins and Locate now appearing for local-model results.',
      'No remote host added beyond the model hosts; nothing sent anywhere without the person asking.',
    ],
  },
  18: {
    branch: 'phase-18',
    title: 'The aakar command and the local server route (M9b)',
    spec: `Build phase 18 of docs/PLAN.md: the \`aakar\` command and the local server route.
Read PROMPT.md sections 10.8 (the command and the local server route), 14.3 (running it), the parts of 10.11 that name Ollama or another local server, and PLAN's "Phase 18 notes": the app is local only (D41), and asking before publishing the command to npm is the maintainer's, so never publish.
The command serves the built app on a less common port than 4173 (the plan's risk table) and forwards a fixed set of paths to the person's own Ollama or other local server; it never contacts a remote host. It is the only Node code. Add the network test with a local model (item 22), make "Aakar" come from one APP_NAME everywhere (item 23, with a test that finds a stray spelling), and prepare \`npx @adarxhhhh/aakar\` and a global install as far as can be done without an npm account (item 14).
Test the command against a fake local server and prove with a test that it refuses every path and host outside the fixed set.`,
    needsHuman: [
      'Item 14: npx @adarxhhhh/aakar and a global install on Windows and with an npm account',
      'Publishing to npm (never done by the orchestrator)',
    ],
    reviewFocus: [
      'Run the command (read its --help and its start output if you can) and check what a person sees on first start.',
      'The forwarding allowlist: try to find a path or host it would let through.',
      'Every user-visible name reads "Aakar"; one APP_NAME.',
    ],
  },
  19: {
    branch: 'phase-19',
    title: 'Onboarding, friendliness, accessibility, performance, documents, release (M10)',
    spec: `Build phase 19 of docs/PLAN.md: onboarding, friendliness, accessibility, performance, documents and the release.
Read PROMPT.md sections 12.7 (privacy controls), 13.1 to 13.10, 14.1 to 14.4 and 15.5 (open-source release checklist), and PLAN's "Phase 19 notes": two-finger pinch on touch, screenshot tests of rough rendering (section 15), Settings with "Delete all my data" (12.7), folder sync moved from the home screen into Settings (D44), "Export everything" offered before any database version that rewrites stored data (12.1), and the top bar's buttons that do not fit at 390 px wide.
Meet acceptance items 6, 11, 12, 16 and 17 as far as tests can prove them: WCAG 2.2 AA with a keyboard path (axe is installed), performance budgets and offline, no secrets stored or logged, licences green and the documents present. Prepare the release (README, release notes, checklist, version proposal) but do not tag, push or publish anything. Items 13 and 19 need a GitHub repository, a Windows PC and a stranger: leave them unticked with steps.`,
    needsHuman: [
      'Item 13: CI on three systems and the installed app offline on Windows',
      'Item 19: a first-time user with no setup (a stranger tries it)',
      'The release itself: version tag, push, GitHub release, npm publish',
    ],
    reviewFocus: [
      'The first run: what a stranger sees, in plain words, without setup. Take screenshots at 1280 and 390 px wide.',
      'Settings, "Delete all my data" and its confirmation; the top bar at 390 px.',
      'Keyboard path and focus rings; contrast; reduced motion.',
      'README and the release documents: accurate, no claim that is not true, no mention of any other whiteboard product.',
    ],
  },
};

export const SMOKE_PHASE = {
  branch: 'orch-smoke',
  title: 'Smoke test of the orchestrator',
  spec: `This is a smoke test of the orchestration setup, not a real phase. Create the file docs/orchestrator-smoke.md containing one sentence, run "git --version", then commit the file with explicit paths. Do nothing else, and do not edit docs/PLAN.md or docs/DECISIONS.md.`,
  needsHuman: [],
  reviewFocus: ['The commit holds one small document.'],
};

export function workerPrompt(phase, e2eScript) {
  return `${phase.spec}\n\n${HOUSE_RULES.replaceAll('{{E2E}}', e2eScript).replaceAll('{{BRANCH}}', phase.branch)}`;
}

/** Permissions for the workers: everything inside the worktree, nothing that leaves the machine's own tree. */
export function workerSettings() {
  const deny = [
    'Bash(git push*)',
    'Bash(git tag*)',
    'Bash(git remote*)',
    'Bash(git config*)',
    'Bash(git worktree*)',
    'Bash(git branch -D*)',
    'Bash(git branch -d*)',
    'Bash(git update-ref*)',
    'Bash(git checkout main*)',
    'Bash(git switch*)',
    'Bash(gh *)',
    'Bash(sudo *)',
    'Bash(pkill*)',
    'Bash(killall*)',
    'Bash(*xargs kill*)',
    'Bash(*npm publish*)',
    'Bash(*pnpm publish*)',
    'Bash(rm -rf /*)',
    'Bash(rm -rf ~*)',
    'Bash(*--no-verify*)',
    'Bash(pnpm e2e*)',
    'Bash(pnpm preview*)',
    'Bash(pnpm bench*)',
  ];
  return {
    permissions: {
      defaultMode: 'acceptEdits',
      allow: ['Bash(*)', 'Read', 'Edit', 'Write', 'Glob', 'Grep', 'WebFetch', 'WebSearch'],
      deny,
    },
  };
}

/** The reviewer reads, looks at pictures and runs the app's helper; it changes nothing. */
export function reviewerSettings(shootScript) {
  return {
    permissions: {
      defaultMode: 'dontAsk',
      allow: [
        'Read',
        'Glob',
        'Grep',
        'Bash(git diff*)',
        'Bash(git log*)',
        'Bash(git show*)',
        'Bash(git status*)',
        'Bash(git ls-files*)',
        `Bash(node ${shootScript}*)`,
        `Bash(ORCH_APP_URL=* node ${shootScript}*)`,
        'Bash(cat *)',
        'Bash(ls *)',
        'Bash(wc *)',
      ],
      deny: ['Edit', 'Write', 'Bash(git push*)', 'Bash(rm *)'],
    },
  };
}
