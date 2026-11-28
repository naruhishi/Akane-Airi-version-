import { describe, expect, it, vi } from 'vitest'

import { providerPiperLocal, setPiperLocalHost } from '.'

describe('piper-local provider', () => {
  it('answers the speech request of the pipeline with the WAV of the host', async () => {
    const synthesize = vi.fn(async () => new Uint8Array([82, 73, 70, 70]))
    setPiperLocalHost({ listVoices: async () => [], synthesize })
    const provider = await providerPiperLocal.createProvider({ voiceId: 'es-mx-claude' })
    if (!('speech' in provider))
      throw new Error('The provider has no speech method.')
    const speech = provider.speech('piper')

    const response = await speech.fetch!(new URL('http://piper-local.invalid/v1/audio/speech'), { method: 'POST', body: JSON.stringify({ model: 'piper', input: 'Hola', voice: 'es-es-davefx', speed: 1.2 }) })

    expect(synthesize).toHaveBeenCalledWith({ voiceId: 'es-es-davefx', text: 'Hola', speed: 1.2 })
    expect(response.headers.get('content-type')).toBe('audio/wav')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([82, 73, 70, 70]))
  })

  it('names the download size of a voice that is not on the computer yet', async () => {
    setPiperLocalHost({
      synthesize: vi.fn(),
      listVoices: async () => [
        { id: 'a', name: 'A', language: 'es-MX', license: 'CC0', sizeBytes: 63_000_000, installed: false },
        { id: 'b', name: 'B', language: 'es-ES', license: 'CC0', sizeBytes: 63_000_000, installed: true },
      ],
    })

    const voices = await providerPiperLocal.extraMethods!.listVoices!({ voiceId: 'a' }, await providerPiperLocal.createProvider({ voiceId: 'a' }))

    expect(voices.map(voice => voice.name)).toEqual(['A · 63 MB', 'B'])
    expect(voices[0]?.languages).toEqual([{ code: 'es-MX', title: 'es-MX' }])
  })
})
