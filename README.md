# Aakar

A local-first whiteboard for practising system design interviews. Free and open source (MIT).

**Status:** version 1.0. You can draw and join shapes with arrows that follow them, group and frame them,
copy and paste, and add pictures and links. A library of system design components, with details for each,
templates and a capacity calculator, is built in. Boards are saved in your browser as you work, kept on a
home screen, and can be exported as PNG, SVG or `.aakar` files.

Since 1.0: a new board can be an interview, with a problem and its starting point, steps, a timer and notes
for each step. 52 practice problems are built in. An outline lists the board as a tree, from which it can be
renamed and joined up by keyboard. **Submit for feedback** runs a check on your own computer that matches
words and shapes, and you can also rate the design yourself. Each of the 52 problems has a list of what a
design is expected to show, and a problem of your own is checked on general points. Written feedback and
comparing reviews are not built yet. See [docs/PLAN.md](docs/PLAN.md).

Boards are kept only on your device. Clearing the browser's site data deletes them, so export what you want
to keep.

Aakar runs only on your own computer. It is not hosted anywhere.

## Run it

Needs Node 26 (see `.nvmrc`) and pnpm.

```sh
pnpm install
pnpm build && pnpm preview     # http://127.0.0.1:4173
```

Or run the built app with the `aakar` command, which serves it at `http://127.0.0.1:5757`, works offline and
passes three paths to your own Ollama (see [docs/COMMAND.md](docs/COMMAND.md)):

```sh
pnpm build && pnpm build:command
node packages/aakar/bin/aakar.mjs
```

