import type {
  LocalLlmBackend,
  LocalLlmCustomModelView,
  LocalLlmDownload,
  LocalLlmEndpoint,
  LocalLlmModelOption,
  LocalLlmServerState,
  LocalLlmState,
} from '../../../../shared/local-llm'
import type { CatalogModel, ChatTemplate, EngineBuild } from './catalog'

import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'

import { errorMessageFrom } from '@moeru/std'
import { throttle } from 'es-toolkit'

import * as v from 'valibot'

import { extractArchive, findFile } from './archive'
import { assetFileName, catalogModels, engineBuilds, LLAMA_CPP_TAG } from './catalog'
import { downloadPinnedAsset } from './download'
import { LlamaServer } from './llama-server'

/** AIRI sends a long system prompt and many tool schemas. 8192 tokens do not hold them with a chat history. */
const DEFAULT_CONTEXT_SIZE = 16384
const MIN_CONTEXT_SIZE = 2048
const MAX_CONTEXT_SIZE = 131072

const backendSchema = v.picklist(['cpu', 'vulkan', 'cuda', 'metal'])

const settingsSchema = v.object({
  backend: v.optional(backendSchema),
  contextSize: v.optional(v.pipe(v.number(), v.integer(), v.minValue(MIN_CONTEXT_SIZE), v.maxValue(MAX_CONTEXT_SIZE)), DEFAULT_CONTEXT_SIZE),
  customModels: v.optional(v.array(v.object({ id: v.string(), name: v.string(), path: v.string() })), []),
  reasoning: v.optional(v.boolean(), false),
})

type Settings = v.InferOutput<typeof settingsSchema>

/** The parts of the server that tests replace. */
export interface LocalLlmServer {
  readonly running: boolean
  start: LlamaServer['start']
  stop: LlamaServer['stop']
}

export interface LocalLlmManagerOptions {
  /** The root of engines, models, and settings, for example `<userData>/local-llm`. */
  directory: string
  /** `<process.platform>-<process.arch>`. */
  platform: string
  download: typeof fetch
  /** The backend before the user picks one. It must be in the builds of `platform`. */
  defaultBackend?: LocalLlmBackend
  createServer?: (onUnexpectedExit: (message: string) => void) => LocalLlmServer
}

interface RunningServer {
  modelId: string
  backend: LocalLlmBackend
  contextSize: number
  reasoning: boolean
  endpoint: LocalLlmEndpoint
}

/** Every file of a catalog model: its GGUF parts, then its projector. */
function modelAssets(model: CatalogModel) {
  return model.projector ? [...model.files, model.projector] : model.files
}

interface DownloadState extends LocalLlmDownload {
  controller?: AbortController
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

async function fileSize(path: string): Promise<number | undefined> {
  try {
    return (await stat(path)).size
  }
  catch (error) {
    if (isMissing(error))
      return undefined
    throw error
  }
}

/**
 * Installs llama.cpp engines and GGUF models, and runs one llama-server for the chat.
 *
 * Use when:
 * - The app runs local models without Ollama, LM Studio, or another external server
 *
 * Server operations run one after another, so two chat requests cannot start two servers.
 */
export class LocalLlmManager {
  private settings: Settings = v.parse(settingsSchema, {})
  private readonly builds: EngineBuild[]
  private readonly downloads = new Map<string, DownloadState>()
  private readonly listeners = new Set<(state: LocalLlmState) => void>()
  private readonly server: LocalLlmServer
  private installedEngines = new Set<LocalLlmBackend>()
  private installedModels = new Set<string>()
  private missingCustomModels = new Set<string>()
  private serverState: LocalLlmServerState = { status: 'stopped' }
  private runningServer?: RunningServer
  private queue: Promise<unknown> = Promise.resolve()
  private readonly emitSoon = throttle(() => this.emit(), 250)

  private constructor(private readonly options: LocalLlmManagerOptions) {
    this.builds = engineBuilds[options.platform] ?? []
    const onUnexpectedExit = (message: string) => {
      const modelId = this.runningServer?.modelId ?? ''
      this.runningServer = undefined
      this.setServerState({ status: 'error', modelId, message })
    }
    this.server = options.createServer?.(onUnexpectedExit) ?? new LlamaServer({ download: options.download, onUnexpectedExit })
  }

  static async create(options: LocalLlmManagerOptions): Promise<LocalLlmManager> {
    const manager = new LocalLlmManager(options)
    await manager.loadSettings()
    await manager.inspect()
    return manager
  }

