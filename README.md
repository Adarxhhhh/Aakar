# Aakar

A local-first whiteboard for practising system design interviews. Free and open source (MIT).

**Status:** early development. Milestone M0 (scaffolding) is done, and the empty app is live at
https://adarxhhhh.github.io/Aakar/. There are no drawing tools yet.
See [docs/PLAN.md](docs/PLAN.md).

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
```

## Demo: M1a (engine core, no screen yet)

`pnpm test` exercises drawing data, undo and redo, and click detection. `pnpm exec vitest run performance
--silent=false` prints timings for boards of 2,000 and 10,000 elements.

## Demo: M0

1. `pnpm build && pnpm preview`, then open http://127.0.0.1:4173.
2. Press **Theme** or `Shift Alt D` to move between system, light and dark. Reload; the choice stays.
3. Reload once, stop the server and reload again. The page still opens, from the service worker.
