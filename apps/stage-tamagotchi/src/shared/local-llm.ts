/** A llama.cpp build. Each platform offers only some of them. */
export type LocalLlmBackend = 'cpu' | 'vulkan' | 'cuda' | 'metal'

/** The transfer of one engine or model. `key` is `engine:<backend>` or `model:<id>`. */
export interface LocalLlmDownload {
  key: string
  loaded: number
  total: number
  /** The message of the last failed attempt. A new attempt clears it. */
  error?: string
}

export interface LocalLlmEngineView {
  backend: LocalLlmBackend
  installed: boolean
  sizeBytes: number
}

export interface LocalLlmCatalogModelView {
  id: string
  name: string
  description: string
  license: string
  sizeBytes: number
  /** Suggested system memory in GiB for an 8192-token context. */
  ramGiB: number
  /** Suggested GPU memory in GiB to keep the whole model on the GPU. */
  vramGiB: number
  installed: boolean
}

export interface LocalLlmCustomModelView {
  id: string
  name: string
  path: string
  /** True when the file is not at its path, for example after the user moved it. */
  missing: boolean
}

export type LocalLlmServerState
  = | { status: 'stopped' }
    | { status: 'starting', modelId: string }
    | { status: 'ready', modelId: string }
    | { status: 'error', modelId: string, message: string }

export interface LocalLlmState {
  /** False when no llama.cpp build exists for this operating system and processor. */
  supported: boolean
  backends: LocalLlmBackend[]
  backend: LocalLlmBackend
  contextSize: number
  engines: LocalLlmEngineView[]
  catalog: LocalLlmCatalogModelView[]
  custom: LocalLlmCustomModelView[]
  downloads: LocalLlmDownload[]
  server: LocalLlmServerState
}

/** A model that the server can load now: installed from the catalog, or a custom file that exists. */
export interface LocalLlmModelOption {
  id: string
  name: string
  description?: string
}

/** The OpenAI-compatible endpoint of the running llama-server. */
export interface LocalLlmEndpoint {
  baseUrl: string
  apiKey: string
}
