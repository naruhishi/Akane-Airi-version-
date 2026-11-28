# Stage Tamagotchi

The Electron desktop app runs AIRI characters, chat, voice, and desktop tools.
Shared character behavior belongs in `packages/stage-ui`. Use `stage-web` for browser-only features.

## Development

From the repository root, run `pnpm install`, then `pnpm dev:tamagotchi`.
Run `pnpm -F @proj-airi/stage-tamagotchi build` to build the app.

The root install builds shared packages and the desktop dependency graph, including the Terminal MCP service.
If you install with `--ignore-scripts`, run `pnpm build:packages` before typecheck, development, or build.
This generates the MCP package entry point and declarations. Do not copy `dist` from another worktree.

Responses SDK extensions come from the versioned patch in [`patches/README.md`](../../patches/README.md).
A fresh install applies it through `patchedDependencies`. Do not restore dependency files from another worktree.
If an installation has unexpected dependency bytes, preserve the evidence and reproduce with an isolated store and virtual store.
For example, run `pnpm install --frozen-lockfile --store-dir <empty-store> --virtual-store-dir <empty-virtual-store>`.
The root lint command runs Oxlint and ESLint. Their rule handoff is explicit, including with an external virtual store.

Desktop builds download model artifacts. They need network access and space for downloads, unpacked assets, and output.
Keep download caches and generated assets separate from frozen experiment evidence.

## Local-only build

When `VITE_LOCAL_ONLY` is not set, this fork builds a local-only app. `stage-web` uses the same default.
A local-only app has no AIRI account and sends no request to AIRI Cloud.

- Onboarding, the controls menu, and the web header show no sign-in.
- Main refuses to start the sign-in flow, and the auth store ignores saved tokens.
- The provider lists show only local providers and providers with a URL that you set.
  Examples are Ollama, LM Studio, and OpenAI-compatible servers.
- Analytics, error reports, remote feature flags, cloud sync, and the AIRI update feed are off.
- The built-in character uses the bundled Tachie preset. It shows one static image for each emotion and uses almost no GPU time.

To build the upstream behavior, set `VITE_LOCAL_ONLY=false` before the build.

This fork names the app Akane. It uses the app ID `local.akane.desktop`, so its user data stays apart from an AIRI install.

## Local models

The `llama-cpp-local` chat provider runs GGUF models with llama.cpp inside the app. It needs no Ollama, LM Studio, or other server.
Open **Settings → Providers → Local models** to manage it.

- The engine is a pinned llama.cpp release. Windows offers CUDA, Vulkan, and CPU builds. Linux offers Vulkan and CPU. macOS on Apple silicon offers Metal.
  On Windows, the default is CUDA when Chromium reports an NVIDIA GPU.
- The catalog lists pinned GGUF files. Each download goes to a `.part` file and moves into place only when its size and SHA-256 match.
- A catalog model with a projector file reads images. Gemma 4 E4B and Qwen3 VL 4B are two. The provider declares image input for them, so the chat sends images and screenshots to them.
- A custom GGUF file stays where it is. Removing it only takes it off the list.
- The default context is 16384 tokens, because the system prompt and the tool schemas of AIRI do not fit in 8192 with a chat history.
- **Thinking** is off by default. Then llama-server starts with `--reasoning off`, and answers start sooner. `--jinja` keeps tool calls on.
- Engines, models, and `settings.json` are in `<userData>/local-llm`.

`LocalLlmManager` in `src/main/services/airi/local-llm` runs one llama-server on `127.0.0.1`, with a random port and a random API key.
`--fit` and `--n-gpu-layers auto` of llama.cpp place as many layers on the GPU as fit.
Each chat request calls `electronLocalLlmConnect` with its model. Main starts the server, or switches it when the model changes, and returns the endpoint.
So the model picker of the chat switches the model, and the **Use** button of the settings page loads it at once.
A change of the engine, the context size, or the thinking setting stops the server. The next chat request starts it with the new values.
Requests run one after another, so two chat windows cannot start two servers. The server stops before the app quits.

To pin a new llama.cpp release, change `LLAMA_CPP_TAG` and every engine size and SHA-256 in `catalog.ts`.

## Local voices

The `piper-local` speech provider speaks Spanish with Piper voices on this computer. Kokoro has no Spanish voices.
Open **Settings → Providers → Piper voices** to test a voice, and select it in **Settings → Modules → Speech**.

