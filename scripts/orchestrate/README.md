# Orchestrator for phases 17, 18 and 19

Builds the last three phases of `docs/PLAN.md` without anyone at the keyboard, and watches the work as it
happens. It is plain Node (no dependencies) and drives headless `claude -p` sessions.

```
node scripts/orchestrate/run.mjs smoke      # a one-minute trial on a throwaway branch, small model
node scripts/orchestrate/run.mjs selftest   # runs every check on phase 16, to prove the checks work (slow)
node scripts/orchestrate/run.mjs start      # run in the background, Mac kept awake
open .orchestrator/dashboard.html           # watch it (refreshes every 5 seconds)
node scripts/orchestrate/run.mjs status     # the same in the terminal
node scripts/orchestrate/run.mjs stop       # finish the current step safely; `start` again resumes
```

Options: `--phases 17,18,19`, `--base phase-16`, `--model`, `--reviewer-model`, `--effort`,
`--budget <usd per try>`, `--max-attempts 3`, `--reserve 0.05`, `--no-review`, `--dry-run`.

## What it does

For each phase, in order (phase 18 starts from phase 17's last commit, and so on):

1. **Isolates.** Work happens in a separate git worktree (`../Aakar-orchestrator`) on branches `phase-17`,
   `phase-18`, `phase-19`. Your folder, your other session and your preview on port 4173 are never touched.
   A session is refused outright if its folder is not a separate worktree.
2. **Builds.** One worker session gets the phase brief (`config.mjs`) and the house rules: the plan, the
   decisions log, no mention of the other whiteboard product, commit with explicit paths, no push, tag or
   publish, and items that need a person stay unticked with steps.
3. **Supervises while it works.** Every tool call is read as it happens. A session is stopped and restarted
   with a correction if it writes outside the worktree, writes forbidden text, adds `.only` or a stray
   `file 2.ts`, runs `git push`/`tag`/`publish`/`--no-verify`, repeats one call eight times, goes silent for
   20 minutes, or runs past six hours. The worker's permissions also deny those commands outright
   (`worker-settings.json`). The run also watches your usage limit: it waits out a short reset and stops
   cleanly before using the last 5% of the week.
4. **Checks for itself** (`gate.mjs`), never taking the worker's word: everything committed and the tree
   clean; no forbidden text; `PLAN.md` status line and new decision rows present; no mass deletion of tests;
   typecheck, lint, format, unit tests (and no fewer than before), licences, vectors, the meaning check,
   build, bundle rules, and the browser tests in three engines on a **free port** (`e2e.mjs`).
5. **Looks at the app.** A second session that did not write the code reviews the diff against the
   specification, serves the build, drives it with `shoot.mjs` and reads screenshots at 1280 and 390 px.
   Blockers and majors go back to the worker; polish is kept in the hand-off.
6. **Feeds problems back** into the same worker session (up to 3 tries per phase), then accepts the phase
   or stops with a hand-off. It never moves on from a failed phase, since the next one builds on it.

## What you get

- `.orchestrator/dashboard.html`: phases, checks, reviewer verdicts, screenshots, a live feed.
- `.orchestrator/HANDOFF.md`: per phase what was built, what is left for you, how to take the branches.
- `.orchestrator/reports/phase-N.md`, `logs/*.jsonl` (every event of every session), `status.json`.
- A macOS notification when it finishes or stops.

## What it will not do

Push, tag, publish to npm, merge, or touch `main`. Items that need a person (Chrome with WebGPU, a Windows
PC, a stranger, an npm account) are listed under "Needs you" and left unticked.

## Limits to know

- Cost: a worker try is capped at `$40` and a review at `$6` (`config.mjs`), and a phase can take 3 tries.
  Check `--budget` against your plan. Your weekly usage is shown on the dashboard.
- Resume: `start` again continues from `.orchestrator/status.json`, resuming the worker's session.
  `--fresh` forgets the state, but leaves branches and the worktree for you to delete.
- The commit trailer the workers are told to use names the model that wrote the plan, not necessarily the one
  you run; change it in `config.mjs` if that matters.
