# Privacy

Aakar keeps your boards on your own device. It has no server, no account, no analytics, no telemetry and no
advertising, and it asks for no password, key or sign-in. This page lists every place it can send anything, and
exactly what.

## Where your data is

| What                                                 | Where                                                                    |
| ---------------------------------------------------- | ------------------------------------------------------------------------ |
| Boards, notes, reviews, saved templates, pictures    | Your browser's database (IndexedDB), on this device only                 |
| Small preferences (theme, panel size, level, tour)   | Your browser's `localStorage` and `sessionStorage`; keys below           |
| The app itself and the sentence model it checks with | Your browser's Cache Storage, so that it works offline                   |
| A downloaded chat model, if you chose one            | Your browser's Cache Storage (`webllm/…`), never in a board or an export |
| A folder you chose for folder sync                   | That folder, as `.aakar` files, written by your browser                  |

The preferences are named `aakar.theme`, `aakar.recent`, `aakar.preflight`, `aakar.level`, `aakar.advanced`,
`aakar.tour`, `aakar.panel`, `aakar.nudges`, `aakar.localModel` and, for this tab only, `aakar.home`. None of them
holds anything from a board, and none is a secret. The app stores no secret of any kind, because nothing in it asks
for one.

**Settings, Delete all my data** removes the database, every cache (including a downloaded model), the offline copy
of the app and all of those preferences from this browser, after one clear question. Files you exported, and any
folder you chose for folder sync, are not touched.

## Where anything can be sent

| Destination                                                      | What is sent                                                                                                                                                                                      | When                                                                                |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| The address the app is served from (`127.0.0.1`, or `localhost`) | Requests for the app's own files, from the computer that runs it. Nothing about a board.                                                                                                          | Whenever the page loads                                                             |
| `127.0.0.1`, on the port of a server you chose                   | For local feedback: the step being judged, its criteria, your notes for it, the parts and connections on the board, your level. For **Describe this product**: the name you typed and your level. | Only when you set up and use a **server on this computer**, such as your own Ollama |
| `huggingface.co`, `us.aws.cdn.hf.co`                             | A request for a model's files. No board, no note, no cookie: the ordinary details every web request has (your address and browser).                                                               | Only after you press **Download** for the in-browser model                          |
| `raw.githubusercontent.com`                                      | A request for the compiled model library, one `.wasm` file. The same ordinary details.                                                                                                            | Only after you press **Download**                                                   |

That is the whole list. It is held to by tests: `e2e/network.spec.ts` records every request of a full session and
fails if any host but the app's own address and `127.0.0.1` appears, or if a model host is asked before Download is
pressed, and `pnpm check:bundle` fails the build if a vendor of a remote AI service, or a field asking for an API
key, appears in the app. The page's content security policy lets it connect to nothing else.

Chrome's built-in AI is run and downloaded by Chrome itself. Aakar makes no request for it.

The **copy and paste** route sends nothing. You copy a prompt, paste it into a chat of your own, and paste the reply
back. What that chat does with it is for its own privacy policy.

## The `aakar` command

`aakar` listens on `127.0.0.1` only, makes no update check and no other network call, writes no log, and passes three
fixed paths to your own Ollama on `127.0.0.1:11434` and nothing else. See [docs/COMMAND.md](docs/COMMAND.md).

## Files you make

A `.aakar` file, a PNG with a drawing inside it, and an archive hold what is on the boards you export, and your
theme. They hold no key, no address and nothing that names you. A review's text is the review's: if a chat wrote
it, it may repeat what you pasted in.

## Questions and reports

For a privacy problem, use a private security advisory, as [SECURITY.md](SECURITY.md) says.
