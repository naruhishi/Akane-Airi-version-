import type { LocalLlmServer } from './manager'

import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { LocalLlmManager } from './manager'

const fixtures = vi.hoisted(() => ({
  files: new Map<string, Uint8Array<ArrayBuffer>>(),
}))

vi.mock('./catalog', async (importOriginal) => {
  const original = await importOriginal<typeof import('./catalog')>()
  const { createHash } = await import('node:crypto')
  const pin = (name: string, content: string) => {
    const bytes = new TextEncoder().encode(content)
    fixtures.files.set(`https://example.com/${name}`, bytes)
    return { url: `https://example.com/${name}`, size: bytes.byteLength, sha256: createHash('sha256').update(bytes).digest('hex') }
  }
  return {
    ...original,
    catalogModels: [
      { id: 'tiny', name: 'Tiny', description: 'Test model', license: 'MIT', ramGiB: 1, vramGiB: 1, files: [pin('tiny.gguf', 'tiny weights')] },
      { id: 'small', name: 'Small', description: 'Test model', license: 'MIT', ramGiB: 1, vramGiB: 1, files: [pin('small.gguf', 'small weights')] },
      { id: 'seeing', name: 'Seeing', description: 'Test model', license: 'MIT', ramGiB: 1, vramGiB: 1, files: [pin('seeing.gguf', 'seeing weights')], projector: pin('mmproj-seeing.gguf', 'projector weights') },
      { id: 'templated', name: 'Templated', description: 'Test model', license: 'MIT', ramGiB: 1, vramGiB: 1, files: [pin('templated.gguf', 'templated weights')], chatTemplate: { name: 'templated.jinja', source: '{{ bos_token }}' } },
    ],
    // The engine archive is built in `beforeEach`, because its bytes come from `tar`.
    engineBuilds: { 'linux-x64': [{ backend: 'cpu', archives: [] }] },
  }
})

function fakeServer() {
  const server = {
    running: false as boolean,
    start: vi.fn(async () => {
      server.running = true
      return { baseUrl: 'http://127.0.0.1:9/v1/', apiKey: 'key' }
    }),
    stop: vi.fn(async () => {
      server.running = false
    }),
  } satisfies LocalLlmServer
  return server
}

const download: typeof fetch = async (input) => {
  const bytes = fixtures.files.get(String(input))
  return bytes ? new Response(bytes) : new Response('missing', { status: 404 })
}

