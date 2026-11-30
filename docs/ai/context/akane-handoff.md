# Akane Handoff

This document gives a new agent session the state of the Akane fork, the open problems, and the next steps.
Read the root `AGENTS.md` first. This document does not replace its rules.

Last update: 2026-11-30, after the release `akane-8`.

## Fork

| Item | Value |
| --- | --- |
| Repository | `naruhishi/Akane-Airi-version-`, a fork of `moeru-ai/airi` |
| Product | Akane, the renamed `apps/stage-tamagotchi` desktop app, in a local-only build |
| Owner language | Spanish. Reply to the owner in Spanish. Write repository text in English. |
| Target hardware | Windows on x64, an NVIDIA GPU with 6 GB VRAM, 32 GB RAM |
| Main model | Gemma 4 E4B (Q4_K_M) in the in-app llama.cpp runtime |
| Character in tests | The owner chats with the default card "Iru" |

## Branches and releases

- Work on a session branch, for example `claude/<name>`. Push there first.
- `main` is the release branch. Each push to `main` builds a release.
  Push to `main` only after the owner approves that release in the current conversation. An approval for one release does not cover the next.
- Push to `main` as a fast-forward only. Check it with `git merge-base --is-ancestor origin/main HEAD`.
- `naruhishi/feat/local-only` is old. It stops at `98f59f0`. Do not use it.
- `.github/workflows/release-akane.yml` builds the Windows installer on a push to `main` or `*/feat/local-only`.
  It publishes a pre-release `akane-<run number>` with `Akane-<version>-windows-x64-setup.exe`, about 432 MB. A build takes about 10 minutes.
- The release job creates the tag with `GITHUB_TOKEN`, so the upstream release workflows do not start. Do not push tags yourself.
- A push to `main` also starts upstream workflows: CI, Cloudflare deploys, Crowdin upload, and Nix hash updates. The deploys fail without secrets. They publish nothing.
- The latest release is `akane-8` at `656fb9c`.

| Release | Commit | Content |
| --- | --- | --- |
| `akane-4` | `45fda4b` | Spanish prompt frame |
| `akane-5` | `a73a764` | Gemma 4 E4B in the catalog |
| `akane-6` | `7366d54` | Search without a key, `web_fetch`, Piper voices, Commons images, bundled Terminal on by default |
| `akane-7` | `32ab86e` | Fix: voice addon load, no API key field for Piper, Commons thumbnail host |
| `akane-8` | `656fb9c` | Fix: web search on by default, Windows apps open from `computer_act` |

## What the fork changed

Earlier work (before this session):

1. `6547f37`: `isLocalOnlyBuild()` in `packages/stage-shared/src/env-vars.ts`. `VITE_LOCAL_ONLY` is true by default.
   A local-only build has no account, no AIRI Cloud, no cloud sync, no analytics, no Sentry, and no auto-updater.
2. `0c63844` and `bb59e0c`: a bundled Tachie avatar in `packages/stage-ui/src/assets/tachie/models/akane/`.
3. `7140117`: the app name Akane.
4. `71bdb00`: main downloads and runs `llama-server` from llama.cpp `b12644`. Code is in `apps/stage-tamagotchi/src/main/services/airi/local-llm/`.
5. `b79199c`: the release workflow.
6. `d56a6e7`: local models get images (`--mmproj`), a 16K context, a thinking switch, and tools.
7. `a98de00`: Sherpaw bundles the Kroko Spanish speech recognition model.
8. `45fda4b`: the chat prompt frame comes from i18n (`base.prompt.*` in `packages/i18n/src/locales/{en,es}/base.yaml`).

Work of this session. Each part gives its main files.

### Main model: Gemma 4 E4B

- Catalog entry `gemma-4-e4b` in `local-llm/catalog.ts`. The weights come from unsloth, because ggml-org has only Q8_0. The projector comes from ggml-org.
- Gemma 3 4B was tried and removed. Its GGUF template has no tools, and llama-server dropped them without an error.
- Gemma 4 has native tool calls. llama-server `b12644` has a Gemma 4 handler. Thinking on and off both work.
- The weights (4.64 GiB) and the projector (0.52 GiB) almost fill a 6 GB GPU. llama.cpp puts the rest in RAM.

### See and use the PC

- The bundled Terminal MCP server serves `computer_observe`, `computer_act`, `computer_verify`, and `terminal_exec`.
  The **Use computer** switch and the approval picker of the chat window gate them.
- A local-only build starts the bundled Terminal when the MCP config has no `terminalEnabled` (`isBundledTerminalEnabled` in `apps/stage-tamagotchi/src/shared/mcp-config.ts`).
- `computer_observe` captures the whole display. llama-server with Gemma 4 reads a screenshot from a `tool` message.
- The `computer_use` Electron tool still denies all observation. See `docs/ai/adr/2026-11-09-native-observation-admission.md`.
- On Windows, AUV only activates an open window. `services/computer-use-mcp/src/executors/auv.ts` now starts 10 known apps that are not open:
  Notepad, Calculator, Paint, File Explorer, Edge, Chrome, Word, Excel, PowerPoint, and Spotify.
  - `src/app-aliases.ts` maps each name, also Spanish names such as "bloc de notas", to a fixed `Start-Process` target. Model text never reaches PowerShell.
  - Windows Settings is not in the list, as macOS System Settings is denied.
  - Other programs start through `terminal_exec`. Its description tells the model to use `Start-Process` (`bundledTerminalDescription` in `mcp-servers/index.ts`).

### Speech output in Spanish

