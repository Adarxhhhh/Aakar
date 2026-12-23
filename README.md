# Aakar

A local-first whiteboard for practising system design interviews. Free and open source (MIT).

You pick a problem, read what it is and what to ask, draw your design with components that know what they are, keep
notes for each step of an interview, and get feedback on the result. It runs on your own computer, keeps everything
in your browser, needs no account and no key, and works with no network at all.

![A design on the board, with the problem and the steps](docs/images/board.png)

## What you can do

- **Draw.** Boxes, diamonds, ovals, arrows that follow the shapes they join, text, pencil, frames and pictures, with a
  hand-drawn look. Press `/` for a library of about 50 components (a cache, a queue, a load balancer and more) and place one
  already joined to what you are drawing.
- **Practise a whole interview.** 52 built-in problems each open with a **Starting point** card: what it is, what to
  ask the interviewer, what scale to expect. Steps, a timer and a notes form for each step keep you to time.
- **Get feedback with nothing set up.** **Submit for feedback** runs a check on your computer that reads words,
  meaning and shapes, and tells you what is covered and what is missing, step by step, with a score you can see the
  reasoning for. You can also rate your own design.
- **Ask for more, if you want it.** Copy a prompt to a chat of your own and paste the reply back, or download a small
  model that writes the feedback on your own device. Neither is needed, and nothing is fetched until you press
  **Download**.
- **Keep what you make.** Boards save as you draw. Export a board as PNG (with the drawing inside), SVG or an `.aakar`
  file, or everything as a `.zip`. Chrome and Edge can also keep boards as files in a folder you choose, for git or a
  synced drive.

![Feedback on a board, with what went well and where to go next](docs/images/feedback.png)

## Start it

Aakar runs only on your own computer. It is not hosted anywhere.

```sh
pnpm install
pnpm build && pnpm preview     # then open http://127.0.0.1:4173
```

Built and tested with Node 26 (see `.nvmrc`) and pnpm; `package.json` allows Node 22.12 or later, which CI does not test. Or run the built app with the `aakar` command, which serves it at
`http://127.0.0.1:5757`, works offline and passes three paths to your own Ollama (see
[docs/COMMAND.md](docs/COMMAND.md)). That is just `npx @adarxhhhh/aakar`, with nothing to install; from a clone of this repository:

```sh
pnpm build && pnpm build:command
node packages/aakar/bin/aakar.mjs
```

Always open it at the same address: a browser keeps boards separately for each one. In Chrome or Edge you can also
install it from the address bar, to get its own window.

The first time it opens it offers a one-minute tour over a sample board, with feedback written by hand for it, so you
can see everything before you draw. Skip it, and find it again in **Settings**.

## Feedback, from simple to deep

| Way                           | Needs                                          | What you get                                                   |
| ----------------------------- | ---------------------------------------------- | -------------------------------------------------------------- |
| Built-in check (default)      | Nothing                                        | A score and findings for each step, instantly, offline         |
| Copy and paste                | A chat window you already use                  | Your own chat's deeper review, read back and scored by the app |
| A small model, on your device | A download, once, and a device that can run it | The model judges the design itself, with no built-in check     |

The model's judgement is its own: it scores each criterion for your level, and a small model can be wrong about whether a design is correct, so the built-in check stays the steadier choice. See
[docs/LOCAL-MODELS.md](docs/LOCAL-MODELS.md) for the sizes, the hosts and how to remove one.

## Privacy

No telemetry, no accounts, no keys, no hosting. Your boards stay in your browser. [PRIVACY.md](PRIVACY.md) lists every
place the app can send anything and exactly what, and **Settings, Delete all my data** removes the lot. Boards are kept
only on your device, so clearing the browser's site data deletes them: export what you want to keep.

## For everyone

Every control can be reached by keyboard (press `?` for the list, `Ctrl/Cmd K` to find anything), and a board can be
built, renamed and joined up from the **Outline** with the keyboard alone. Contrast meets WCAG 2.2 AA, motion stops when
your system asks for less, text scales to 200%, and the layout works on a phone. Light, dark or system colours.

![The same in the dark theme](docs/images/board-dark.png)

## Check it

```sh
pnpm exec playwright install   # once
pnpm verify                    # types, lint, format, tests, licences, build, bundle, the command, browser tests
pnpm audit                     # known vulnerabilities
pnpm bench                     # frame rates with 2,000 and 10,000 elements (needs a GPU)
```

Browser tests run in Chromium, Firefox and WebKit, including an accessibility check of every key screen in both
themes, an offline run, and a test that records every network request and fails if one goes anywhere unexpected.

## Help and the rest

- [CONTRIBUTING.md](CONTRIBUTING.md): how to add a problem, a framework preset or a phrase, and the rules the project keeps
- [SECURITY.md](SECURITY.md): reporting a problem privately
- [docs/ROADMAP.md](docs/ROADMAP.md), [docs/DEMOS.md](docs/DEMOS.md) and [docs/DECISIONS.md](docs/DECISIONS.md)
- [docs/RELEASE-CHECKLIST.md](docs/RELEASE-CHECKLIST.md) and [docs/RELEASE-NOTES.md](docs/RELEASE-NOTES.md)
- [NOTICE.md](NOTICE.md): the open-source parts, and the licences of the models
- [docs/PLAN.md](docs/PLAN.md): how it was built, phase by phase

Aakar is released under the MIT licence ([LICENSE](LICENSE)).
