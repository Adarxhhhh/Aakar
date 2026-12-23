# Plan

Each phase is sized to fit one Claude Code session and ends with: tests, a security check, a report,
a commit, and a stop for review.

`PROMPT.md`, the full specification, is kept on the maintainer's machine and is not in this repository.
Section numbers in these documents refer to it.

Do not name any other whiteboard product anywhere in the repository or the app, or support its file
format, even where `PROMPT.md` asks for it (D11).

## To keep token use low

- Start every phase in a **new session** (or after `/clear`) with: `Read docs/PLAN.md and do phase N.`
- In that session, read only the `PROMPT.md` lines listed for the phase, not the whole file.
- If a phase runs long, commit what passes, note the rest under **Status**, and stop.

## Phases

Size: S, M, L, a rough guide to token use. L phases are the ones most worth a fresh session.

| Phase | Milestone | Builds                                                                                  | PROMPT.md lines                       | Size |
| ----- | --------- | --------------------------------------------------------------------------------------- | ------------------------------------- | ---- |
| 1     | M0        | Scaffolding, CI, security guardrails, PWA shell                                         | 1914-1918                             | M    |
| 2     | M1a       | Element model, store, history, fractional index, geometry, hit testing (no UI)          | 171-236, 348-370                      | M    |
| 3     | M1b       | Renderer, viewport, tools, selection, transforms, snapping, style panel, benchmark      | 245-376                               | L    |
| 4     | M2a       | Text, labels, arrows, bindings                                                          | 298-326                               | L    |
| 5     | M2b       | Elbow routing, quick connect, groups, frames, clipboard, menu, images, eraser, laser    | 298-382                               | L    |
| 6     | M3a       | Storage, autosave, tab lock, `.aakar` import and export (D11)                           | 1563-1647, 1807-1827                  | L    |
| 7     | M3b       | PNG and SVG export, folder sync, home screen                                            | 1601-1662                             | M    |
| 8     | M4        | Components, inspectors, templates, calculator, command palette                          | 384-488, 1741-1744                    | L    |
| 9     | M5a       | Framework files, stepper, timer, notes, new-board flow, deep-dive frames                | 489-832                               | L    |
| 10    | M5b       | 52 problem briefs (content)                                                             | 493-631                               | L    |
| 11    | M6        | Scene graph, lints, snapshots, Outline view                                             | 833-974                               | M    |
| 12    | M7a       | Built-in check engine, scoring, feedback panel, self review                             | 975-1090, 1175-1219, 1463-1525        | L    |
| 13    | M7b       | Check data, problems 1-26                                                               | 537-613                               | L    |
| 14    | M7c       | Check data, problems 27-52, and fixtures                                                | 537-613, 1951                         | L    |
| 15    | M7d       | Meaning judge, copy-and-paste bridge, pre-flight dialog                                 | 1126-1219, 1351-1461                  | L    |
| 16    | M8        | Pins, sticky notes, re-review, compare, exports                                         | 1049-1066                             | M    |
| 17    | M9a       | Local model routes, picker, download, fallbacks                                         | 1255-1348                             | L    |
| 18    | M9b       | `aakar` command and local server route                                                  | 1225-1228, 1327-1335, 1838, 1872-1886 | M    |
| 19    | M10       | Onboarding, friendliness, accessibility, performance, documents, release                | 1765-2035                             | L    |
| 20    | M11a      | Steady: bug audit and fixes, wheel that adapts, home and problem list, screenshot tests | notes below                           | L    |
| 21    | M11b      | Look: drafting-table identity, step bar as the spine, context panel, labelled parts     | notes below                           | L    |

Every phase also follows the architecture rules (lines 173-191) and, where it adds a risk, section 14.1.

## Acceptance checklist (section 15.4), numbered in the order listed

An item is ticked in `PROMPT.md` only when its tests pass. Earliest phase for each:

