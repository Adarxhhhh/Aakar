# Local models

A local model gives written, friendly feedback with no account, no key and no cost, and it never sends the board
anywhere. It is optional: the built-in check works without it. Asked for feedback, the model **judges the design
itself** and the built-in check is not run for it. For each step it is given the problem, your level, the step's
criteria, your notes and the whole board, and it scores each criterion from 0 to 4 and says what is right, what is
wrong and what to do. The app adds the scores up, as it does for a pasted chat reply. A small model can be wrong, most
of all about whether a design is correct, so the review says whose judgement it is, and the built-in check is the
steadier choice (see D168). A step is given three minutes: one the model cannot answer in that time is left out of the
total, and the review says so (D169). It also drafts a Starting point card for a problem that is not built in (it is sent
only the typed name and the level).

Nothing is fetched until the person presses **Download** (or **Use Chrome's AI**). The choices are in the window that
opens from the link under a built-in result (**Get written feedback with a local model**), from the **Local model**
choice in the pre-flight dialog, from the chip in the top bar and from the command list.

## Routes

| Route                     | What it is                                                                     | Needs                                                                            |
| ------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| Chrome's built-in AI      | Chrome's `LanguageModel` (the Prompt API, Gemini Nano), kept by Chrome.        | A recent desktop Chrome that reports it as usable.                               |
| In this browser           | A small open model run by WebLLM on WebGPU in a worker, kept in Cache Storage. | WebGPU: Chrome or Edge 113 or later, Firefox 141 or later on Windows, Safari 26. |
| A server on this computer | Your own Ollama, or any OpenAI-compatible server, at `127.0.0.1`.              | The server running, with a model pulled. The app installs and starts nothing.    |

Only the routes that can work on the device are shown. `localhost` is read as `127.0.0.1`, and no other address is
accepted. If the browser blocks the call, Ollama has to allow this page's address
([Ollama's notes on allowed origins](https://docs.ollama.com/faq#how-can-i-allow-additional-web-origins-to-access-ollama)).
Opened through the `aakar` command ([COMMAND.md](COMMAND.md)), the page reaches your Ollama by the command's own
path, `/ollama`, so that Ollama's allowed origins need no set-up.

## Sizes of the in-browser model

Pressing Download means accepting the licence of the model. The repository bundles no model.

| Size            | Model      | Id                         | Download | Graphics memory | Licence                                                                |
| --------------- | ---------- | -------------------------- | -------- | --------------- | ---------------------------------------------------------------------- |
| Tiny            | Gemma 3 1B | `gemma3-1b-it-q4f16_1-MLC` | 602 MB   | about 0.7 GB    | [Gemma Terms of Use](https://ai.google.dev/gemma/terms)                |
| Light (default) | Qwen3.5 2B | `Qwen3.5-2B-q4f16_1-MLC`   | 1,083 MB | about 2.2 GB    | [Apache-2.0](https://huggingface.co/Qwen/Qwen3.5-2B/blob/main/LICENSE) |
| Standard        | Qwen3.5 4B | `Qwen3.5-4B-q4f16_1-MLC`   | 2,390 MB | about 3.9 GB    | [Apache-2.0](https://huggingface.co/Qwen/Qwen3.5-4B/blob/main/LICENSE) |

Tiny is suggested when the device reports 4 GB of memory or less, Light otherwise. Standard is never chosen for
anyone. A size that fails its self-test or runs out of memory is remembered and not suggested again.

## Where the files come from

The list, with the revision of each model and a SHA-256 hash of the files that are run or read as settings (the
compiled library, `mlc-chat-config.json`, the tokenizer), is `apps/web/src/data/local-models.json`. The library
refuses a file whose hash differs. `node scripts/pin-local-models.mjs` makes the list again, and is the only thing
that contacts these hosts outside the app. The page may connect to exactly these hosts, besides itself and
`127.0.0.1`, and the content security policy is built from the same list:

- `https://huggingface.co` (the model's files, which redirect to the next)
- `https://us.aws.cdn.hf.co` (where Hugging Face serves the large files from)
- `https://raw.githubusercontent.com` (the compiled model library, a `.wasm` file)

If a download is refused with a message naming another address, that host is missing from the list.

## Storage

The library keeps the model in Cache Storage under `webllm/model`, `webllm/config` and `webllm/wasm`. The service
worker deletes only caches that begin `aakar-shell-` or `aakar-meaning-`, so it never touches these (a test says so).
**Remove downloaded model** deletes the files of every size. The person may ask the browser to keep the download, with
a plain reason, and nothing is asked for unprompted.