  get backend(): LocalLlmBackend {
    const chosen = this.settings.backend ?? this.options.defaultBackend
    return this.builds.find(build => build.backend === chosen)?.backend ?? this.builds[0]?.backend ?? 'cpu'
  }

  subscribe(listener: (state: LocalLlmState) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getState(): LocalLlmState {
    return {
      supported: this.builds.length > 0,
      backends: this.builds.map(build => build.backend),
      backend: this.backend,
      contextSize: this.settings.contextSize,
      reasoning: this.settings.reasoning,
      engines: this.builds.map(build => ({
        backend: build.backend,
        installed: this.installedEngines.has(build.backend),
        sizeBytes: build.archives.reduce((sum, archive) => sum + archive.size, 0),
      })),
      catalog: catalogModels.map(model => ({
        id: model.id,
        name: model.name,
        description: model.description,
        license: model.license,
        sizeBytes: modelAssets(model).reduce((sum, file) => sum + file.size, 0),
        ramGiB: model.ramGiB,
        vramGiB: model.vramGiB,
        vision: model.projector !== undefined,
        installed: this.installedModels.has(model.id),
      })),
      custom: this.settings.customModels.map(model => ({ ...model, missing: this.missingCustomModels.has(model.id) })),
      downloads: [...this.downloads.values()].map(({ key, loaded, total, error }) => ({ key, loaded, total, ...(error ? { error } : {}) })),
      server: this.serverState,
    }
  }

  /** The models that the server can load now. */
  listModels(): LocalLlmModelOption[] {
    return [
      ...catalogModels
        .filter(model => this.installedModels.has(model.id))
        .map(model => ({ id: model.id, name: model.name, description: model.description, vision: model.projector !== undefined })),
      ...this.settings.customModels
        .filter(model => !this.missingCustomModels.has(model.id))
        .map(model => ({ id: model.id, name: model.name, description: model.path })),
    ]
  }

  async installEngine(backend: LocalLlmBackend): Promise<void> {
    const build = this.builds.find(candidate => candidate.backend === backend)
    if (!build)
      throw new Error(`This computer has no ${backend} build of llama.cpp.`)

    const directory = this.engineDirectory(backend)
    const staging = `${directory}.staging`
    const archives = join(this.options.directory, 'engines', `.download-${backend}`)
    await this.runDownload(`engine:${backend}`, build.archives.reduce((sum, archive) => sum + archive.size, 0), async (signal, report) => {
      await rm(staging, { recursive: true, force: true })
      let done = 0
      for (const archive of build.archives) {
        const file = join(archives, assetFileName(archive))
        await downloadPinnedAsset({ asset: archive, destination: file, download: this.options.download, signal, onProgress: loaded => report(done + loaded) })
        done += archive.size
        await extractArchive(file, staging)
        await rm(file, { force: true })
      }
      if (!await findFile(staging, this.executableName()))
        throw new Error('The llama.cpp archive has no llama-server.')
      await writeFile(join(staging, 'installed.json'), JSON.stringify({ tag: LLAMA_CPP_TAG, backend }))
      if (this.runningServer?.backend === backend)
        await this.serialize(() => this.stopServer())
      await rm(directory, { recursive: true, force: true })
      await rename(staging, directory)
    }, async () => {
      await rm(staging, { recursive: true, force: true })
      await rm(archives, { recursive: true, force: true })
    })
  }

  async installModel(id: string): Promise<void> {
    const model = this.catalogModel(id)
    const assets = modelAssets(model)
    await this.runDownload(`model:${id}`, assets.reduce((sum, file) => sum + file.size, 0), async (signal, report) => {
      let done = 0
      for (const file of assets) {
        const destination = this.modelFile(file)
        if (await fileSize(destination) !== file.size)
          await downloadPinnedAsset({ asset: file, destination, download: this.options.download, signal, onProgress: loaded => report(done + loaded) })
        done += file.size
        report(done)
      }
    })
  }

  async cancelDownload(key: string): Promise<void> {
    this.downloads.get(key)?.controller?.abort(new Error('Canceled'))
  }

  /**
   * Deletes a catalog model, or forgets a custom model.
   *
   * A custom model file belongs to the user, so the app never deletes it.
   */
  async removeModel(id: string): Promise<void> {
    if (this.runningServer?.modelId === id)
      await this.serialize(() => this.stopServer())

    const custom = this.settings.customModels.find(model => model.id === id)
    if (custom) {
      await this.saveSettings({ ...this.settings, customModels: this.settings.customModels.filter(model => model.id !== id) })
    }
    else {
      for (const file of modelAssets(this.catalogModel(id)))
        await rm(this.modelFile(file), { force: true })
    }
    this.downloads.delete(`model:${id}`)
    await this.inspect()
    this.emit()
  }

  async addCustomModel(path: string): Promise<LocalLlmCustomModelView> {
    if (extname(path).toLowerCase() !== '.gguf')
      throw new Error('Choose a .gguf file.')
    if (await fileSize(path) === undefined)
      throw new Error(`The file does not exist: ${path}`)

    const id = `custom-${createHash('sha256').update(path).digest('hex').slice(0, 12)}`
    const existing = this.settings.customModels.find(model => model.id === id)
    const model = existing ?? { id, name: basename(path, extname(path)), path }
    if (!existing)
      await this.saveSettings({ ...this.settings, customModels: [...this.settings.customModels, model] })
    await this.inspect()
    this.emit()
    return { ...model, missing: false }
  }

  /** Saves the backend. The running server stops, so the next chat request starts it with the new engine. */
  async setBackend(backend: LocalLlmBackend): Promise<void> {
    if (!this.builds.some(build => build.backend === backend))
      throw new Error(`This computer has no ${backend} build of llama.cpp.`)
    await this.saveSettings({ ...this.settings, backend })
    if (this.runningServer && this.runningServer.backend !== backend)
      await this.serialize(() => this.stopServer())
    this.emit()
  }

  async setContextSize(contextSize: number): Promise<void> {
    const clamped = Math.min(MAX_CONTEXT_SIZE, Math.max(MIN_CONTEXT_SIZE, Math.round(contextSize)))
    await this.saveSettings({ ...this.settings, contextSize: clamped })
    if (this.runningServer && this.runningServer.contextSize !== clamped)
      await this.serialize(() => this.stopServer())
    this.emit()
  }

  /** Saves the thinking setting. The running server stops, so the next chat request starts it with the new setting. */
  async setReasoning(reasoning: boolean): Promise<void> {
    await this.saveSettings({ ...this.settings, reasoning })
    if (this.runningServer && this.runningServer.reasoning !== reasoning)
      await this.serialize(() => this.stopServer())
    this.emit()
  }

  /** Starts llama-server with the model, or switches the running server to it. */
  async connect(modelId: string): Promise<LocalLlmEndpoint> {
    return await this.serialize(async () => {
      const { contextSize, reasoning } = this.settings
      const running = this.runningServer
      if (running && this.server.running && running.modelId === modelId && running.backend === this.backend
        && running.contextSize === contextSize && running.reasoning === reasoning) {
        return running.endpoint
      }

      const files = await this.modelFiles(modelId)
      const executable = await this.executable(this.backend)
      await this.stopServer()
      this.setServerState({ status: 'starting', modelId })
      try {
        const endpoint = await this.server.start({ executable, ...files, alias: modelId, contextSize, reasoning })
        this.runningServer = { modelId, backend: this.backend, contextSize, reasoning, endpoint }
        this.setServerState({ status: 'ready', modelId })
        return endpoint
      }
      catch (error) {
        this.setServerState({ status: 'error', modelId, message: errorMessageFrom(error) ?? 'llama-server failed to start.' })
        throw error
      }
    })
  }

  async stop(): Promise<void> {
    await this.serialize(() => this.stopServer())
  }

  /** Stops the server and every download. Call it before the app quits. */
  async dispose(): Promise<void> {
    for (const download of this.downloads.values())
      download.controller?.abort(new Error('The app is closing.'))
    await this.server.stop()
  }

  private async stopServer(): Promise<void> {
    await this.server.stop()
    this.runningServer = undefined
    if (this.serverState.status !== 'stopped')
      this.setServerState({ status: 'stopped' })
  }

  private serialize<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task)
    this.queue = next.catch(() => {})
    return next
  }

