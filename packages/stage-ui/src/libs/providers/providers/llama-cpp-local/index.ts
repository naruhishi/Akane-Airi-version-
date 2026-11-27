import type { ModelInfo } from '../../types'

import { z } from 'zod'

import { defineProvider } from '../registry'

export const LLAMA_CPP_LOCAL_PROVIDER_ID = 'llama-cpp-local'

/**
 * The runtime that the desktop app gives to this renderer.
 *
 * Other apps do not set a host, so they do not offer the provider.
 */
export interface LocalLlmHost {
  /** The models that the runtime can load now. `vision` marks a model that reads images. */
  listModels: () => Promise<Array<{ id: string, name: string, description?: string, vision?: boolean }>>
  /** Starts llama-server with the model, or switches to it, and resolves its OpenAI-compatible endpoint. */
  connect: (modelId: string) => Promise<{ baseUrl: string, apiKey: string }>
}

let host: LocalLlmHost | undefined

/** Call it once at renderer startup, before the provider list loads. */
export function setLocalLlmHost(next: LocalLlmHost): void {
  host = next
}

function requireHost(): LocalLlmHost {
  if (!host)
    throw new Error('Local models run only in the desktop app.')
  return host
}

/** This host never resolves. The provider fetch sends each request to the running server instead. */
const PLACEHOLDER_BASE_URL = 'http://llama-cpp-local.invalid/v1/'

/**
 * Sends one chat request to llama-server with `modelId`.
 *
 * The runtime starts or switches the server before the request, so the model picker is the only switch.
 * xsAI calls this fetch with a URL and an init object.
 */
function createLocalFetch(modelId: string): typeof fetch {
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    const endpoint = await requireHost().connect(modelId)
    const target = new URL(`${url.pathname.replace(/^\/v1\//, '')}${url.search}`, endpoint.baseUrl)
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    headers.set('Authorization', `Bearer ${endpoint.apiKey}`)
    return await globalThis.fetch(target, { ...init, headers })
  }
}

const configSchema = z.object({})

type LlamaCppLocalConfig = z.input<typeof configSchema>

export const providerLlamaCppLocal = defineProvider<LlamaCppLocalConfig, typeof LLAMA_CPP_LOCAL_PROVIDER_ID>({
  id: LLAMA_CPP_LOCAL_PROVIDER_ID,
  order: 0,
  name: 'Local models (llama.cpp)',
  nameLocalize: ({ t }) => t('settings.pages.providers.provider.llama-cpp-local.title'),
  description: 'Downloads GGUF models and runs them with llama.cpp inside the app.',
  descriptionLocalize: ({ t }) => t('settings.pages.providers.provider.llama-cpp-local.description'),
  tasks: ['chat'],
  icon: 'i-solar:cpu-bolt-bold-duotone',
  requiresCredentials: false,
  isAvailableBy: () => host !== undefined,
  createProviderConfig: () => configSchema,
  createProvider: () => ({
    chat: (model: string) => ({
      apiKey: '',
      baseURL: PLACEHOLDER_BASE_URL,
      model,
      fetch: createLocalFetch(model),
    }),
  }),
  extraMethods: {
    listModels: async (): Promise<ModelInfo[]> => (await requireHost().listModels()).map(model => ({
      id: model.id,
      name: model.name,
      description: model.description,
      provider: LLAMA_CPP_LOCAL_PROVIDER_ID,
      // The chat sends images straight to a model that declares image input. Other models get a text description from Vision.
      inputModalities: model.vision ? ['text', 'image'] : ['text'],
    })),
  },
  validationRequiredWhen: () => false,
})
