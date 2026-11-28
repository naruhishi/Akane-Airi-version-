import type { CreateSpeechEngine } from './manager'

import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { LocalTtsManager } from './manager'

const fixtures = vi.hoisted(() => ({ files: new Map<string, Uint8Array<ArrayBuffer>>() }))

vi.mock('./catalog', async () => {
  const { createHash } = await import('node:crypto')
  const pin = (name: string, content: string) => {
    const bytes = new TextEncoder().encode(content)
    fixtures.files.set(`https://example.com/${name}`, bytes)
    return { url: `https://example.com/${name}`, size: bytes.byteLength, sha256: createHash('sha256').update(bytes).digest('hex') }
  }
  return {
    phonemeData: { 'phontab': pin('phontab', 'phonemes'), 'lang/roa/es': pin('es', 'spanish') },
    catalogVoices: [
      { id: 'voice-a', name: 'Voice A', language: 'es-MX', license: 'CC0', model: pin('a.onnx', 'model a'), tokens: pin('a-tokens.txt', 'tokens a') },
      { id: 'voice-b', name: 'Voice B', language: 'es-ES', license: 'CC0', model: pin('b.onnx', 'model b'), tokens: pin('b-tokens.txt', 'tokens b') },
    ],
  }
})

const download = vi.fn<typeof fetch>(async (input) => {
  const bytes = fixtures.files.get(String(input))
  return bytes ? new Response(bytes) : new Response('missing', { status: 404 })
})

describe('localTtsManager', () => {
  let directory: string

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'local-tts-'))
    download.mockClear()
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  function createManager(generate = vi.fn(async () => ({ samples: new Float32Array([0, 0.5, -0.5]), sampleRate: 22050 }))) {
    const createEngine = vi.fn<CreateSpeechEngine>(async () => ({ generate }))
    return { manager: new LocalTtsManager({ directory, download, createEngine }), createEngine, generate }
  }

  it('downloads a voice and its phoneme data at the first use, then speaks a WAV file', async () => {
    const { manager, createEngine, generate } = createManager()
    expect((await manager.listVoices()).map(voice => voice.installed)).toEqual([false, false])

    const wav = await manager.synthesize({ voiceId: 'voice-a', text: ' Hola ', speed: 5 })

    expect(new TextDecoder().decode(wav.slice(0, 4))).toBe('RIFF')
    expect(generate).toHaveBeenCalledWith('Hola', 2)
    expect(createEngine).toHaveBeenCalledWith({
      model: join(directory, 'voices', 'voice-a', 'model.onnx'),
      tokens: join(directory, 'voices', 'voice-a', 'tokens.txt'),
      dataDir: join(directory, 'espeak-ng-data'),
    })
    expect(await readFile(join(directory, 'espeak-ng-data', 'lang', 'roa', 'es'), 'utf8')).toBe('spanish')
    expect((await manager.listVoices()).map(voice => voice.installed)).toEqual([true, false])
  })

  it('keeps the last voice loaded and loads another voice when it changes', async () => {
    const { manager, createEngine } = createManager()

    await manager.synthesize({ voiceId: 'voice-a', text: 'uno' })
    await manager.synthesize({ voiceId: 'voice-a', text: 'dos' })
    expect(createEngine).toHaveBeenCalledTimes(1)

    const downloads = download.mock.calls.length
    await manager.synthesize({ voiceId: 'voice-b', text: 'tres' })
    expect(createEngine).toHaveBeenCalledTimes(2)
    // The phoneme data is shared, so only the files of the new voice download.
    expect(download.mock.calls.length - downloads).toBe(2)
  })

  it('refuses empty text, unknown voices, and silent results', async () => {
    const { manager } = createManager(vi.fn(async () => ({ samples: new Float32Array(), sampleRate: 22050 })))

    await expect(manager.synthesize({ voiceId: 'voice-a', text: '  ' })).rejects.toThrow(/no text/)
    await expect(manager.synthesize({ voiceId: 'other', text: 'hola' })).rejects.toThrow(/Unknown local voice/)
    await expect(manager.synthesize({ voiceId: 'voice-a', text: 'hola' })).rejects.toThrow(/no audio/)
  })

  it('keeps no file whose hash does not match the pin', async () => {
    const { manager } = createManager()
    const original = fixtures.files.get('https://example.com/a.onnx')!
    fixtures.files.set('https://example.com/a.onnx', new TextEncoder().encode('model x'))

    await expect(manager.synthesize({ voiceId: 'voice-a', text: 'hola' })).rejects.toThrow(/SHA-256/)
    expect((await manager.listVoices())[0]?.installed).toBe(false)
    fixtures.files.set('https://example.com/a.onnx', original)
  })
})
