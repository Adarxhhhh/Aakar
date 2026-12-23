# Release checklist

Nothing has been tagged, pushed or published. This is what is done, and what is for you.

## Version proposal: 1.3.0

The tags so far are `v1.0.0`, `v1.1.0` and `v1.2.0` on this line, and `v1.2.1` on the branch that merged phase 16 (which
is not in this one). Since 1.2.0 this line adds a local model, the `aakar` command, Settings, the tour and more, and
breaks nothing: boards and files from 1.2.x open as they are. That is a **minor** version: **1.3.0**. Take 2.0.0
instead only if you want the local model and the command to mark a new generation; nothing forces it.

To release it, once `main` holds this work and `v1.2.1`:

1. Make the three version numbers the same, `1.3.0`, in `package.json`, `apps/web/package.json` and
   `packages/aakar/package.json` (the command's version follows the app's, D133). The app shows it under Settings,
   About. Expect a conflict with `1.2.1`: take `1.3.0`.
2. Move the heading of [RELEASE-NOTES.md](RELEASE-NOTES.md) from "proposed, not tagged" to the date.
3. `pnpm verify` and `pnpm audit` on your machine, and a green CI run on all three systems.
4. Commit `Version 1.3.0`, and give that commit an annotated tag named `v1.3.0`, as the earlier versions have.
   Pushing and publishing are yours.

## Section 15.4: the acceptance list

Ticked only where a test shows it. In `PROMPT.md`, tick the same ones (that file is not in the repository, and was not
changed here).

| #   | Item                                                    | State | How it is shown, or what is left                                                                                                       |
| --- | ------------------------------------------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Draw, group, frame, bind, undo                          | ☑     | Phase 5 tests                                                                                                                          |
| 2   | 20 components in 5 minutes                              | ☑     | Timed by the maintainer on 23 December 2026: under five minutes, palette and keyboard only; `components.spec.ts` builds the same chain |
| 3   | Boards, notes, reviews survive reloads                  | ☑     | Phase 12 tests                                                                                                                         |
| 4   | `.aakar` round trip                                     | ☑     | Phase 6 tests                                                                                                                          |
| 5   | First judged step within about 2 min, cancel and resume | ☐     | Needs Chrome with WebGPU to time the Light size (phase 17; D168, D169)                                                                 |
| 6   | No key, password or remote AI                           | ☑     | `secrets.test.ts` (no field, no header), `pnpm check:bundle` (no vendor host or key field)                                             |
| 7   | Copy-and-paste bridge                                   | ☑     | Phase 15, tried by the maintainer in a real chat                                                                                       |
| 8   | Self review                                             | ☑     | Phase 12 tests                                                                                                                         |
| 9   | AI comments cite ids or say "not shown"                 | ☑     | Invalid targets dropped (`events`, `explain` tests), **Not shown on the board** (`feedback.spec`)                                      |
| 10  | Network allowlist                                       | ☑     | `network.spec.ts`                                                                                                                      |
| 11  | No secrets stored or logged                             | ☑     | `secrets.test.ts` and `secrets.spec.ts` (storage, console, headers, exports, reviews)                                                  |
| 12  | Performance budgets, offline                            | ☐     | Met except two budgets that only `pnpm bench` shows: see below                                                                         |
| 13  | CI on three systems, installed app offline              | ☐     | Needs a GitHub repository and a Windows PC: see below                                                                                  |
| 14  | `npx aakar` and global install                          | ☐     | Needs an npm account and a Windows PC (`docs/COMMAND.md`)                                                                              |
| 15  | All 52 problems with no network                         | ☑     | Phase 14 tests                                                                                                                         |
| 16  | WCAG 2.2 AA, keyboard path                              | ☑     | `accessibility.spec.ts`: every key screen in both themes, 200% text, a keyboard-only path                                              |
| 17  | Licences green, documents present                       | ☑     | `pnpm check:licenses`, `scripts/documents.test.ts`. Confirm the licence step in the first CI run                                       |
| 18  | Starting point card within 1 s                          | ☑     | Phase 10 test                                                                                                                          |
| 19  | A first-time user with no setup                         | ☐     | Needs a stranger: [USABILITY.md](USABILITY.md)                                                                                         |
| 20  | Reworded board scores alike (the built-in check)        | ☑     | Phase 15, in the terms of D103. A local model's judgement can differ between runs (D168)                                               |
| 21  | Local model download and fallback                       | ☐     | Needs Chrome with WebGPU to try Chrome's AI and the Light size                                                                         |
| 22  | Network test with the local model                       | ☑     | `network.spec.ts`                                                                                                                      |
| 23  | "Aakar" everywhere, one `APP_NAME`                      | ☑     | `appName.test.ts`                                                                                                                      |

