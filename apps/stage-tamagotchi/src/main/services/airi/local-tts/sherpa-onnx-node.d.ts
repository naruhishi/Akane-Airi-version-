// The part of `sherpa-onnx-node` 1.13 that the local voices use. The package has no type declarations.
declare module 'sherpa-onnx-node' {
  export interface OfflineTtsConfig {
    model: {
      vits: { model: string, tokens: string, dataDir: string }
      numThreads?: number
      provider?: 'cpu'
      debug?: number
    }
    maxNumSentences?: number
  }

  export interface GeneratedAudio {
    samples: Float32Array
    sampleRate: number
  }

  export class OfflineTts {
    static createAsync(config: OfflineTtsConfig): Promise<OfflineTts>
    readonly sampleRate: number
    generateAsync(request: { text: string, sid: number, speed: number, enableExternalBuffer?: boolean }): Promise<GeneratedAudio>
  }
}
