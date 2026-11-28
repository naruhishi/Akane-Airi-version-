import { defineInvokeEventa } from '@moeru/eventa'

export interface LocalTtsVoiceView {
  id: string
  name: string
  /** A BCP 47 tag, for example `es-MX`. */
  language: string
  license: string
  /** The size of the voice download, without the shared phoneme data. */
  sizeBytes: number
  installed: boolean
}

export interface LocalTtsSynthesizeRequest {
  voiceId: string
  text: string
  /** 1 is the normal speed. */
  speed?: number
}

export const electronLocalTtsListVoices = defineInvokeEventa<LocalTtsVoiceView[]>('eventa:invoke:electron:local-tts:list-voices')
/**
 * Speaks the text with a local voice and resolves a 16-bit mono WAV file.
 *
 * Main downloads the voice first when it is missing, so the first call of a voice takes longer.
 */
export const electronLocalTtsSynthesize = defineInvokeEventa<Uint8Array, LocalTtsSynthesizeRequest>('eventa:invoke:electron:local-tts:synthesize')
