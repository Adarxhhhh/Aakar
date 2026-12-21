# Notices

Aakar is released under the MIT licence ([LICENSE](LICENSE)). It is built on open-source parts, listed here with what
the licence of each asks. Everything that ships is permissive (MIT, Apache-2.0, ISC, BSD, CC0, 0BSD or the SIL Open
Font Licence); `pnpm check:licenses` fails on anything else, and names the few build-time tools allowed an exception
([docs/DECISIONS.md](docs/DECISIONS.md), D1 and D131). The same list is in the app under **Settings, About**.

## The sentence model that is bundled

The built-in check reads meaning with a small sentence model, **all-MiniLM-L6-v2**, in the 8-bit ONNX form prepared by
Xenova (`Xenova/all-MiniLM-L6-v2`, revision `751bff37182d3f1213fa05d7196b954e230abad9`). It is not stored in this
repository: `pnpm fetch:model` downloads it at build time from the pinned revision and refuses a file whose SHA-256
differs, and the build puts it in the app so that it works offline.

> all-MiniLM-L6-v2 is licensed under the Apache License, Version 2.0. You may obtain a copy of the licence at
> <https://www.apache.org/licenses/LICENSE-2.0>. The model is distributed on an "AS IS" basis, without warranties or
> conditions of any kind. It was made by the Sentence-Transformers project from Microsoft's MiniLM, and prepared for
> the browser by Xenova. This is a notice of the licence under which it is used here; the model has not been modified
> by Aakar beyond the 8-bit conversion that the file already carries.

Its runtime is `onnxruntime-web` (MIT), reached through `@huggingface/transformers` (Apache-2.0).

## Chat models that can be downloaded

No chat model is bundled, and none is fetched until a person presses **Download**. Pressing it means accepting that
model's licence, which is linked here and in the window where the choice is made.

| Model      | Licence                                                                |
| ---------- | ---------------------------------------------------------------------- |
| Gemma 3 1B | [Gemma Terms of Use](https://ai.google.dev/gemma/terms)                |
| Qwen3.5 2B | [Apache-2.0](https://huggingface.co/Qwen/Qwen3.5-2B/blob/main/LICENSE) |
| Qwen3.5 4B | [Apache-2.0](https://huggingface.co/Qwen/Qwen3.5-4B/blob/main/LICENSE) |

They are fetched, run and kept by `@mlc-ai/web-llm` (Apache-2.0), and the compiled model libraries come from
`raw.githubusercontent.com`. The hosts a download uses are `huggingface.co`, `us.aws.cdn.hf.co` and
`raw.githubusercontent.com`, as [docs/LOCAL-MODELS.md](docs/LOCAL-MODELS.md) and [PRIVACY.md](PRIVACY.md) say.

## Libraries that ship with the app

| Package                                                                                      | Licence    | Used for                                       |
| -------------------------------------------------------------------------------------------- | ---------- | ---------------------------------------------- |
| react, react-dom, i18next, react-i18next, fflate, zod, roughjs, perfect-freehand, open-color | MIT        | the screens, words, zip files, checks, drawing |
| dexie                                                                                        | Apache-2.0 | keeping boards in the browser                  |
| fractional-indexing                                                                          | CC0-1.0    | the order of shapes                            |
| @huggingface/transformers, @mlc-ai/web-llm                                                   | Apache-2.0 | the sentence model and the optional chat model |
| @fontsource-variable/inter, caveat and jetbrains-mono                                        | OFL-1.1    | the fonts, served from the app's own address   |

The 52 problem files and their lists were written for this project and are released under CC0-1.0 or MIT, as each
file says.

Build and test tools (Vite, Vitest, Playwright, TypeScript, ESLint, Prettier and others) do not ship to users. Their
licences are checked by the same command.