### Item 12: what is shown, and what is not

Shown by tests in this phase: the first page's JavaScript is under 400 KB gzipped (`pnpm check:bundle`, about 348 KB),
every font face swaps and comes from the app (`pnpm check:bundle`), a canvas that can be drawn on within 2 seconds of
the first visit, a board of 2,000 elements in a few megabytes of script heap (Chromium; canvas bitmaps are not counted
and the 20 pictures were not tried), the page thread's cost of a save under 20 ms, a review's input in under 50 ms for
500 elements, an engine step under 16 ms, and a full offline session (`performance.spec.ts`).

Not shown here, because they need a graphics card and the maintainer's machine: **60 fps with 2,000 elements and 30
with 10,000, and the pictures for a review in under a second.** Run `pnpm bench` once. Earlier phases measured these
(phases 3 to 9 in `PLAN.md`), and the benchmark fails on its own thresholds. If it passes, tick item 12. Lighthouse is
not set up.

## Section 15.5: the open-source release

| Item                                                    | State | Note                                                                                  |
| ------------------------------------------------------- | ----- | ------------------------------------------------------------------------------------- |
| A name that does not use another product's, with credit | ☑     | By D11 no other product is named anywhere, so the credit line is left out, on purpose |
| MIT licence                                             | ☑     | [LICENSE](../LICENSE)                                                                 |
| GitHub Pages deployment                                 | n/a   | D41: the app is not hosted anywhere                                                   |
| Screenshots in the README                               | ☑     | `docs/images/`, made by `e2e/screenshots.spec.ts`                                     |
| A short demo GIF                                        | ☐     | Needs a screen recording by a person                                                  |
| CONTRIBUTING with problems, presets and phrases         | ☑     | [CONTRIBUTING.md](../CONTRIBUTING.md), and the schema checks it names                 |
| Issue and pull request templates, code of conduct       | ☑     | `.github/`, [CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md)                               |
| "Good first issue" tasks                                | ☑     | A list in CONTRIBUTING; make them issues once there is a repository                   |
| A roadmap                                               | ☑     | [ROADMAP.md](ROADMAP.md)                                                              |
| Notices, the embedding model's licence, model licences  | ☑     | [NOTICE.md](../NOTICE.md), [LOCAL-MODELS.md](LOCAL-MODELS.md)                         |
| PRIVACY and SECURITY                                    | ☑     | [PRIVACY.md](../PRIVACY.md), [SECURITY.md](../SECURITY.md)                            |

## For you: steps that need a person, an account or hardware

**Item 13: CI on three systems, and the installed app offline on Windows and macOS.**

1. Create a GitHub repository, push the branch, and let `.github/workflows/ci.yml` run on `ubuntu-latest`,
   `windows-latest` and `macos-latest`. Turn on **Private vulnerability reporting** in the repository settings, so that
   [SECURITY.md](../SECURITY.md) works.
2. **The pictures of the rough drawing** (`e2e/rough.spec.ts`) have macOS baselines only, and skip on other systems. To
   cover Windows and Linux, run
   `AAKAR_SNAPSHOTS=1 pnpm exec playwright test e2e/rough.spec.ts --update-snapshots` on each, commit
   `e2e-snapshots/win32/` and `e2e-snapshots/linux/`, and check the run is green. If a macOS run differs at the edge of a
   stroke, raise `maxDiffPixelRatio` there rather than loosening it for all.
3. On a Windows PC and on a Mac: open the app in Chrome or Edge at `http://127.0.0.1:4173` (or through `aakar`), install it
   with the icon in the address bar, close it, turn the network off and open it from the Start menu or the Dock. Draw,
   reload, press **Submit for feedback**. It should all work.

**Item 14: the command.** Follow [COMMAND.md](COMMAND.md), "Publishing it": check the name is free, publish from CI with
provenance, and try `npx aakar` and `npm install -g aakar` in Command Prompt, PowerShell and the macOS Terminal.

**Item 19: a stranger.** Follow [USABILITY.md](USABILITY.md), write down what you learn, and change what confused them.

**Items 5 and 21.** On a desktop Chrome with WebGPU, download the Light size
and time **Submit for feedback** to the first judged step (about two minutes is expected; a step that takes three is left out), cancel and resume it; then try **Use Chrome's AI** (items 5 and 21),
as [LOCAL-MODELS.md](LOCAL-MODELS.md) says.

**Item 12.** Run `pnpm bench`, which needs your machine and a free port 4174.

**The demo GIF.** Record the tour and a first check (about 20 seconds), save it as `docs/images/demo.gif` and add it to
the README under the first picture.

**First issues.** Turn the list in CONTRIBUTING into issues labelled `good first issue`.
