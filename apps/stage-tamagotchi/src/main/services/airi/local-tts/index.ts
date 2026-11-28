import type { createContext } from '@moeru/eventa/adapters/electron/main'

import type { CreateSpeechEngine } from './manager'

import { createRequire } from 'node:module'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'

import { defineInvokeHandler } from '@moeru/eventa'
import { app, net } from 'electron'

import { electronLocalTtsListVoices, electronLocalTtsSynthesize } from '../../../../shared/eventa/local-tts'
import { LocalTtsManager } from './manager'

/** Loads a Piper voice with the sherpa-onnx addon. The addon loads on the first request only. */
const createSherpaEngine: CreateSpeechEngine = async (files) => {
  // The package is CommonJS and builds its exports at run time. An ES import sees only some of them, so main requires it.
  const { OfflineTts } = createRequire(import.meta.url)('sherpa-onnx-node') as typeof import('sherpa-onnx-node')
  const tts = await OfflineTts.createAsync({
    model: {
      vits: files,
      // Two threads keep a reply fast and leave the CPU for the chat model and the renderer.
      numThreads: Math.min(2, availableParallelism()),
      provider: 'cpu',
      debug: 0,
    },
    maxNumSentences: 1,
  })
  // Electron refuses external buffers, because V8 runs with its memory cage. The addon then copies the samples.
  return { generate: (text, speed) => tts.generateAsync({ text, sid: 0, speed, enableExternalBuffer: false }) }
}

/**
 * Registers the local Spanish voices.
 *
 * Triggering workflow:
 *
 * Speech with the `piper-local` provider
 *   -> renderer `setPiperLocalHost` host
 *     -> `electronLocalTtsSynthesize`
 *       -> {@link LocalTtsManager.synthesize}
 */
export function setupLocalTts(context: ReturnType<typeof createContext>['context']): void {
  const manager = new LocalTtsManager({
    directory: join(app.getPath('userData'), 'local-tts'),
    // `net.fetch` uses the proxy settings of the system.
    download: net.fetch as typeof fetch,
    createEngine: createSherpaEngine,
  })
  defineInvokeHandler(context, electronLocalTtsListVoices, () => manager.listVoices())
  defineInvokeHandler(context, electronLocalTtsSynthesize, request => manager.synthesize(request))
}
