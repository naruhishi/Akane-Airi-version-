# Akane Handoff

This document gives a new agent session the state of the Akane fork and the open request of the owner.
Read the root `AGENTS.md` first. This document does not replace its rules.

## Fork

| Item | Value |
| --- | --- |
| Repository | `naruhishi/Akane-Airi-version-`, a fork of `moeru-ai/airi` |
| Work branch | `naruhishi/feat/local-only`. Do not commit to `main`. |
| Product name | Akane, the renamed `apps/stage-tamagotchi` desktop app |
| Owner language | Spanish. Reply to the owner in Spanish. Write repository text in English. |
| Target hardware | Windows on x64, an NVIDIA GPU with 6 GB VRAM, 32 GB RAM |

## Releases

The workflow `.github/workflows/release-akane.yml` builds the Windows installer on each push to the work branch.
It publishes a pre-release with the tag `akane-<run number>` and the file `Akane-<version>-windows-x64-setup.exe`.

- The release job creates the tag with `GITHUB_TOKEN`, so the upstream release workflows do not start.
- Do not push tags yourself. `release-docker.yaml` starts on every tag.
- `gh` GraphQL commands fail in Claude Code cloud sessions. Use `gh api repos/<owner>/<repo>/...` there.
- The latest release is `akane-4` at commit `45fda4b`. The installer is about 426 MB.

## What the fork changed

Each item gives the commit that made the change.

1. `6547f37`: `isLocalOnlyBuild()` in `packages/stage-shared/src/env-vars.ts`. `VITE_LOCAL_ONLY` is true by default in the app configs.
   A local-only build has no account, no AIRI Cloud, no cloud sync, no analytics, no Sentry, and no auto-updater.
2. `0c63844` and `bb59e0c`: a bundled Tachie avatar in `packages/stage-ui/src/assets/tachie/models/akane/`.
3. `7140117`: the app name Akane.
4. `71bdb00`: the main process downloads and runs `llama-server` from llama.cpp `b12644`.
   - Code: `apps/stage-tamagotchi/src/main/services/airi/local-llm/` (catalog, download, archive, server, manager).
   - Contracts: `apps/stage-tamagotchi/src/shared/eventa/local-llm.ts`.
   - Settings page: `apps/stage-tamagotchi/src/renderer/pages/settings/providers/chat/llama-cpp-local.vue`.
   - Provider: `packages/stage-ui/src/libs/providers/providers/llama-cpp-local/index.ts`.
   - The owner can download a catalog model or add own GGUF files, and switch models in the app.
5. `b79199c`: the release workflow.
6. `d56a6e7`: local models get images through a projector (`--mmproj`), a 16K context, a thinking switch, and tools.
   The `web_search` tool can use Serper (Google) and SearXNG. The main process sends these requests (`main/services/airi/web-search/`).
7. `a98de00`: Sherpaw bundles the Kroko Spanish speech recognition model.
   `packages/vite-plugin-sherpaw/src/pack.ts` builds its preload pack from the sherpa-onnx archive. The model license is CC-BY-SA 4.0 (Banafo).
8. `45fda4b`: the chat prompt frame comes from i18n (`base.prompt.*` in `packages/i18n/src/locales/{en,es}/base.yaml`).
   A Spanish user gets Spanish format, memory, card, recipe, voice, control, and web search text, and a reply language line.

The Desktop Host keeps the AIRI confirmation for the Full mode in each chat. The owner asked for full control of Windows.

## Open request

The owner wrote this on 2026-11-27, in Spanish:

> cambie la IA principal por esta https://huggingface.co/ggml-org/gemma-3-4b-it-GGUF quisiera que me ayudes a que se integre con los modulos del programa que estamos desarrollando, que pueda ver y usar mi PC, tambien seria bueno incluir los modelos necesario para poder escucharla hablar en vez de solo texto, algo que tambien quiero que se realice es que pueda acceder a internet mediante el modulo de conexion a internet y si no esta crear uno para que pueda tomar informacion de internet y si es necesario hacerlo desde mi propia computadora

The request has four parts. Speech recognition in Spanish already works well for the owner.

### 1. The main model

Status: done. The owner first asked for Gemma 3 4B, then chose Gemma 4 E4B after a comparison.

- At `b12644`, the GGUF template of Gemma 3 4B has no tools. llama-server drops the tools without an error, and the model invented a search result.
  A custom chat template made the tool calls work, but Gemma 3 called tools for questions that needed none.
- Gemma 4 E4B has native tool calls. llama-server at `b12644` has a Gemma 4 handler, so the catalog entry needs no custom template.
- Tests of Gemma 4 E4B on the CPU build of `b12644`, with thinking on and off:
  - A question with an answer that the model knows: an answer without a tool call.
  - "Abre el Bloc de notas y escribe ...": `open_app`, then `type_text` after the first result, then a confirmation.
  - A web search call, its tool result, and the answer, in Spanish: correct.
  - Image input with tools present: correct.
- The Q4_K_M weights (4.64 GiB) and the projector (0.52 GiB) almost fill a 6 GB GPU. llama.cpp puts the rest in RAM.
- The model takes audio input, but it gives text output only. Speech output still needs part 3.
- Not tested: the full AIRI tool list and system prompt in the app, and the CUDA build.