- Provider `piper-local` in `packages/stage-ui/src/libs/providers/providers/piper-local/`. Settings page `packages/stage-pages/src/pages/settings/providers/speech/piper-local.vue`.
- Main runs `sherpa-onnx-node` 1.13.8 in `apps/stage-tamagotchi/src/main/services/airi/local-tts/`. Four voices: Claude and Ald (Mexico), Daniela (Argentina), Davefx (Spain).
- A voice downloads at its first use. The catalog pins each file by revision, size, and SHA-256. Spanish needs 7 espeak-ng files.
- Three traps, each fixed:
  - `sherpa-onnx-node` 2.0 removed espeak-ng. Stay on 1.13 until a 2.x Node package can phonemize Piper text.
  - Electron refuses external buffers. Each request sets `enableExternalBuffer: false`.
  - Main is an ES module, and the package builds its exports at run time. Load it with `createRequire`, not `import()`.
- The installer unpacks the addon and its DLLs from `app.asar` (`asarUnpack` in `electron-builder.config.ts`).
- The owner confirmed on 2026-11-28 that the voice works in `akane-7`.

### Internet access

- The `free` web search provider asks DuckDuckGo HTML and Wikipedia from main. Serper is the last option when its key is set.
- The `web_fetch` tool reads one page. Main downloads it in `web-search/page.ts` and refuses local and private addresses, also after each redirect.
- Local-only builds start with web search on and the `free` provider (`packages/stage-ui/src/stores/modules/web-search.ts`).
- DuckDuckGo can answer a cloud computer with a bot check. Wikipedia can answer HTTP 429. A home computer usually gets results.

### Images in the chat

- The `image_search` tool finds free images on Wikimedia Commons (`packages/stage-ui/src/tools/image-search.ts`). It comes with web search.
- Assistant replies load remote images only from `upload.wikimedia.org` and `thumb.wikimedia.org`. Other images become links (`components/markdown/remote-images.ts`).
  A page that `web_fetch` reads could otherwise make the model show an image whose URL carries chat text.

## Open problems

1. **Not confirmed by the owner in `akane-8`:** the image in the chat, and "abre la calculadora".
   Ask the owner for a screenshot of the chat if a tool call block is missing.
2. **Weak tool use with the Iru card.** A test with the Spanish AIRI prompt, the Iru card, and the real tools showed this:
   - Gemma 4 E4B called `image_search` for an image request.
   - For "abre la calculadora", it called `computer_act` in some runs. In other runs it asked "¿de verdad?" or wrote a fake `<|CALL ...|>` token in the text.
   - The prompt teaches a `CALL` token for modules such as chess (`base.prompt.emotion` in `base.yaml`). A 4B model mixes it with real tools.
   - Adding "CALL is not a tool" to the prompt helped only a little. A fix in the prompt needs care, because upstream modules use `CALL`.
3. **CI fails in `stage-web#test:run`** (job "Unit Test (others)"). It failed already at `a73a764`. Nobody has looked at the cause.
4. **Not tested on Windows:** `web_fetch` through `electronPageTransport`, and the app start through `Start-Process`.

## Next steps

1. Wait for the test results of the owner with `akane-8`. Fix what fails.
2. Find the cause of the `stage-web` test failure in CI.
3. If the owner still sees no tool use, consider one of these, and ask the owner first:
   - A short guidance text about `CALL` and tools in `base.prompt.emotion`.
   - A different default card for Akane, with less role-play.

## Checks

- Run commands from the repository root. Add `--config.verify-deps-before-run=false` to `pnpm` when pnpm stops to verify dependencies.
- Build `packages/i18n`, `packages/provider-inference`, and `packages/vite-plugin-sherpaw` with `tsdown` after you change them. Other packages import their `dist`.
- A typecheck does not find a missing `exports` entry in a `package.json`, because `tsconfig` maps the paths to `src`.
  After you add a package import, run `pnpm -F @proj-airi/stage-tamagotchi exec electron-vite build`.
- Run the root `pnpm typecheck` with `--concurrency=1` in a cloud session. In parallel, it runs out of memory.
- Known local failures that CI does not have:
  - On Node 22, `routes cancellation from a follower window to the leader runtime` in `packages/stage-ui/src/stores/chat.contract.test.ts` fails. Node 22 has no `navigator.locks`.
  - `services/computer-use-mcp/src/terminal/runner.test.ts` needs `/bin/zsh`.
  - Some browser tests of `stage-tamagotchi` time out when all files run together. Run a failing file alone to check it.
- Report each check with its command and result, as the root `AGENTS.md` requires.

## Cloud session notes

- The personal cloud environment "Akane-Airi-version-" allows Hugging Face, GitHub downloads, the Live2D SDK, DuckDuckGo, Wikipedia, Wikimedia Commons, and `dist.ayaka.moe`.
- Node `fetch` ignores the proxy. Set `NODE_USE_ENV_PROXY=1` for Vite and Vitest, because the build downloads the Live2D SDK.
- Playwright of the project looks for another Chromium. Use a local Vitest config that is not committed, with `executablePath: '/opt/pw-browsers/chromium'`.
  Keep the `--use-fake-device-for-media-stream` arguments of the project config, or the microphone tests fail.
- To test a model, download the `b12644` Linux CPU build and the GGUF files to the scratchpad. Start `llama-server` with the arguments of `llamaServerArguments` in `local-llm/llama-server.ts`.
- To test a native addon in Electron, run a script with `ELECTRON_RUN_AS_NODE=1` and the Electron binary in `node_modules/.pnpm/electron@*/node_modules/electron/dist/electron`.

## Commits

- Use Conventional Commits, for example `fix(stage-ui): show Commons thumbnails`.
- End each commit body with `Assisted-by: Claude Code:<model>`.
- Search the diff for private data before you push. Do not commit values from the owner's PC.