| Item | Summary                                                 | Phase | Needs you                 |
| ---- | ------------------------------------------------------- | ----- | ------------------------- |
| 1    | Draw, group, frame, bind, undo                          | 5     |                           |
| 2    | 20 components in 5 minutes                              | 8     | done, timed by hand       |
| 3    | Boards, notes, reviews survive reload and round trips   | 12    |                           |
| 4    | `.aakar` round trip (D11)                               | 6     |                           |
| 5    | First judged step within about 2 min, cancel and resume | 17    | done, tried by hand       |
| 6    | No key, password or remote AI                           | 19    |                           |
| 7    | Copy-and-paste bridge                                   | 15    | a chat window             |
| 8    | Self review                                             | 12    |                           |
| 9    | Comments cite ids, invalid targets dropped              | 12    |                           |
| 10   | Network allowlist                                       | 18    |                           |
| 11   | No secrets stored or logged                             | 19    |                           |
| 12   | Performance budgets, offline                            | 19    |                           |
| 13   | CI on three systems, installed app offline              | 19    | GitHub repo, a Windows PC |
| 14   | `npx aakar` and global install                          | 18    | npm account, a Windows PC |
| 15   | All 52 problems with no network                         | 14    |                           |
| 16   | WCAG 2.2 AA, keyboard path                              | 19    |                           |
| 17   | Licences green, documents present                       | 19    | GitHub repo               |
| 18   | Starting point card within 1 s                          | 10    |                           |
| 19   | First-time user with no setup                           | 19    | a stranger to try it      |
| 20   | Reworded board scores alike (the built-in check)        | 15    |                           |
| 21   | Local model download and fallback                       | 17    | done, tried by hand       |
| 22   | Network test with the local model                       | 18    |                           |
| 23   | "Aakar" everywhere, one `APP_NAME`                      | 18    |                           |

## Risks

| Risk                                                                                            | Plan                                                                                         |
| ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Content is the largest token cost: 52 briefs and about 1,200 check items.                       | Phases 10, 13 and 14 hold content only, in batches that are committed as they go.            |
| `@huggingface/transformers` may pull in `sharp`, whose libvips binary is LGPL.                  | Done in phase 15: `sharp` and `onnxruntime-node` are removed by `overrides` (D101).          |
| Anything else served from the same local address (127.0.0.1:4173) could read the stored boards. | Run nothing else on that port; choose a less common port for the `aakar` command (phase 18). |
| Model downloads redirect to CDN hosts that must be in `connect-src`.                            | Done in phase 17: read from real downloads (D120); a test holds the policy to the list.      |
| A 23 MB model in the offline precache.                                                          | Done in phase 15: its own cache, `aakar-meaning-<hash>` (D99).                               |
| 60 fps at 2,000 elements.                                                                       | Benchmark from phase 3, not at the end.                                                      |
| Some required tests need hardware or accounts that are not here.                                | Left unticked and reported until you can run them.                                           |

## Status

- [x] Phase 1 (M0): done. CI passes on Linux, Windows and macOS with the OSV scan. The GitHub Pages
      deployment it set up has since been removed (D41). No section 15.4 item is due at this milestone.
- [x] Phase 2 (M1a): element model, scene store, actions, undo and redo, z-order, geometry, hit testing in
      `apps/web/src/engine/`. No UI yet, so nothing imports it. 87 unit and property tests pass. At 10,000
      elements: hit test under 0.1 ms, a drag step moving 50 elements under 1 ms (engine only, no drawing).
      M1 finishes in phase 3. No section 15.4 item is due yet.
- [x] Phase 3 (M1b): renderer (`render/`), editor controller (`editor/`), toolbar, style panel, viewport,
      snapping and `pnpm bench`. M1 is done. With 2,000 elements on an Apple M2 in Chromium, pan, zoom and
      one-element drag hold 60 fps at 100% and with everything on screen. Dragging all 2,000 at once runs at
      about 40 fps (about 10 ms of each step is the engine). No section 15.4 item is due yet.
- [x] Phase 4 (M2a): text, labels, arrows and bindings. Arrows bind to shapes and follow them, labels
      wrap and grow their shapes, and one undo takes back an edit with everything that followed from it.
      174 unit and property tests and the browser tests in three engines pass. With 2,000 linked and
      labelled elements, pan, zoom and one-element drag run at 58 to 60 fps. Dragging all of them at once
      runs at about 25 fps (about 12 ms of each step is the engine). M2 finishes in phase 5. No section
      15.4 item is due yet.
