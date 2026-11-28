import type { LocalTtsSynthesizeRequest, LocalTtsVoiceView } from '../../../../shared/eventa/local-tts'
import type { PinnedAsset } from '../local-llm/catalog'
import type { CatalogVoice } from './catalog'

import { stat } from 'node:fs/promises'
import { join } from 'node:path'

import { downloadPinnedAsset } from '../local-llm/download'
import { catalogVoices, phonemeData } from './catalog'
import { encodeWav } from './wav'

/** A loaded voice. */
export interface SpeechEngine {
  generate: (text: string, speed: number) => Promise<{ samples: Float32Array, sampleRate: number }>
}

export interface VoiceFiles {
  model: string
  tokens: string
  /** The `espeak-ng-data` directory. */
  dataDir: string
}

export type CreateSpeechEngine = (files: VoiceFiles) => Promise<SpeechEngine>

export interface LocalTtsManagerOptions {
  /** The root of voices and phoneme data, for example `<userData>/local-tts`. */
  directory: string
  download: typeof fetch
  createEngine: CreateSpeechEngine
}

/** A long reply is spoken in parts by the speech pipeline. This limit stops a runaway request. */
const MAX_TEXT_CHARACTERS = 4000

async function hasSize(path: string, size: number): Promise<boolean> {
  try {
    return (await stat(path)).size === size
  }
  catch {
    return false
  }
}

/**
 * Downloads Spanish Piper voices and speaks text with sherpa-onnx in main.
 *
 * Use when:
 * - The app speaks Spanish without a cloud service. Kokoro has no Spanish voices.
 *
 * Requests run one after another. The last used voice stays loaded.
 */
export class LocalTtsManager {
  private queue: Promise<unknown> = Promise.resolve()
  private loaded?: { voiceId: string, engine: SpeechEngine }

  constructor(private readonly options: LocalTtsManagerOptions) {}

  async listVoices(): Promise<LocalTtsVoiceView[]> {
    return await Promise.all(catalogVoices.map(async voice => ({
      id: voice.id,
      name: voice.name,
      language: voice.language,
      license: voice.license,
      sizeBytes: voice.model.size + voice.tokens.size,
      installed: await this.isInstalled(voice),
    })))
  }

  /** Speaks the text and resolves a WAV file. A missing voice is downloaded first. */
  async synthesize(request: LocalTtsSynthesizeRequest): Promise<Uint8Array> {
    const text = request.text.trim()
    if (!text)
      throw new Error('There is no text to speak.')
    if (text.length > MAX_TEXT_CHARACTERS)
      throw new Error(`The text is longer than ${MAX_TEXT_CHARACTERS} characters.`)
    const speed = Math.min(2, Math.max(0.5, request.speed ?? 1))

    return await this.serialize(async () => {
      const engine = await this.engineFor(request.voiceId)
      const audio = await engine.generate(text, speed)
      if (audio.samples.length === 0)
        throw new Error('The voice produced no audio for this text.')
      return encodeWav(audio.samples, audio.sampleRate)
    })
  }

  private async engineFor(voiceId: string): Promise<SpeechEngine> {
    if (this.loaded?.voiceId === voiceId)
      return this.loaded.engine
    const voice = catalogVoices.find(candidate => candidate.id === voiceId)
    if (!voice)
      throw new Error(`Unknown local voice: ${voiceId}`)

    await this.install(voice)
    const engine = await this.options.createEngine({
      model: this.voiceFile(voice, voice.model),
      tokens: this.voiceFile(voice, voice.tokens),
      dataDir: this.phonemeDirectory(),
    })
    this.loaded = { voiceId, engine }
    return engine
  }

  private async install(voice: CatalogVoice): Promise<void> {
    const files: Array<[PinnedAsset, string]> = [
      [voice.model, this.voiceFile(voice, voice.model)],
      [voice.tokens, this.voiceFile(voice, voice.tokens)],
      ...Object.entries(phonemeData).map(([path, asset]) => [asset, join(this.phonemeDirectory(), ...path.split('/'))] as [PinnedAsset, string]),
    ]
    for (const [asset, destination] of files) {
      if (await hasSize(destination, asset.size))
        continue
      await downloadPinnedAsset({ asset, destination, download: this.options.download, signal: AbortSignal.timeout(10 * 60_000), onProgress: () => {} })
    }
  }

  private async isInstalled(voice: CatalogVoice): Promise<boolean> {
    return await hasSize(this.voiceFile(voice, voice.model), voice.model.size)
      && await hasSize(this.voiceFile(voice, voice.tokens), voice.tokens.size)
  }

  private voiceFile(voice: CatalogVoice, asset: PinnedAsset): string {
    return join(this.options.directory, 'voices', voice.id, asset === voice.model ? 'model.onnx' : 'tokens.txt')
  }

  private phonemeDirectory(): string {
    return join(this.options.directory, 'espeak-ng-data')
  }

  private serialize<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task)
    this.queue = next.catch(() => {})
    return next
  }
}
