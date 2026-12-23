# Release checklist

`v1.3.2` is the version to release (`v1.3.0` was tagged on a commit whose CI run was red, D171; `v1.3.1` has a name npm refused, D172). `main` is pushed, and `@adarxhhhh/aakar` 1.3.2 was published to npm on 23 December 2026. This is what is done, and what is for you.

## Version proposal: 1.3.0

The tags so far are `v1.0.0`, `v1.1.0` and `v1.2.0` on this line, and `v1.2.1` on the branch that merged phase 16 (which
is not in this one). Since 1.2.0 this line adds a local model, the `aakar` command, Settings, the tour and more, and
breaks nothing: boards and files from 1.2.x open as they are. That is a **minor** version: **1.3.0**. Take 2.0.0
instead only if you want the local model and the command to mark a new generation; nothing forces it.

To release it, once `main` holds this work and `v1.2.1`:

1. ☑ The three version numbers are the same, `1.3.0`, in `package.json`, `apps/web/package.json` and
   `packages/aakar/package.json` (the command's version follows the app's, D133; D170). The app shows it under Settings,
   About.
2. ☑ The heading of [RELEASE-NOTES.md](RELEASE-NOTES.md) is the date, 23 December 2026.
3. `pnpm verify` and `pnpm audit` on your machine, and a green CI run on all three systems.
4. Commit `Version 1.3.0`, and give that commit an annotated tag named `v1.3.0`, as the earlier versions have.
   Pushing and publishing are yours.

## Section 15.4: the acceptance list

Ticked only where a test shows it. In `PROMPT.md`, tick the same ones (that file is not in the repository, and was not
changed here).

| #   | Item                                                    | State | How it is shown, or what is left                                                                                                                                   |
| --- | ------------------------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Draw, group, frame, bind, undo                          | ☑     | Phase 5 tests                                                                                                                                                      |
| 2   | 20 components in 5 minutes                              | ☑     | Timed by the maintainer on 23 December 2026: under five minutes, palette and keyboard only; `components.spec.ts` builds the same chain                             |
| 3   | Boards, notes, reviews survive reloads                  | ☑     | Phase 12 tests                                                                                                                                                     |
| 4   | `.aakar` round trip                                     | ☑     | Phase 6 tests                                                                                                                                                      |
| 5   | First judged step within about 2 min, cancel and resume | ☑     | Tried by the maintainer on 23 December 2026 in desktop Chrome with WebGPU, on the Light size (phase 17; D168, D169)                                                |
| 6   | No key, password or remote AI                           | ☑     | `secrets.test.ts` (no field, no header), `pnpm check:bundle` (no vendor host or key field)                                                                         |
| 7   | Copy-and-paste bridge                                   | ☑     | Phase 15, tried by the maintainer in a real chat                                                                                                                   |
| 8   | Self review                                             | ☑     | Phase 12 tests                                                                                                                                                     |
| 9   | AI comments cite ids or say "not shown"                 | ☑     | Invalid targets dropped (`events`, `explain` tests), **Not shown on the board** (`feedback.spec`)                                                                  |
| 10  | Network allowlist                                       | ☑     | `network.spec.ts`                                                                                                                                                  |
| 11  | No secrets stored or logged                             | ☑     | `secrets.test.ts` and `secrets.spec.ts` (storage, console, headers, exports, reviews)                                                                              |
| 12  | Performance budgets, offline                            | ☑     | Tests, and `pnpm bench` on the maintainer's Mac on 23 December 2026: all 5 pass. See below                                                                         |
| 13  | CI on three systems, installed app offline              | ☐     | Repository pushed and private reporting on (23 December 2026). CI is green on all three (run 38). Open: Windows and Linux pictures, the offline install: see below |
| 14  | `npx @adarxhhhh/aakar` and global install               | ☐     | Published as 1.3.2 and run from the registry on the maintainer's Mac; still to try in Windows Command Prompt and PowerShell (`docs/COMMAND.md`)                    |
| 15  | All 52 problems with no network                         | ☑     | Phase 14 tests                                                                                                                                                     |
| 16  | WCAG 2.2 AA, keyboard path                              | ☑     | `accessibility.spec.ts`: every key screen in both themes, 200% text, a keyboard-only path                                                                          |
| 17  | Licences green, documents present                       | ☑     | `pnpm check:licenses`, `scripts/documents.test.ts`. Confirm the licence step in the first CI run                                                                   |
| 18  | Starting point card within 1 s                          | ☑     | Phase 10 test                                                                                                                                                      |
| 19  | A first-time user with no setup                         | ☐     | Needs a stranger: [USABILITY.md](USABILITY.md)                                                                                                                     |
| 20  | Reworded board scores alike (the built-in check)        | ☑     | Phase 15, in the terms of D103. A local model's judgement can differ between runs (D168)                                                                           |
| 21  | Local model download and fallback                       | ☑     | Tried by the maintainer on 23 December 2026 in desktop Chrome with WebGPU: Chrome's AI and the Light size                                                          |
| 22  | Network test with the local model                       | ☑     | `network.spec.ts`                                                                                                                                                  |
| 23  | "Aakar" everywhere, one `APP_NAME`                      | ☑     | `appName.test.ts`                                                                                                                                                  |