- [x] Phase 5 (M2b): elbow arrows, quick connect, groups, frames, clipboard, context menu, links,
      pictures, eraser and laser. M2 is done. 210 unit and property tests and the browser tests in three
      engines pass. With 2,000 elements, pan, zoom and one-element drag hold 60 fps; dragging all of them at
      once runs at 30 to 37 fps. With 10,000 the slowest of those is 55 fps. Section 15.4 item 1 is met.
- [x] Phase 6 (M3a): the database (`storage/`), autosave, one tab per board, `.aakar` import and export and
      a `.zip` of everything (`files/`), and a board menu. 250 unit and property tests and the browser tests
      in three engines pass. With 2,000 elements, pan, zoom and one-element drag still hold 60 fps. Section
      15.4 item 4 is met. M3 finishes in phase 7.
- [x] Phase 7 (M3b): PNG and SVG export and copying, a drawing carried inside each PNG, folder sync and a home
      screen (D42 to D46). 293 unit and property tests and the browser tests in three engines pass. M3 is
      complete.
- [x] Phase 8 (M4): the component library in a sidebar and in quick connect, inspectors for components and
      arrows, templates built in and saved, the back-of-envelope calculator and a command palette (D47 to
      D55). 342 unit and property tests and the browser tests in three engines pass. M4 is complete. With
      2,000 elements, pan, zoom and one-element drag hold 60 fps; dragging all of them at once runs at 34 to
      41 fps. Section 15.4 item 2 is not ticked: it needs a timed try by a person. With the keyboard alone,
      twenty joined components can be built as a chain; going back to an earlier shape to branch from it
      still needs a mouse.
- [x] Phase 9 (M5a): three framework files, the step bar and timer, a notes panel with a form for each step,
      the New board dialog, deep-dive frames, tagging by step with coloured marks, the practice helpers, and
      problems on the home screen and in the command palette (D56 to D61). 364 unit and property tests and the
      browser tests in three engines pass. With 2,000 elements, pan, zoom and one-element drag hold 60 fps.
      Dragging all of 10,000 at once runs at 8 fps, as it did before this phase. No section 15.4 item is due.
- [x] Phase 10 (M5b): all 52 problems of section 6.2, each with a Starting point brief, clarifying hints and
      reference notes written for this app, and `pnpm check:problems`. 418 unit and property tests and the
      browser tests in three engines pass. Section 15.4 item 18 is met. The text and its rough numbers have
      not been reviewed by a person.
- [x] Phase 11 (M6): the scene graph, lints, rubric and `ReviewInput` in `serialize/`, pictures of the board
      with each id written on them (`render/snapshot.ts`), and the Outline view (D65 to D71). Golden inputs for
      the boards in `fixtures/boards/`, 497 unit and property tests and the browser tests in three engines
      pass. For 500 elements the input is built well inside 50 ms and the pictures in about 0.3 s. M6 is
      complete. No section 15.4 item is due yet. Nothing in the app sends or shows a review yet.
- [x] Phase 12 (M7a): the built-in check in a worker (`check/`), reviews, their scores and storage
      (`review/`), **Submit for feedback**, the Feedback tab, self review, and a status circle on each problem
      (D72 to D80). Reviews are kept with their board and go into `.aakar` files and archives. 532 unit and
      property tests and the browser tests in three engines pass. Section 15.4 items 3 and 8 are met. Item 9
      is not ticked: invalid targets are dropped and tested, and there is no AI comment to cite ids until
      phase 15. M7 finishes in phase 15.
- [x] Phase 13 (M7b): `checks` blocks for problems 1 to 26, from Bitly to Robinhood (D81). 611 unit and
      property tests and the browser tests in three engines pass. The lists have not been reviewed by a person.
      No section 15.4 item is due.
- [x] Phase 14 (M7c): `checks` blocks for problems 27 to 52, now required in every problem file, and a good
      and a thin board for each problem in `fixtures/problems/` (D84). Good boards
      score 99 or 100 and thin ones 2 to 25. Section 15.4 item 15 is met, tested offline in Chromium. 849 unit and property tests and the browser tests in three engines pass. Still
      to be done by a person: section 15.3 asks for at least ten of the boards to be looked over.
