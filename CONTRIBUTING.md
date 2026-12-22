# Contributing

Thank you for helping. This is a small project kept by one person, so a short, focused pull request is easiest to
review. Please read [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) first, and report a security problem privately as
[SECURITY.md](SECURITY.md) says, not in a public issue.

## Set up

Node 26 (see `.nvmrc`) and pnpm. Nothing is hosted: the app runs on your own computer.

```sh
pnpm install --frozen-lockfile
pnpm dev                     # http://127.0.0.1:5173, for working on the code
pnpm verify                  # everything CI runs: types, lint, format, tests, licences, build, bundle, browsers
```

Smaller steps while you work: `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm format`. The browser tests need
`pnpm exec playwright install` once, and run with `pnpm e2e`.

## Rules the project keeps

- **No telemetry, accounts, keys or paid services.** The app sends nothing but what [PRIVACY.md](PRIVACY.md) lists, and
  a test fails if another host appears.
- **Every dependency is pinned and has a permissive licence.** Add one only with a reason in your pull request, an
  exact version, and a green `pnpm check:licenses`. Fewer is better.
- **Text is shown as text.** Never `dangerouslySetInnerHTML`; anything from a file, a pasted reply or a model is data.
- **All words are in `apps/web/src/locales/en.json`**, so that someone can translate them. The app's name is written
  once, as `APP_NAME`, and a sentence says `{{appName}}` (a test finds a stray spelling).
- **Be kind in the interface.** Say what happened, what is still safe and one thing to try.
- **Every decision that departs from the specification** gets the next number in
  [docs/DECISIONS.md](docs/DECISIONS.md), with its reason.

## Adding a problem

A problem is one file, `apps/web/src/data/problems/<id>.json`. Copy a small one such as `bitly.json` and change:

1. The brief: `title`, `aliases` (other names people type), `summary`, `difficulty`, `tags`, and `brief` (what it is,
   four to six key actions, two to four notes on scale, two to four questions to ask the interviewer). No field of a
   brief is longer than 120 words. Write it yourself: do not copy another site's text.
2. `checks`: what a good design is expected to show, as lists of `requirements`, `entities`, `api`, `components`,
   `flows`, `deepDives` and `estimates`. Each item has an `id`, a `label`, `aliases` (words that mean it), a
   `weight` and a `hint` that says what to add. Name the criterion each counts for where it matters.
3. `author` and `license` (`CC0-1.0` or `MIT`).

Then run, from the repository root:

```sh
pnpm check:problems          # the schema and the rules every file must meet
pnpm fetch:model && pnpm build:vectors     # the meaning judge's numbers for your list (committed with the file)
pnpm test -u                 # makes the good and thin boards for your problem in fixtures/problems/
pnpm check:meaning           # the reworded board scores close to the good one, with the real model
```

Open the good and thin `.aakar` boards in the app and look at them: the good one should score high and say little is
missing, the thin one low. CI runs the same schema checks and fails on a broken file, a stale vector or a list whose
items cannot be matched.

## Adding a framework preset

A framework is `apps/web/src/data/frameworks/<id>.json`: its steps, each with a title, a time share (they sum to 1),
what to check and its criteria with anchors for scores 0, 2 and 4. Register it in `interview/frameworks.ts` and look
at `radio.json` and `classic-4.json` for the shape. `pnpm test` validates it, including that every step is judged.

## Adding words the app recognises

Phrases that stand for a kind of component (so that a box labelled "nginx" is read as a load balancer) are in
`apps/web/src/data/inference.json`, and words that stand for the same thing (`redis` for a cache) in `synonyms.json`. A phrase is plain words, not a
pattern. Add yours, and a test case in `apps/web/src/serialize/` if it fixes something. `pnpm test` then shows what
else it changes.

## Pull requests

- Keep it small, and say what and why. Link the issue if there is one.
- Add or change a test. A fix with a test that failed before it is the best kind.
- Run `pnpm verify`, or at least typecheck, lint, format and tests.
- Do not name or copy another whiteboard product, or read its file format (D11).

## Good first issues

- Translate `en.json` into your language (see [docs/ROADMAP.md](docs/ROADMAP.md)).
- Add a problem you know well, from the list above.
- Look over five of the good and thin boards in `fixtures/problems/` and report a list that is wrong.
- Improve a message that sounds blaming, or a label that needs a one-line explanation.
- Find a screen that cannot be used by keyboard alone, or with a screen reader, and describe it.
- Add a test for a case you found by hand.
