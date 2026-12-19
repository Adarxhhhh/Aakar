# Aakar

A local-first whiteboard for practising system design interviews. Free and open source (MIT).

**Status:** early development. You can draw rectangles, diamonds, ellipses, lines, pencil strokes, text
and arrows. Shapes and arrows take labels, and arrows stay attached to the shapes they join. Boards are not
saved yet. See [docs/PLAN.md](docs/PLAN.md).

The app is published at https://adarxhhhh.github.io/Aakar/.

## Run it

Needs Node 26 (see `.nvmrc`) and pnpm.

```sh
pnpm install
pnpm dev          # http://127.0.0.1:5173
```

## Check it

```sh
pnpm exec playwright install   # once
pnpm verify                    # types, lint, format, unit, licences, build, bundle, browser tests
pnpm audit                     # known vulnerabilities
pnpm bench                     # frame rates with 2,000 and 10,000 elements
```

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
