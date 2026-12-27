# Release notes

## 1.4.0 (26 December 2026)

Since 1.3.2.

### Changed

- **Text boxes count as explanations.** The folder, `.zip` and copy-and-paste prompt now say that every text box is
  part of your explanation, whether or not it names its topic, touches a part or was written during a step. A box is
  no longer exported with a default step, and is never cut from a large board.
- **The built-in check reads a remark with what it is about:** the part it is on, or its deep-dive frame. A deep dive
  explained on the board counts even with no step chosen.
- **The local model sees more of what you wrote:** up to 2,000 characters of remarks, in place of six of 80
  characters each, and the notes typed into a part's details.

### Fixed

- Pressing an option on the Style tab no longer jumps to another tab.

## 1.3.2 (23 December 2026)

1.3.1 under a name npm accepts. npm refused the package name `aakar` (too similar to `faker`), so the command is
published as `@adarxhhhh/aakar`: `npx @adarxhhhh/aakar`, or `npm install -g @adarxhhhh/aakar`. The command you type
afterwards is still `aakar`. The app has no other change, and neither 1.3.0 nor 1.3.1 was published.

## 1.3.1 (23 December 2026)

1.3.0 with the fixes that CI and SonarCloud turned up after it was tagged. `v1.3.0` was tagged on a commit whose CI run
was red, so take 1.3.1. There are no new features.

- Code tidied to meet SonarCloud's limits (complexity, optional chains, a security rating), with the same behaviour.
- Tests made steadier on Windows and in WebKit.
- Two small fixes: the `/` key goes back to the component search only while that search does not have the focus, and a
  board can be saved a moment after its first export.

## 1.3.0 (23 December 2026)

Since 1.2.0. Everything here is built and tested; the `aakar` command reached npm in 1.3.2, as
`@adarxhhhh/aakar`. See [RELEASE-CHECKLIST.md](RELEASE-CHECKLIST.md) for what is left to do.

### New

- **A first run you can follow.** The first time the app opens it offers a one-minute tour over a sample board for the
  link shortener, with feedback written by hand and marked _Sample feedback, not AI-generated_. Skip it at any point;
  find it again in Settings.
- **Settings.** Colours, usual level, tone and depth; the local model; your data (storage used, **Export
  everything**, **Import**, **Delete all my data**); a read-only list of shortcuts (press `?`); and About, with the
  version, the licence and what the app is built on. Technical options, including folder sync, sit under an
  **Advanced** toggle that remembers its state. Folder sync has moved here from the home screen.
- **Delete all my data** removes the boards, reviews, templates, preferences, every cache (a downloaded model
  included) and the offline copy of the app from this browser, after one clear question.
- **Undo for a deleted board**, on the home screen.
- **Two fingers on a touch screen** pan and zoom the board, and draw nothing.
- **A local model**, optional. Chrome's built-in AI, a small model in the browser, or a server of your own on this
  computer, which judges your design itself (the built-in check is not run for it) and drafts a Starting point card for
  a problem of your own. Nothing is fetched until you press **Download**; a small model can be wrong, so its review
  says whose judgement it is. See
  [docs/LOCAL-MODELS.md](LOCAL-MODELS.md).
- **The `aakar` command.** `npx @adarxhhhh/aakar` serves the app on `127.0.0.1:5757`, works offline and
  passes three paths to your own Ollama. See [docs/COMMAND.md](COMMAND.md).
- **Review tools.** Pins on the board, copy a suggestion as a sticky note, a re-review that says what is resolved, still
  open and new, and Markdown and printable exports of a review (these were in 1.2.1).
- A comment written by a model or a chat now says **Not shown on the board** where it points at nothing.

### Changed

- The top bar fits at 390 px wide: the colours button gives way to Settings and the shortcut, and every other button
  stays on screen.
- The new board dialog starts with the cursor in the problem field.
- A dialog's backdrop no longer fades when your system asks for less motion.
- The page that appears if something breaks says what happened, that your work is safe, and one thing to try, with the
  code under **Details**.
- Before an update that would rewrite stored boards, the app offers **Export everything** first. No update so far does
  this, so nothing asks yet.

### Checked

- WCAG 2.2 AA checks on every key screen in light and dark, text at 200%, reduced motion, and a path from the first page
  to a result and through the Outline view that needs no pointer.
- The first canvas is usable well inside 2 seconds, a board of 2,000 elements uses a few megabytes of script memory, the
  first page's JavaScript is about 348 KB gzipped (budget 400 KB), and the app works with no network at all short of
  downloading a model.
- No secret is stored, logged, sent or exported: a session is gone through afterwards for every kind of one.
- Pictures of the rough drawing, in light and dark, one set for each browser engine (macOS to start; see the checklist).

### Needs care when updating

Boards made in 1.2.x open as they are. A board exported with this version that holds the sample feedback opens in
older versions (the marker is an ordinary field). Boards made through the `aakar` command live at its own address and are
moved between addresses with Export and Import.