- `LocalTtsManager` in `src/main/services/airi/local-tts` runs `sherpa-onnx-node` in main and returns a 16-bit WAV file.
- The catalog pins four voices and the espeak-ng files for Spanish. A voice downloads at its first use, about 63 to 114 MB.
- `sherpa-onnx-node` stays at 1.13. Version 2.0 removed the built-in espeak-ng phonemizer that Piper voices need.
- Electron refuses external buffers, so each request sets `enableExternalBuffer: false`.
- The installer unpacks the `.node` file and the DLLs of the addon from `app.asar`.

## Web search requests

`setupWebSearchProxy` in `src/main/services/airi/web-search` sends the search requests of the `web_search` tool.
It accepts only these requests, and it refuses every other request:

- A POST to the Serper endpoint.
- A GET of a SearXNG `/search` URL with `format=json`.
- A GET of the DuckDuckGo HTML search with a `q` parameter.
- A GET of a Wikipedia or Wikimedia Commons `api.php` query in JSON. Main adds a User-Agent with a name and a contact, as the Wikimedia policy asks.

It also downloads pages for the `web_fetch` tool with `fetchWebPage` in `page.ts`:

- Only `http` and `https` URLs without credentials.
- The host of the URL and of each redirect must resolve only to public addresses. Loopback, private, link-local, and shared ranges are refused.
- At most 5 redirects, 20 seconds, and 2 MB. Only text types, for example HTML, plain text, and JSON.
- Chromium resolves the host again when it connects. So a DNS server that changes its answer between the two lookups is not stopped.

## Local model files

Sherpaw downloads remote model files into the app user data directory. The main
process serves installed files to the renderer through `airi-model`. Every build
bundles the Spanish Kroko model through `airi-sherpaw`. The desktop release also
bundles X-ASR. Sherpaw settings control remote downloads. The Resource Status
Island shows transfer progress and errors.

The Kroko model adds about 156 MB to the installer. Its license is CC-BY-SA 4.0
from Banafo. The model asset service skips archive models because they have no
remote pack.

## Host approval

The Desktop Host uses `ask`, `auto`, or `full` on each lane.
Ask confirms every action.
Auto stands in for the user until the grant expires, then the lane returns to Ask.
Full grants session-scoped execution for that lane.
Terminal and Computer Use are separate lanes.
These three modes do not change the MCP service settings `actions`, `all`, and `never`.
Those settings are in `services/computer-use-mcp/README.md`.

Chat request correlation identifies the application request.
It is not permission.
Electron reads the source window from the IPC sender, not from the model payload.
The Host copies the arguments when it creates a pending action.
It consumes that approval once, before execution.
Cancellation invalidates waiting approvals for the same source, session, and turn.
A committed operation keeps its actual result.
Cancellation does not report that the operation never ran.

A new MCP config leaves the bundled Terminal off, except in a local-only build. A local-only build starts it when the config has no `terminalEnabled`.
`terminalEnabled: true` starts it with the packaged Electron executable. `terminalEnabled: false` keeps it off in every build.
The bundled Terminal also serves `computer_observe`, `computer_act`, and `computer_verify`.
On Windows, `computer_observe` captures the display with AUV and returns the screenshot as image content.
On Windows, `computer_act` cannot start a program, because AUV only activates an open window. The description of the bundled `terminal_exec` tells the model to start programs with `Start-Process` in PowerShell, which asks for Terminal approval.
A chat model with image input reads it directly. llama-server at `b12644` accepts images in tool messages, and Gemma 4 E4B read them in a test.
`APP_USER_DATA_PATH` selects the profile directory before the instance lock.

## Computer use

The desktop chat composer starts with **Use computer** on. Turn it off to send a request without desktop access.
The selection is local to the composer. A new composer starts with it on. While a request runs, its selection is locked.
Turn it off before sending messages that must not receive computer-use tools.

Only the current selection grants access, including retries and tool reruns. Historical messages do not grant access.
The selected request receives `computer_use` and `computer_use_read_image`.
The first tool accepts AUV arguments for command help.
Use `["invoke", "--help"]` and command-specific help to discover supported operations.
Native observation, screenshot reads, and history previews are currently denied without trusted observation scope and capture provenance.
Trusted window capture requires lifecycle binding at dispatch. Window titles and model-supplied targets do not grant access.
The MCP AUV observation adapter is also disabled. Terminal approval and execution remain independent.
This containment does not establish admission for visual tasks. See `docs/ai/adr/2026-11-09-native-observation-admission.md`.

