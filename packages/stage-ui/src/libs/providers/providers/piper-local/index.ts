import type { ModelInfo, VoiceInfo } from '../../types'

import { z } from 'zod'

import { defineProvider } from '../registry'

export const PIPER_LOCAL_PROVIDER_ID = 'piper-local'

/** A voice that the desktop runtime can speak with. */
export interface PiperLocalVoice {
  id: string
  name: string
  /** A BCP 47 tag, for example `es-MX`. */
  language: string
  license: string
  sizeBytes: number
  installed: boolean
}

/**
 * The runtime that the desktop app gives to this renderer.
 *
 * Other apps do not set a host, so they do not offer the provider.
 */
export interface PiperLocalHost {
  listVoices: () => Promise<PiperLocalVoice[]>
  /** Resolves a WAV file. The runtime downloads a missing voice first. */
  synthesize: (request: { voiceId: string, text: string, speed?: number }) => Promise<Uint8Array>
}

let host: PiperLocalHost | undefined

/** Call it once at renderer startup, before the provider list loads. */
export function setPiperLocalHost(next: PiperLocalHost): void {
  host = next
}

function requireHost(): PiperLocalHost {
  if (!host)
    throw new Error('Local Piper voices run only in the desktop app.')
  return host
}

const speechBodySchema = z.object({
  input: z.string(),
  voice: z.string().min(1),
  speed: z.number().optional(),
})

/** The size in MB for a voice name, for example `63 MB`. */
function megabytes(bytes: number): string {
  return `${Math.round(bytes / 1_000_000)} MB`
}

const configSchema = z.object({
  voiceId: z.string().default('es-mx-claude'),
})

type PiperLocalConfig = z.input<typeof configSchema>

export const providerPiperLocal = defineProvider<PiperLocalConfig, typeof PIPER_LOCAL_PROVIDER_ID>({
  id: PIPER_LOCAL_PROVIDER_ID,
  order: 1,
  name: 'Piper voices (local)',
  nameLocalize: ({ t }) => t('settings.pages.providers.provider.piper-local.title'),
  description: 'Spanish voices that run on this computer with sherpa-onnx.',
  descriptionLocalize: ({ t }) => t('settings.pages.providers.provider.piper-local.description'),
  tasks: ['text-to-speech'],
  icon: 'i-lobe-icons:speaker',
  requiresCredentials: false,
  isAvailableBy: () => host !== undefined,
  createProviderConfig: () => configSchema,
  createProvider: () => ({
    speech: () => ({
      baseURL: 'http://piper-local.invalid/v1/',
      model: 'piper',
      // The speech pipeline sends an OpenAI speech request. The runtime answers it with a WAV file.
      fetch: async (_input: RequestInfo | URL, init?: RequestInit) => {
        if (typeof init?.body !== 'string')
          throw new Error('Invalid request body')
        const body = speechBodySchema.parse(JSON.parse(init.body))
        const audio = await requireHost().synthesize({ voiceId: body.voice, text: body.input, speed: body.speed })
        return new Response(audio.slice().buffer, { status: 200, headers: { 'Content-Type': 'audio/wav' } })
      },
    }),
  }),
  validationRequiredWhen: () => false,
  extraMethods: {
    listModels: async (): Promise<ModelInfo[]> => [{ id: 'piper', name: 'Piper', provider: PIPER_LOCAL_PROVIDER_ID }],
    listVoices: async (): Promise<VoiceInfo[]> => (await requireHost().listVoices()).map(voice => ({
      id: voice.id,
      // A voice that is not on the computer yet downloads at its first use.
      name: voice.installed ? voice.name : `${voice.name} · ${megabytes(voice.sizeBytes)}`,
      provider: PIPER_LOCAL_PROVIDER_ID,
      description: voice.license,
      languages: [{ code: voice.language, title: voice.language }],
    })),
  },
})