  private async runDownload(
    key: string,
    total: number,
    task: (signal: AbortSignal, report: (loaded: number) => void) => Promise<void>,
    cleanup?: () => Promise<void>,
  ): Promise<void> {
    if (this.downloads.get(key)?.controller)
      return

    const controller = new AbortController()
    const state: DownloadState = { key, loaded: 0, total, controller }
    this.downloads.set(key, state)
    this.emit()
    try {
      await task(controller.signal, (loaded) => {
        state.loaded = loaded
        this.emitSoon()
      })
      this.downloads.delete(key)
    }
    catch (error) {
      // A canceled download leaves no message, because the user asked for it.
      if (controller.signal.aborted)
        this.downloads.delete(key)
      else
        this.downloads.set(key, { key, loaded: state.loaded, total, error: errorMessageFrom(error) ?? 'Download failed' })
      throw error
    }
    finally {
      await cleanup?.().catch(() => {})
      await this.inspect()
      this.emitSoon.cancel()
      this.emit()
    }
  }

  private async inspect(): Promise<void> {
    const engines = new Set<LocalLlmBackend>()
    for (const build of this.builds) {
      if (await fileSize(join(this.engineDirectory(build.backend), 'installed.json')) !== undefined)
        engines.add(build.backend)
    }
    const models = new Set<string>()
    for (const model of catalogModels) {
      let complete = true
      for (const file of modelAssets(model)) {
        if (await fileSize(this.modelFile(file)) !== file.size) {
          complete = false
          break
        }
      }
      if (complete)
        models.add(model.id)
    }
    const missing = new Set<string>()
    for (const model of this.settings.customModels) {
      if (await fileSize(model.path) === undefined)
        missing.add(model.id)
    }
    this.installedEngines = engines
    this.installedModels = models
    this.missingCustomModels = missing
  }

