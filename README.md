# Aakar

A local-first whiteboard for practising system design interviews. Free and open source (MIT).

**Status:** early development. You can draw and join shapes with arrows that follow them, group and frame
them, copy and paste, and add pictures and links. Boards are saved in your browser as you work, and can be
exported as `.aakar` files. See [docs/PLAN.md](docs/PLAN.md).

Boards are kept only on your device. Clearing the browser's site data deletes them, so export what you want
to keep.

Aakar runs only on your own computer. It is not hosted anywhere.

## Run it

Needs Node 26 (see `.nvmrc`) and pnpm.

```sh
pnpm install
pnpm build && pnpm preview     # http://127.0.0.1:4173
```

Always open it at that address: a browser keeps boards separately for each one. `pnpm dev`
(http://127.0.0.1:5173) is for working on the code, and has its own set of boards.

## Check it

```sh
pnpm exec playwright install   # once
pnpm verify                    # types, lint, format, unit, licences, build, bundle, browser tests
pnpm audit                     # known vulnerabilities
pnpm bench                     # frame rates with 2,000 and 10,000 elements
```

## Demo: M3a

1. `pnpm build && pnpm preview`, then open http://127.0.0.1:4173.
2. Draw something and name the board at the top. Reload: it is still there.
3. Open the same address in a second tab. Choose **Open read-only**, or **Take over**.
4. From **Boards**, export this board or everything, and import the file again. You can also drop a
   `.aakar` file on the canvas.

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