### Item 12: what is shown, and what is not

Shown by tests in this phase: the first page's JavaScript is under 400 KB gzipped (`pnpm check:bundle`, about 348 KB),
every font face swaps and comes from the app (`pnpm check:bundle`), a canvas that can be drawn on within 2 seconds of
the first visit, a board of 2,000 elements in a few megabytes of script heap (Chromium; canvas bitmaps are not counted
and the 20 pictures were not tried), the page thread's cost of a save under 20 ms, a review's input in under 50 ms for
500 elements, an engine step under 16 ms, and a full offline session (`performance.spec.ts`).

Shown by `pnpm bench`, which needs a graphics card, and was run on the maintainer's Mac on 23 December 2026 with all 5
benchmarks passing: **60 fps with 2,000 elements (the budget is 55) and 30 with 10,000 (60 fps at 100%, 57 to 60 zoomed
out), and the pictures for a review in under a second (about 60 ms).** The benchmark fails on its own thresholds. It runs
beside a preview on 4173, since the bench's own server skips Vite's one-preview lock. Lighthouse is not set up.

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

1. ☑ The repository is created and `main` was pushed on 23 December 2026, and **Private vulnerability reporting** is on,
   so that [SECURITY.md](../SECURITY.md) works. ☑ `.github/workflows/ci.yml` ran on `ubuntu-latest`,
   `windows-latest` and `macos-latest`, and all three are green: run 38 on `4e097ee` (23 December 2026), with the
   vulnerabilities job green as well.
2. **The pictures of the rough drawing** (`e2e/rough.spec.ts`) have macOS baselines only, and skip on other systems. To
   cover Windows and Linux, run
   `AAKAR_SNAPSHOTS=1 pnpm exec playwright test e2e/rough.spec.ts --update-snapshots` on each, commit
   `e2e-snapshots/win32/` and `e2e-snapshots/linux/`, and check the run is green. If a macOS run differs at the edge of a
   stroke, raise `maxDiffPixelRatio` there rather than loosening it for all.
3. On a Windows PC and on a Mac: open the app in Chrome or Edge at `http://127.0.0.1:4173` (or through `aakar`), install it
   with the icon in the address bar, close it, turn the network off and open it from the Start menu or the Dock. Draw,
   reload, press **Submit for feedback**. It should all work.

**Item 14: the command.** ☑ `@adarxhhhh/aakar` 1.3.2 was published from the maintainer's laptop on 23 December 2026
(MIT, no provenance, which only CI can give), and `latest` points at it. ☑ Tried from the registry in the macOS
Terminal. ☐ Still to try, following [COMMAND.md](COMMAND.md), "Publishing it", step 5: `npx @adarxhhhh/aakar` and
`npm install -g @adarxhhhh/aakar` in Windows Command Prompt and PowerShell.

**Item 19: a stranger.** Follow [USABILITY.md](USABILITY.md), write down what you learn, and change what confused them.

**The demo GIF.** Record the tour and a first check (about 20 seconds), save it as `docs/images/demo.gif` and add it to
the README under the first picture.

**First issues.** Turn the list in CONTRIBUTING into issues labelled `good first issue`.