Always open it at that address: a browser keeps boards separately for each one. `pnpm dev`
(http://127.0.0.1:5173) is for working on the code, and has its own set of boards.

## Check it

```sh
pnpm exec playwright install   # once
pnpm verify                    # types, lint, format, unit, licences, build, bundle, browser tests
pnpm audit                     # known vulnerabilities
pnpm check:problems            # the 52 problem files (also part of the unit tests)
pnpm bench                     # frame rates with 2,000 and 10,000 elements
```

## Demo: take a board to a chat

1. Draw a board, or import `fixtures/designs/bitly.strong.aakar`, and press **Submit for feedback**.
2. At the bottom of the tab, press **Download as a .zip** (or **Save to a folder** in Chrome and Edge).
3. Open a chat you already use, attach the `.png` pictures (start with `1-`) and paste `prompt.md`. A large board comes as one small overview and close-ups of its parts.

Aakar sends nothing and does not read the reply.

## Demo: M7c

1. `pnpm build && pnpm preview`, then open http://127.0.0.1:4173 and press **Boards**.
2. Under **Your boards**, import `fixtures/problems/bitly.good.aakar` and press **Submit for feedback**.
3. Import `bitly.thin.aakar` and submit it too: it scores far lower, and says what is missing.
4. Every problem has such a pair in `fixtures/problems/`.
5. `fixtures/designs/` holds ten designs written by hand, such as `bitly.strong.aakar`. They are the ones to
   judge the check against.

## Demo: M7b

1. `pnpm build && pnpm preview`, then open http://127.0.0.1:4173.
2. Start a new board with the problem **Bitly**. Add a web client, a service and a database, join them, and
   press **Submit for feedback**.
3. Open **High-level design**. The result now names what this problem expects, such as a cache for popular
   links and a source of unique codes.

## Demo: M7a

1. `pnpm build && pnpm preview`, then open http://127.0.0.1:4173.
2. Press `/` and add a web client, a service and a database. Press **Submit for feedback** or
   `Ctrl/Cmd Shift Enter`.
3. Open a step card. Press a chip such as `n1` to be shown that component.
4. Press **Self review**, rate a few points and save. Choose between the two reviews above the result.

## Demo: M6

1. `pnpm build && pnpm preview`, then open http://127.0.0.1:4173.
2. Press `Ctrl/Cmd K`, type `outline` and press `Enter`, or press **Outline** in the bottom bar.
3. Add a few components with `/`. In the outline, move with the arrow keys and press `Enter` to select one.
   `F2` renames it; **Connect to…** joins it to another.
4. Each row shows the id a check will know it by. `fixtures/boards/` holds sample boards and, beside each,
   the input a check would be given for it.

## Demo: M5b

1. `pnpm build && pnpm preview`, then open http://127.0.0.1:4173 and press **Boards**.
2. Under **Start from a problem**, search, or filter by difficulty and tag, and pick one.
3. Type part of a name in **Problem** to narrow the list, or a name of your own to fill in the card yourself.

## Demo: M5a

1. `pnpm build && pnpm preview`, then open http://127.0.0.1:4173.
2. Press **Boards**, then **New board**. Type `url shortner`, take the suggestion (Bitly) and press **Start**.
3. The panel shows the starting point. Press **Start timer**, open **Notes** and add requirements: `Enter`
   adds a line, `Tab` indents it, `Alt` with an arrow moves it.
4. Press `Alt+5` (or the **HLD** step) and draw. Turn on **Step colours**, then `Alt`-click a step to select
   what was drawn in it.
5. Press `Alt+6`, type a topic and press **New deep dive**. A frame appears; draw inside it.
6. Make another board in **Mock interview** mode: the clock starts at once and the help is hidden.
7. `Ctrl/Cmd \` shows or hides the panel.

## Demo: M4

1. `pnpm build && pnpm preview`, then open http://127.0.0.1:4173.
2. Press `/`, type `postgres` and press `Enter`. Or drag a component from the list on the left.
3. In the panel on the right, set replicas, shards and a role. The drawing shows them.
4. With one component selected, press `Ctrl/Cmd` and an arrow key, type a name and press `Enter`: a joined
   component appears on that side. After placing from the list by keyboard, press `Esc` first. Click the
   arrow to say its protocol, choose **Does not (async)** and number it.
5. Open **Templates** under the list and pick one. Select some shapes to save them as your own.
6. Press **Calculator**, type `10m` users and the rest, then **Insert on board**.
7. Press `Ctrl/Cmd K` and type `add redis`. `Ctrl/Cmd B` shows or hides the component list.

## Demo: M3b

1. `pnpm build && pnpm preview`, then open http://127.0.0.1:4173.
2. Draw something and press **Export**. Save a PNG or SVG, with or without background, light or dark.
3. Drop the PNG back on the canvas: it opens as a board you can edit.
4. Right-click for **Copy as PNG** and **Copy as SVG**. Right-click a frame for **Export frame as image**.
5. Press **Boards** for every board with its picture. Search, sort, open or delete them.
6. In Chrome or Edge, open **Advanced: folder sync** there and choose a folder. Each board is written to it
   as a `.aakar` file. Change a file outside the app and open its board: you are asked which to keep.

## Demo: M3a

1. `pnpm build && pnpm preview`, then open http://127.0.0.1:4173.
2. Draw something and name the board at the top. Reload: it is still there.
3. Open the same address in a second tab. Choose **Open read-only**, or **Take over**.
4. Export this board from **Export**, or everything from **Boards**, and import the file again there. You
   can also drop a `.aakar` file on the canvas.

## Demo: M2b

1. `pnpm build && pnpm preview`, then open http://127.0.0.1:4173.
2. Draw a box. With the pointer near it, pull one of the dots to empty canvas and pick a component.
3. Press `A`, choose **Elbow** in the panel and join two boxes. Drag a segment to adjust the route.
4. Press `F` and drag a frame around some boxes. Drag the frame by its name: its contents follow.
5. Select several things and press `Ctrl/Cmd G`. Right-click for the menu.
6. Press `9`, or drop or paste a picture. Press `E` to erase and `K` to point.

## Demo: M2a

1. `pnpm build && pnpm preview`, then open http://127.0.0.1:4173.
2. Press `R` and draw two boxes. Double-click a box, type its name, then press `Esc`.
3. Press `A` and drag from one box to the other. Press `Enter` to label the arrow. Draw a second arrow back:
   the two run side by side.
4. Drag a box. Its label and arrows follow. `Ctrl/Cmd Z` takes it all back.
5. Select an arrow and drag the small handle between its ends to bend it. The panel changes its arrowheads.
6. Press `T` and click for a line of text, or drag for a box that wraps.
7. Hold `Ctrl/Cmd` while drawing an arrow to keep its ends loose.

## Demo: M1

1. `pnpm build && pnpm preview`, then open http://127.0.0.1:4173.
2. Press `R` and drag to draw a box. `D`, `O`, `L` and `P` draw a diamond, ellipse, line and pencil stroke.
3. Drag a shape by its edge. Use the handles to resize and rotate it (`Shift` keeps the shape, `Alt` works
   from the centre). Magenta guides show when edges line up.
4. Change colours and fill in the panel on the left. `Ctrl/Cmd Z` undoes, with `Shift` to redo.
5. Scroll to pan, `Ctrl/Cmd` + scroll or pinch to zoom, `Shift 1` to see everything.

## Demo: M0

1. `pnpm build && pnpm preview`, then open http://127.0.0.1:4173.
2. Press **Theme** or `Shift Alt D` to move between system, light and dark. Reload; the choice stays.
3. Reload once, stop the server and reload again. The page still opens, from the service worker.