  private async modelFiles(id: string): Promise<{ model: string, projector?: string, chatTemplate?: string }> {
    const custom = this.settings.customModels.find(model => model.id === id)
    if (custom) {
      if (await fileSize(custom.path) === undefined)
        throw new Error(`The model file is missing: ${custom.path}`)
      return { model: custom.path }
    }
    const model = catalogModels.find(candidate => candidate.id === id)
    if (!model)
      throw new Error(`Unknown local model: ${id}`)
    if (!this.installedModels.has(id))
      throw new Error(`Download ${model.name} in the local models settings first.`)
    return {
      model: this.modelFile(model.files[0]!),
      ...(model.projector ? { projector: this.modelFile(model.projector) } : {}),
      ...(model.chatTemplate ? { chatTemplate: await this.writeChatTemplate(model.chatTemplate) } : {}),
    }
  }

  /** Writes the template that ships with the app, so llama-server can read it from a file. */
  private async writeChatTemplate(template: ChatTemplate): Promise<string> {
    const directory = join(this.options.directory, 'templates')
    await mkdir(directory, { recursive: true })
    const path = join(directory, template.name)
    await writeFile(path, template.source)
    return path
  }

  private async executable(backend: LocalLlmBackend): Promise<string> {
    if (!this.installedEngines.has(backend))
      throw new Error(`Install the ${backend} engine in the local models settings first.`)
    const path = await findFile(this.engineDirectory(backend), this.executableName())
    if (!path)
      throw new Error('The engine has no llama-server. Install the engine again.')
    return path
  }

  private catalogModel(id: string): CatalogModel {
    const model = catalogModels.find(candidate => candidate.id === id)
    if (!model)
      throw new Error(`Unknown local model: ${id}`)
    return model
  }

  private executableName(): string {
    return this.options.platform.startsWith('win32') ? 'llama-server.exe' : 'llama-server'
  }

  private engineDirectory(backend: LocalLlmBackend): string {
    return join(this.options.directory, 'engines', `${LLAMA_CPP_TAG}-${backend}`)
  }

  private modelFile(file: CatalogModel['files'][number]): string {
    return join(this.options.directory, 'models', assetFileName(file))
  }

  private setServerState(state: LocalLlmServerState): void {
    this.serverState = state
    this.emit()
  }

  private emit(): void {
    const state = this.getState()
    for (const listener of this.listeners)
      listener(state)
  }

  private settingsFile(): string {
    return join(this.options.directory, 'settings.json')
  }

  private async loadSettings(): Promise<void> {
    try {
      const parsed = v.safeParse(settingsSchema, JSON.parse(await readFile(this.settingsFile(), 'utf8')))
      if (parsed.success)
        this.settings = parsed.output
    }
    catch (error) {
      if (!isMissing(error) && !(error instanceof SyntaxError))
        throw error
    }
  }

  private async saveSettings(settings: Settings): Promise<void> {
    await mkdir(this.options.directory, { recursive: true })
    const temporary = `${this.settingsFile()}.tmp`
    await writeFile(temporary, JSON.stringify(settings, null, 2))
    await rename(temporary, this.settingsFile())
    this.settings = settings
  }
}