describe('localLlmManager', () => {
  let directory: string

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'local-llm-manager-'))
    // A tar.gz with an empty llama-server, like the Linux release.
    const source = join(directory, 'source', 'llama-test')
    await mkdir(source, { recursive: true })
    await writeFile(join(source, 'llama-server'), '')
    const archive = join(directory, 'engine.tar.gz')
    await promisify(execFile)('tar', ['-czf', archive, '-C', join(directory, 'source'), 'llama-test'])
    const bytes = new Uint8Array(await readFile(archive))
    fixtures.files.set('https://example.com/engine.tar.gz', bytes)
    const { engineBuilds } = await import('./catalog')
    engineBuilds['linux-x64']![0]!.archives = [{
      url: 'https://example.com/engine.tar.gz',
      size: bytes.byteLength,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    }]
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  async function createManager(server = fakeServer()) {
    const manager = await LocalLlmManager.create({
      directory: join(directory, 'runtime'),
      platform: 'linux-x64',
      download,
      createServer: () => server,
    })
    return { manager, server }
  }

  it('lists a catalog model after its verified download', async () => {
    const { manager } = await createManager()
    expect(manager.listModels()).toEqual([])

    await manager.installModel('tiny')

    expect(manager.listModels().map(model => model.id)).toEqual(['tiny'])
    expect(manager.getState().catalog.find(model => model.id === 'tiny')?.installed).toBe(true)
    expect(manager.getState().downloads).toEqual([])
  })

  it('starts the server once and switches it when the model changes', async () => {
    const { manager, server } = await createManager()
    await manager.installEngine('cpu')
    await manager.installModel('tiny')
    await manager.installModel('small')

    await manager.connect('tiny')
    await manager.connect('tiny')
    expect(server.start).toHaveBeenCalledTimes(1)
    expect(server.start).toHaveBeenLastCalledWith(expect.objectContaining({
      alias: 'tiny',
      contextSize: 16384,
      reasoning: false,
      executable: expect.stringMatching(/llama-server$/),
      model: expect.stringMatching(/tiny\.gguf$/),
    }))

    await manager.connect('small')
    expect(server.start).toHaveBeenCalledTimes(2)
    expect(server.stop).toHaveBeenCalled()
    expect(manager.getState().server).toEqual({ status: 'ready', modelId: 'small' })
  })

  it('downloads the projector of a vision model and starts the server with it', async () => {
    const { manager, server } = await createManager()
    await manager.installEngine('cpu')
    await manager.installModel('seeing')

    expect(manager.listModels()).toEqual([expect.objectContaining({ id: 'seeing', vision: true })])
    await manager.connect('seeing')

    expect(server.start).toHaveBeenLastCalledWith(expect.objectContaining({
      model: expect.stringMatching(/seeing\.gguf$/),
      projector: expect.stringMatching(/mmproj-seeing\.gguf$/),
    }))
  })

  it('writes the chat template of a catalog model and starts the server with it', async () => {
    const { manager, server } = await createManager()
    await manager.installEngine('cpu')
    await manager.installModel('templated')
    await manager.installModel('tiny')

    await manager.connect('templated')
    const path = join(directory, 'runtime', 'templates', 'templated.jinja')
    expect(server.start).toHaveBeenLastCalledWith(expect.objectContaining({ chatTemplate: path }))
    expect(await readFile(path, 'utf8')).toBe('{{ bos_token }}')

    await manager.connect('tiny')
    expect(server.start).toHaveBeenLastCalledWith(expect.not.objectContaining({ chatTemplate: expect.anything() }))
  })

  it('restarts the server when the thinking setting changes', async () => {
    const { manager, server } = await createManager()
    await manager.installEngine('cpu')
    await manager.installModel('tiny')
    await manager.connect('tiny')

    await manager.setReasoning(true)
    expect(server.running).toBe(false)
    await manager.connect('tiny')

    expect(server.start).toHaveBeenLastCalledWith(expect.objectContaining({ reasoning: true }))
    expect(manager.getState().reasoning).toBe(true)
  })

  it('runs concurrent connects one after another', async () => {
    const { manager, server } = await createManager()
    await manager.installEngine('cpu')
    await manager.installModel('tiny')

    await Promise.all([manager.connect('tiny'), manager.connect('tiny')])

    expect(server.start).toHaveBeenCalledTimes(1)
  })

  it('refuses to connect before the engine is installed', async () => {
    const { manager, server } = await createManager()
    await manager.installModel('tiny')

    await expect(manager.connect('tiny')).rejects.toThrow(/engine/)
    expect(server.start).not.toHaveBeenCalled()
  })

  it('forgets a custom model without deleting its file', async () => {
    const { manager } = await createManager()
    const file = join(directory, 'mine.gguf')
    await writeFile(file, 'weights')

    const model = await manager.addCustomModel(file)
    expect(manager.listModels().map(option => option.id)).toContain(model.id)

    await manager.removeModel(model.id)

    expect(manager.listModels()).toEqual([])
    expect((await stat(file)).isFile()).toBe(true)
  })

  it('accepts only .gguf files as custom models', async () => {
    const { manager } = await createManager()
    const file = join(directory, 'notes.txt')
    await writeFile(file, 'text')

    await expect(manager.addCustomModel(file)).rejects.toThrow(/\.gguf/)
  })

  it('keeps the settings for the next start', async () => {
    const { manager } = await createManager()
    await manager.setContextSize(4096)
    const file = join(directory, 'mine.gguf')
    await writeFile(file, 'weights')
    await manager.addCustomModel(file)

    const { manager: restarted } = await createManager()

    expect(restarted.getState().contextSize).toBe(4096)
    expect(restarted.getState().custom.map(model => model.path)).toEqual([file])
  })
})
