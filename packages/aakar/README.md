# aakar

Runs Aakar, a local-first whiteboard for practising system design interviews, on your own computer.

```sh
npx @adarxhhhh/aakar            # nothing to install
npm install -g @adarxhhhh/aakar && aakar
```

Needs Node 20 or later. It serves the app from inside this package at `http://127.0.0.1:5757` and opens your
browser. It works offline.

| Flag                  | What it does                      |
| --------------------- | --------------------------------- |
| `-p`, `--port <port>` | Serve on this port (default 5757) |
| `--no-open`           | Do not open the browser           |
| `-v`, `--version`     | Print the version                 |
| `-h`, `--help`        | Print help                        |

If the port is busy it says so and suggests another. It never switches port by itself, because the browser keeps
boards for each address.

## What it does with the network

It listens on `127.0.0.1` only and answers only requests addressed to itself. It forwards three paths to your own
Ollama at `127.0.0.1:11434`, so that the app can use a local model without any Ollama set-up, and refuses every
other path and host: `/ollama/v1/chat/completions` (POST), `/ollama/v1/models` and `/ollama/api/tags` (GET). It
makes no other network calls, checks for no updates and keeps no log of what it is sent.

Update with `npx @adarxhhhh/aakar@latest`, or `npm install -g @adarxhhhh/aakar@latest`.
