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

### 1. Gemma 3 4B as the main model

Status: done. The catalog has `gemma-3-4b` (Q4_K_M and the F16 projector) at revision `d0976223`.

- At `b12644`, the GGUF template of Gemma 3 has no tools. `/props` reports `supports_tools: false`, and llama-server drops the tools without an error.
- The app now starts Gemma 3 with `chat-templates/gemma-3-tools.jinja`. The llama-server autoparser reads its `<tool_call>` blocks as OpenAI tool calls.
- Tests with the real model on the CPU build of `b12644`, with thinking on and off:
  - Text in Spanish, image input, and image input with tools present: correct.
  - A web search call, its tool result, and the answer: correct. Streaming gives `tool_calls` deltas.
  - "Abre el Bloc de notas y escribe ...": two parallel calls, `open_app` and `type_text`, then a short answer.
  - "¿Cuánto es 7 por 8?": the model called `web_search`. A 4B model without tool training overuses tools.
- The original template refuses a second system message and tool messages. The new template accepts both.
- Not tested: the full AIRI tool list and system prompt in the app, and the CUDA build.

- Add `ggml-org/gemma-3-4b-it-GGUF` to `catalogModels` in `local-llm/catalog.ts`, with its projector, so that it reads images.
- Pin the revision, the file names, the sizes, and the SHA-256 values from the Hugging Face API. Do not copy them from memory.
- Gemma 3 has no tool-call tokens. Find out how `llama-server --jinja` at tag `b12644` handles tools for its template. Read `common/chat.cpp` of that tag.
- Test tool calls and image input with the real model before you promise them to the owner.
- Gemma 3 has no thinking mode. The thinking switch must not break its requests.
- `qwen3-vl-4b` in the catalog has native tool calls and reads images. Tell the owner if it is a better choice for computer use.

### 2. See and use the PC

- Computer use runs through `services/computer-use-mcp` with the AUV runner on Windows. Read `services/computer-use-mcp/AGENTS.md` and its README first.
- The Desktop Host and its approval modes are in `apps/stage-tamagotchi/README.md`. Tool exposure is in `packages/stage-ui/README.md`.
- Find out how a screenshot reaches a local vision model. A tool result of llama-server can carry text only, so check how the chat sends images.
- A 4B model can fail at multi-step tool use. Test a short task, for example "open Notepad and type a line".

### 3. Speech output in Spanish

- `kokoro-local` uses `kokoro-js` 1.2.1. Its voices are English only (`af_`, `am_`, `bf_`, `bm_`). It cannot speak Spanish.
- Candidate engines for local Spanish speech:

  | Option | Where it runs | Notes |
  | --- | --- | --- |
  | `sherpa-onnx-node` (npm 2.0.3) with Piper VITS Spanish voices | Electron main, native addon | Fast on the CPU. The installer must unpack the `.node` file and its DLLs from the asar archive. |
  | Piper executable from a pinned release | Child process of main, like `llama-server` | Reuses the download and process code of `local-llm`. One process per request is slow. |
  | sherpa-onnx WASM speech build | Renderer | No native code. Slower than native. Sherpaw has no speech output package. |
  | Windows voices through `speechSynthesis` | Renderer | No model download. The voice quality is low. |

- sherpa-onnx publishes Piper Spanish voices in its `tts-models` release, for example Mexican, Argentine, and Spain voices. Confirm the exact names and licenses there.
- The root `AGENTS.md` requires that the owner chooses the library. Show this table to the owner and ask before you add a dependency.
- A speech provider can follow the `kokoro-local` shape: a custom `fetch` that returns audio. The app injects a host for main, as `setLocalLlmHost` does for the chat provider.

### 4. Internet access from the PC

- `packages/stage-ui/src/tools/web-search.ts` has the `web_search` tool. Tavily, DeepSeek, and Serper need a key. SearXNG needs a server.
- The owner wants the assistant to read information from the internet, from the PC, if necessary.
- Two parts are missing:
  - A search source without a key. The main process can send it, as it sends Serper requests now. Check the terms of each search site before you use it.
  - A `web_fetch` tool that reads one page. The main process must download the page, refuse local and private addresses, limit the size, extract the text, and wrap it in `untrusted_content` as `web_search` does.
- Keep the rule of `composeWebSearchToolsetPrompt`: the safety text is present when the tool is present.

## Checks

- Run commands from the repository root. Add `--config.verify-deps-before-run=false` to `pnpm` when pnpm stops to verify dependencies.
- Build `packages/i18n`, `packages/provider-inference`, and `packages/vite-plugin-sherpaw` with `tsdown` after you change them. Other packages import their `dist`.
- On Node 22, the test `routes cancellation from a follower window to the leader runtime` in `packages/stage-ui/src/stores/chat.contract.test.ts` fails. Node 22 has no `navigator.locks`. CI uses a newer Node.
- Report each check with its command and result, as the root `AGENTS.md` requires.

## Commits

- Use Conventional Commits, for example `feat(stage-tamagotchi): add Gemma 3 to the model catalog`.
- End each commit body with `Assisted-by: Claude Code:<model>`.
- Search the diff for private data before you push. Do not commit values from the owner's PC.
