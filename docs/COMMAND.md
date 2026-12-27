# The `aakar` command

`aakar` serves the built app on your computer and passes three paths to your own Ollama. It is the only Node code in
the repository (`packages/aakar/`, section 10.8). It has no dependencies, makes no network calls of its own and is for
Node 20 or later.

```sh
npx @adarxhhhh/aakar                  # nothing to install
npm install -g @adarxhhhh/aakar && aakar
aakar --port 6000 --no-open
```

| Flag                  | What it does                                                         |
| --------------------- | -------------------------------------------------------------------- |
| `-p`, `--port <port>` | The port. The default is 5757 (4173 is left for the preview server). |
| `--no-open`           | Do not open the browser.                                             |
| `-v`, `--version`     | Print the version.                                                   |
| `-h`, `--help`        | Print help.                                                          |

If the port is busy it says so and suggests the next one. It does not move on by itself, because the browser keeps
boards for each address. Boards made through the command are apart from boards at any other address; export and
import move them.

## What it sends

| To                         | What                                                                  | When                                                |
| -------------------------- | --------------------------------------------------------------------- | --------------------------------------------------- |
| The page, on `127.0.0.1`   | The app and its files, from inside the package                        | Each request for the app                            |
| `127.0.0.1:11434` (Ollama) | The request's JSON, for the three paths below, and nothing else of it | Only when the person uses a server on this computer |

Nothing else, ever: no update check, no log of requests, no other host. How the three forwarded requests are chosen,
and how everything else is refused, is in D135 and D136. `packages/aakar/lib/command.test.ts` holds each refusal to a
test, with a fake server in Ollama's place that must never be asked.

| The page asks                      | Ollama is asked             |
| ---------------------------------- | --------------------------- |
| `POST /ollama/v1/chat/completions` | `POST /v1/chat/completions` |
| `GET /ollama/v1/models`            | `GET /v1/models`            |
| `GET /ollama/api/tags`             | `GET /api/tags`             |

## Making and trying the package

```sh
pnpm build                 # the app
pnpm build:command         # copies it into packages/aakar/app (not in git)
pnpm check:command         # packs it, unpacks it elsewhere, runs it, asks it three things
```

## Publishing it (the maintainer's)

`@adarxhhhh/aakar` 1.3.2 was published on 23 December 2026 from the maintainer's laptop, so without provenance (step 4).
Tried from the registry in the macOS Terminal and on Windows, where `npx @adarxhhhh/aakar` worked (step 5). Nothing in the
repository publishes by itself. For the next version:

1. Check that the version is new: `npm view @adarxhhhh/aakar versions` should not list it. The plain name `aakar` was refused by npm
   as too similar to `faker` (D172), so the package is published under the maintainer's scope. The command you type is
   still `aakar`. If the scope or name has to change, so do the `npx` and `npm install -g` lines in `README.md` and
   `packages/aakar/README.md`.
2. Log in with `npm login`, with two-factor authentication on for publishing.
3. From a clean checkout: `pnpm install --frozen-lockfile && pnpm build && pnpm build:command && pnpm check:command`.
4. Publish from the CI of a hosted repository, for the provenance (section 14.1), with `id-token: write` permission:
   `cd packages/aakar && npm publish --access public --provenance`. From a laptop, leave out `--provenance`, which
   works only in CI.
5. Try it on a Windows PC, in Command Prompt and in PowerShell: `npx @adarxhhhh/aakar@<version>`, then `npm install -g @adarxhhhh/aakar`,
   `aakar`, and `aakar --port 6000`. Repeat in the macOS Terminal. Open the page, draw, reload. Turn the network off
   and start it again; it must still serve the app. With Ollama running, open **Set up a local model**, choose **A
   server on this computer**, and check that the address is already filled in and the models are listed.