- [x] Stricter check (between phases 14 and 15): paths that cannot be followed, mistakes in wiring and
      deep dives that are only named now hold a score back, and level asks for more (D85 to D89). Ten
      hand-written designs in five strengths show the order. The built-in check is still a check of coverage
      and wiring. It cannot tell whether a reason is right, which is for phase 15's copied prompt or a local
      model, and it is untested how well a small local model would do (D89's designs are the way to test it).
- Capacity and failure analysis (between phases 14 and 15): the check now sets the calculator's peak load
  against typical per-copy figures, takes each part away in turn and adds up the slowest path against the
  time asked for (D91). On the ten designs, with two copies of each part nothing is named and the score is
  82 to 99; with no copies shown, each is named and scores 79 to 82. It judges only what has a figure and
  only what the board states, so a board with no estimates is judged on shape alone. A local model could
  later read these findings and the board for what code cannot judge.
- Chat hand-off (between phases 14 and 15): the feedback tab ends with a button that saves a prompt, a short
  note and pictures of the board to a folder or a `.zip` (D90). The prompt is written in `review/packet.ts`.
  Phase 15's evaluator instructions and reply schema should replace its wording, and its reply box should read
  an answer to the same prompt, so the two do not drift.
- Version 1.0.0 was tagged after phase 8, at the maintainer's request. The release work of phase 19 is still
  to come.
- [x] Phase 15 (M7d): done, for review. The evaluator's prompts in `ai/prompts/`, the copy-and-paste bridge
      (copy the prompt, a paste box that reads a whole, cut or split reply, a repair request, one prompt for
      each step) and the pre-flight dialog in front of Submit (D92 to D95). The bundled meaning judge: a
      sentence model in a worker, fetched at build and pinned by SHA-256, kept in its own offline cache, with
      vectors for all 52 problems in git (D96 to D103). `pnpm check:meaning` runs the real model on 52 reworded
      boards. Section 15.4 item 20 is met in the terms of D103 (reworded by label, so an easy test of meaning;
      the 0.005 margin is asserted for the paraphrase set only). **Item 7 is ticked**: the maintainer pasted a prompt into a real chat and the
      reply back, and it saved as Manual (pasted). The stray `* 2.*` copies that broke two test files were deleted.
- [x] Phase 16 (M8): done, for review. **Show pins** with numbers over the board and a click that opens the
      suggestion, **Copy as sticky note**, the re-review digest and prompt addendum, the compare view (score
      changes, Resolved, Still open and New, a line of overall scores) and exports as Markdown and as a page
      to print (D112 to D117). 1,122 unit and property tests pass, and the browser tests pass in three
      engines (one Firefox picture-picker test is slow under load and passes alone). No section 15.4 item
      is due. Not built: pins in a picture export (D112). The built-in check names no targets, so pins and
      Locate show for pasted replies only until phase 17.
- [x] Phase 17 (M9a): done, for review. The local model (D118 to D132, `docs/LOCAL-MODELS.md`): three routes (Chrome's
      built-in AI, WebLLM in a worker with Tiny, Light and Standard sizes, and a server of the person's own at
      127.0.0.1), a window with the picker, download, Pause, Cancel and Keep drawing, self-test, Ready and Remove, a chip in
      the top bar, the **Get written feedback with a local model** link under a built-in result, a **Local model** choice in
      the pre-flight dialog, and **Describe this product for me** on the Starting point card. Written feedback was a new
      review beside the built-in one with every score the check's own; D168 changed it so that the model judges the
      design itself and the check is not run. Its suggestions carry targets, so pins and Locate work. `connect-src` holds exactly `huggingface.co`, `us.aws.cdn.hf.co` and `raw.githubusercontent.com`, read from real
      downloads and built from `data/local-models.json`; the files are pinned by revision and hash. Fallbacks: no WebGPU,
      cancelled, failed, no room (with Try anyway), offline, a failed self-test (next smaller size), a reply that cannot be read
      (the check's own wording). 1,185 unit and property tests and the browser tests in three engines pass, with no model
      downloaded by any test. By hand on this Mac (Apple GPU, Chromium with Metal) the Tiny size downloaded, passed its
      self-test and wrote feedback and a card (D132). **Section 15.4 items 5 and 21 stay unticked**: they need a person on
      Chrome with WebGPU to time the first card on the Light size and to try Chrome's built-in AI. Not built: Settings
      (phase 19), the same-origin Ollama path (phase 18), pins in a picture export.
- [x] Phase 18 (M9b): done, for review. The `aakar` command (`packages/aakar/`, `docs/COMMAND.md`, D133 to D140): the built
      app on `127.0.0.1:5757` from inside the package, and `/ollama/v1/chat/completions`, `/ollama/v1/models` and
      `/ollama/api/tags` passed to `127.0.0.1:11434`, with every other path, method, Host and Origin refused, a limit on
      requests and no log. `command.test.ts` holds each refusal to a fake server that must never be asked. The server
      route finds the command by its header and starts from its same-origin path. `e2e/network.spec.ts` runs a full
      session with a local model on a mocked server (and through the command) in three engines and sees only
      `127.0.0.1`. `APP_NAME` is the one spelling, with a test that finds a stray one. `pnpm check:command` packs
      the command (29 MB), unpacks it elsewhere and runs it. **Section 15.4 items 10, 22 and 23 are met. Item 14 is not
      ticked**: nothing is published, which is the maintainer's (steps in `docs/COMMAND.md`), and it needs a Windows PC.
- [x] Phase 19 (M10): done, for review (D141 to D154). Settings with **Delete all my data** (folder sync moved into it),
      a copy offered before a database version that rewrites stored data (none yet), a first-run tour over a sample
      board with hand-written feedback, Undo for a deleted board, two-finger pinch, pictures of the rough drawing, the
      top bar at 390 px, gentler errors and empty states, and the documents of a release (`PRIVACY.md`, `SECURITY.md`,
      `CONTRIBUTING.md`, `NOTICE.md`, a README for newcomers, `docs/RELEASE-CHECKLIST.md` with a version proposal of
      1.3.0, and release notes). 1,362 unit and property tests pass, and the browser tests pass in three engines.
      **Section 15.4 items 6, 9, 11, 16 and 17 are met.** Item 12 is not ticked: frame rates and the review pictures' time
      are `pnpm bench`'s, which was not run. Items 13 and 19 are unticked and have steps in the checklist, as do 2, 5, 14
      and 21. Nothing is tagged, pushed or published. The rough-drawing pictures exist for macOS only.
- [x] Phase 20 (M11a): done, merged to `main` (D155 to D160). The bug list is in `docs/UI-AUDIT.md`. Done: the home
      screen's blank space and cut-off list, the problem list by topic, Reset timer with no question and an Undo, the
      component wheel that fits its room (a test at six window sizes), the local model card's leftovers, the step picker
      and the tour card at 390 px, and the README's Node version. Left for phase 21: demoting rarely used controls, since
      the layout move changes where they live.
- [x] Phase 21 (M11b): done on branch `phase-21`, for review (D161 to D166). The drafting-table look: warm paper, deep ink and one
      teal accent in the page, the mark, the icons and the canvas paper; a dark theme that is the same table by lamplight, with the
      page and the canvas agreeing; Fraunces for titles; the step bar says where the interview is; a component names its
      technology on a chip; the tools stand in a rail down the left side of a board 701 by 560 or larger; the panel beside the
      board follows the selection (Style when something is selected, the guide and notes when not); the home screen is wider with
      lifting cards. The rough-drawing baselines (macOS) and the README pictures are retaken. Not done: demoting the top bar's
      buttons into menus (see `docs/UI-AUDIT.md` 13), and the pins that briefly disagree during a local review (14).
- UI after phase 15 (D104 to D109): the component wheel, the style panel on the right, a Reset timer button, and smoother
  motion. The wheel replaces the open-by-default left column.
- Phase 15 notes: the pre-flight dialog goes in front of `submit` in `app/feedback/useReviews.ts` (D76), with
  **Gentle checks** from `input.lints`. Every engine's events go through `makeRecord` (`review/record.ts`),
  which drops what names nothing and adds up the scores.
- Phase 17 notes: the library keeps the model in its own `webllm/…` caches, not `aakar-meaning-` (D122). `trusted-types` has `aakar-model` for its worker (D121).
- Phase 15 notes: the matcher's stemmer reads "rating" as "rate", so a rate limiter on the board meets it.
- Phase 15 notes: pictures come from `planImages` and `reviewImages`; pass `compactTo: COMPACT_TOKENS` for a
  pasted prompt. `previousReview` is typed and left empty until phase 16.
- Phase 18 notes: the app is local only (D41). Ask before publishing the `aakar` command to npm.
- Phase 18 notes: the server route (`localai/routes/server.ts`) takes a base address; give it the command's same-origin path as its default, and add the local-model run to the network test with a mocked server (`e2e/localmodel.spec.ts` has the fixture).
- Phase 19 notes: Settings holds the local model card (`app/localmodel/LocalModelCard.tsx`), Data and Remove (section 10.10, D128).
- Phase 19 notes: two-finger pinch on a touch screen, screenshot tests of rough rendering (section 15), and
  Settings, "Delete all my data" (section 12.7). Move folder sync from the home screen into Settings (D44).
  Before any database version that rewrites stored data, offer "Export everything" (section 12.1). At 390 px
  wide the top bar's buttons do not all fit.
- Phase 20 (Steady) and phase 21 (Look) come after phase 19, at the maintainer's request (21 December 2026). Do 20 before 21,
  because a new look would otherwise carry the bugs with it. Never name the whiteboard app this one resembles, in the app,
  docs, code or commits. Keep every button's accessible name, since the browser tests find buttons by it.
- Phase 20 notes: first drive the app in a browser at desktop, tablet and phone sizes and write a bug list ranked by severity
  (keep it in docs, not in chat). Then fix, in this order:
  (1) the component wheel (`palette/Dial.tsx`) must adapt: radius, item count and item size from the room it has, a compact
  arc on short windows, the existing drawer on phones, and screenshot tests at several sizes. The maintainer keeps the wheel;
  (2) **Reset timer** resets at once, with no confirmation (remove the `resetSure/resetYes/resetNo` prompt in
  `interview/StepBar.tsx`); offer an Undo toast for a few seconds unless the maintainer says not to;
  (3) the home screen has blank space under the list and the list looks cut off: find the height or overflow cause;
  (4) the problem list has no structure: group by **topic** by default, add a difficulty filter, search and chips, and
  compact cards with a difficulty tag (52 problems). Then: demote rarely used controls on the board screen into menus,
  land the logo and brand work, delete stray files (`2.ts`, ' 2' copies), steady the timing tests, and add screenshot tests
  for the home, board, wheel and dialogs so phase 21 cannot quietly break a layout. The hand-drawn canvas style stays as it is.
- Phase 21 notes: "the drafting table" look. The board keeps its hand-drawn shapes and Caveat text; the change is around it.
  Warm paper background, deep ink text and one deep teal accent in place of the indigo (update the mark in `docs/brand/`,
  `scripts/make-icons.mjs` and the icons). Inter for the UI, JetBrains Mono for the timer, numbers and chips, and one bundled
  serif for titles on the home screen and dialogs (open licence, no CDN). Make the interview steps the spine of the screen: a
  large stepper with progress, the timer and the current prompt, with the board under it. The right panel follows context:
  step guide, brief and notes when nothing is selected, Style when something is. Tools sit in a slim docked rail, not a
  floating pill. Components carry a small icon, their name and a tech or size chip. The home screen shows recent boards as
  cards, then problems grouped by topic. Design the dark theme properly (the canvas is inverted by a filter today). Do the
  colour, type and component work first and the layout move last, then update the `interview`, `layout` and `board` specs.
- Phase 20 notes (left open by phases 17 to 19, from the reviewer): in the pre-flight dialog the local model card's primary
  "Done" closes the whole dialog; a quota error partway through a download offers "try anyway" with no button for it; a
  failed download can show six buttons at once; "Remove downloaded model" shows for a local server and deletes nothing;
  at 390 px the tour card covers part of the bottom bar and sheet and the step picker is cut off to "Requirements 0:…";
  the README says Node 26 while `engines` allows `>=22.12`; pins and exports disagree briefly while a local review is
  being written (`useReviews.ts`). Phase 19 already fitted the top bar at 390 px and added pictures of the rough
  drawing (macOS only, D147): build on those, do not redo them.
- Phase 21 notes: the local model card, Settings, the first-run tour and the new `localmodel`, `network`, `tour` and
  `accessibility` specs are part of the restyle. Check contrast again on the new colours (item 16). Retake the README
  pictures and the rough-drawing baselines after the new look. Hold the public release (version tag, GitHub release,
  npm publish) until phase 21 is done, or retake the pictures first.

Node is at `~/.local/node` on this machine: `export PATH="$HOME/.local/node/bin:$PATH"`.