### 2. See and use the PC

Status: done, except a test on Windows.

- The `computer_use` Electron tool (AUV CLI) denies all observation. See `docs/ai/adr/2026-11-09-native-observation-admission.md`. It was not changed.
- The bundled Terminal MCP server serves `computer_observe`, `computer_act`, and `computer_verify`. Its observation captures the whole display, and each action asks for approval in the chat window.
  The owner asked to reuse the **Use computer** switch and the approval picker of the chat window. These already gate the bundled Terminal tools.
- The bundled Terminal was off by default. A local-only build now starts it when the MCP config has no `terminalEnabled` (`isBundledTerminalEnabled` in `shared/mcp-config.ts`).
- llama-server at `b12644` with Gemma 4 E4B read a screenshot from a `tool` message with an `image_url` part.
- Not tested: the bundled Terminal on Windows, and a short task such as "open Notepad and type a line" in the real app.

### 3. Speech output in Spanish

Status: done, except a test on Windows. The owner chose the native sherpa-onnx addon.

- `sherpa-onnx-node` 2.0 removed espeak-ng. Piper text then needs an external phonemizer, and Node has none. The app pins 1.13.8.
- In Electron, the addon fails with "External buffers are not allowed". `enableExternalBuffer: false` in each request fixes it.
  A test in Electron 43.8.4 with `ELECTRON_RUN_AS_NODE` spoke a sentence after the fix.
- The voices come from the Hugging Face repositories of the sherpa-onnx author (`csukuangfj/vits-piper-*`), pinned by revision, size, and SHA-256.
- Spanish needs only 7 espeak-ng files: `phondata`, `phonindex`, `phontab`, `intonations`, `es_dict`, `lang/roa/es`, and `lang/roa/es-419`.
- On a CPU with 2 threads, a sentence of 4.6 seconds took 0.24 seconds.
- Not tested: the packaged Windows addon from `app.asar.unpacked`, and the speech pipeline of the app with this provider.

### 4. Internet access from the PC

Status: done, except a test in the real app.

- The owner chose a search without a key: DuckDuckGo and Wikipedia together, and Serper as the last option when its key is set.
  - Terms: the DuckDuckGo terms and acceptable use policy have no rule about automated queries.
    The policy forbids to "frame, inline link, or similarly display any portion of the services within another service".
    The Wikimedia API asks for a User-Agent with a name and a contact.
  - From a cloud computer, DuckDuckGo answered with a bot check (HTTP 202) once, and Wikipedia with HTTP 429. A GET to DuckDuckGo then gave results.
- The `web_fetch` tool reads one page. Main downloads it (`web-search/page.ts`) and the renderer extracts the text with `DOMParser`.
- Not tested: `electronPageTransport` in a real Electron process. Electron in a cloud session does not trust the certificate of the agent proxy.

### 5. Images in the chat

The owner asked on 2026-11-28 that the assistant can show images in the chat.

Status: done, except a test in the real app.

- The Markdown renderer already showed `![...](url)` images. The model had no image URLs and no guidance.
- The `image_search` tool finds free images on Wikimedia Commons through main. The guidance tells the model to write a Markdown image.
- Assistant replies load remote images only from `upload.wikimedia.org` and `thumb.wikimedia.org`. Other images become links, so an injected page cannot load a tracking URL.
- Commons moved its thumbnails to `thumb.wikimedia.org`. The first version accepted only `upload`, so no image showed. Gemma 4 E4B then wrote a correct Markdown image in a test.
- On Windows, `computer_act` could not start a program: AUV only activates an open window, and the openable app list was empty.
  The AUV executor now starts 10 known apps by a fixed `Start-Process` target. Other programs start through `terminal_exec`.
- In akane-7, the owner saw no tool call for an image or for Notepad. Web search was off by default, so `image_search` was missing. Local-only builds now start with web search on.
- A test with the Spanish AIRI prompt, the Iru card, and the real bundled tools: Gemma 4 E4B called `image_search` for an image.
  For "abre la calculadora", it called `computer_act` open in some runs and wrote a `CALL` token in others. The `CALL` syntax of the prompt confuses a 4B model.

## Checks

- Run commands from the repository root. Add `--config.verify-deps-before-run=false` to `pnpm` when pnpm stops to verify dependencies.
- Build `packages/i18n`, `packages/provider-inference`, and `packages/vite-plugin-sherpaw` with `tsdown` after you change them. Other packages import their `dist`.
- On Node 22, the test `routes cancellation from a follower window to the leader runtime` in `packages/stage-ui/src/stores/chat.contract.test.ts` fails. Node 22 has no `navigator.locks`. CI uses a newer Node.
- Report each check with its command and result, as the root `AGENTS.md` requires.

## Commits

- Use Conventional Commits, for example `feat(stage-tamagotchi): add Gemma 3 to the model catalog`.
- End each commit body with `Assisted-by: Claude Code:<model>`.
- Search the diff for private data before you push. Do not commit values from the owner's PC.