Electron starts a private AUV daemon with the matching AUV SDK and CLI 0.0.43 on demand, over a private Unix socket or Windows named pipe.
Each CLI call runs its command on that daemon. The CLI and the daemon both write their traces and artifacts to the same store.
It serializes commands across windows, stores artifacts under the app's user-data directory, and stops the daemon during app shutdown.
The CLI runs without a shell. Model arguments cannot change the device, endpoint, run, or storage root.
Nonzero exits retain AUV output and failure details as tool errors. A zero exit code does not prove that the intended UI change occurred.

On macOS, grant Accessibility and Screen Recording permissions to AIRI when the OS requests them.
The packaged app is its own TCC responsible process, also when a terminal or Steam starts it.
A development run uses the permissions of the terminal that starts it.
Some application actions also need Automation permission. Available commands depend on the OS and AUV backend.
Use this feature for local native applications. It does not expose a remote-device gateway or replace the separate `services/computer-use-mcp` service.

The desktop package includes the platform CLI as an optional dependency and unpacks its executable from ASAR.
Do not omit optional dependencies when building an installer. Linux musl does not have a matching CLI in this version.

## Fullscreen workspace

The fullscreen workspace is an experiment, and it is off by default. It shows settings and the chat beside the character, in a workspace that covers the work area.
Turn on **Fullscreen workspace** in the experimental features of the system settings. Then choose a window mode:

- **Single window**: the main window grows over the work area and becomes the workspace.
- **Separate window**: a window of its own shows the workspace with its own view of the character. The main window stays on the desktop, above that window.

The two modes differ only in the window that hosts the workspace. Both use the same parts in `src/renderer`:

- `components/fullscreen/surfaces.ts` is the registry of the surfaces, such as settings and the chat.
- `stores/fullscreen.ts` holds the phase of the mode, the surface that shows, and the surfaces that stay mounted.
- `composables/use-fullscreen-layout.ts` holds the surface width, its drag, and the place of the character.
- `components/fullscreen/fullscreen-overlay.vue` shows the island and the surface. `fullscreen-backdrop.vue` shows the backdrop.

Each host adds only what its window needs:

- `pages/index.vue` is the page of the main window. It runs the open and close transitions, because the main window moves and grows.
- `pages/workspace.vue` is the page of the separate window. The window covers the work area from the start.
- In `src/main`, `windows/main` and `windows/workspace` answer the same fullscreen events for their windows.
- `src/main/index.ts` opens settings and the fullscreen chat where the mode says.

To add a surface, add an entry to `fullscreenSurfaces`, and add its id to `FullscreenSurfaceId` in `src/shared/eventa`.
The island then shows its button, and its panel stays mounted until the mode closes. The routes under its `prefixes` sit under the page of each host.

When the user changes the window mode, `moveFullscreen` in `src/main/windows/shared/fullscreen.ts` moves the workspace.
It packs the surfaces of the old window, closes that window through its pages, and opens the pack in the new window.
A page with unsaved changes can stop the move. A panel that holds state calls `useFullscreenCarry(surface, { collect, restore })`.
The chat carries its unsent draft this way, and settings carry the page that shows.

The view of the character in the separate window is a second render. It only renders the model, so the main window stays the one host of voice.
It does not follow speech or expressions.

## Dependencies

The main process bundles every package in `devDependencies`. The renderer bundles all packages.
electron-builder copies only `dependencies` and `optionalDependencies` into `app.asar`.

- Add a pure JS package to `devDependencies`, also when the main process imports it at runtime.
- Add a package to `dependencies` only when it loads a `.node` file or another binary file at runtime.

A package in `dependencies` stays external in the main bundle. electron-builder then copies it and its dependency tree into `app.asar`.

## Verification

Run the focused runtime tests:

```sh
pnpm -F @proj-airi/stage-tamagotchi exec vitest run src/main/services/airi/computer-use/runtime.test.ts
```

Run the tests of the fullscreen workspace:

```sh
pnpm -F @proj-airi/stage-tamagotchi exec vitest run src/renderer/stores/fullscreen.test.ts src/renderer/window-context.test.ts src/main/windows/chat/mode-switch.test.ts src/main/windows/shared/fullscreen.test.ts
```

Set `AIRI_COMPUTER_USE_LIVE=1` to include the bundled CLI/private-daemon test.
It invokes help and an invalid argument, without injecting desktop input.
For renderer verification, launch with `APP_REMOTE_DEBUG=true` and an unused `APP_REMOTE_DEBUG_PORT`, then attach `agent-browser` to the chat CDP target.
