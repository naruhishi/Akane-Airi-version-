import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { buildPackFromArchive, writePreloadPack } from './pack'

let root: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'sherpaw-pack-'))
})

afterEach(async () => {
  vi.unstubAllGlobals()
  await rm(root, { recursive: true, force: true })
})

describe('writePreloadPack', () => {
  it('writes the files one after another and their byte ranges', async () => {
    await writeFile(join(root, 'a.onnx'), 'AAAA')
    await writeFile(join(root, 'tokens.txt'), 'BB')

    await writePreloadPack([{ name: 'encoder.onnx', path: join(root, 'a.onnx') }, { name: 'tokens.txt', path: join(root, 'tokens.txt') }], join(root, 'pack'))

    expect(await readFile(join(root, 'pack', 'preload.data'), 'utf8')).toBe('AAAABB')
    expect(JSON.parse(await readFile(join(root, 'pack', 'preload.js.metadata'), 'utf8'))).toEqual({
      files: [{ filename: '/encoder.onnx', start: 0, end: 4 }, { filename: '/tokens.txt', start: 4, end: 6 }],
      remote_package_size: 6,
    })
  })
})

describe('buildPackFromArchive', () => {
  async function createArchive() {
    const source = join(root, 'source', 'model')
    await mkdir(source, { recursive: true })
    await writeFile(join(source, 'encoder.onnx'), 'encoder')
    await writeFile(join(source, 'tokens.txt'), 'tokens')
    await writeFile(join(source, 'README.md'), 'not in the pack')
    const file = join(root, 'model.tar.bz2')
    await promisify(execFile)('tar', ['-cjf', file, '-C', join(root, 'source'), 'model'])
    const bytes = await readFile(file)
    return {
      bytes,
      archive: {
        url: 'https://example.com/model.tar.bz2',
        size: bytes.byteLength,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        files: { 'encoder.onnx': 'model/encoder.onnx', 'tokens.txt': 'model/tokens.txt' },
      },
    }
  }

  it('downloads the archive once and packs only the listed files', async () => {
    const { bytes, archive } = await createArchive()
    const download = vi.fn(async () => new Response(bytes))
    vi.stubGlobal('fetch', download)
    const output = join(root, 'cache', 'sherpaw', 'model', 'rev')

    await buildPackFromArchive(archive, output, join(root, 'cache'))
    await rm(output, { recursive: true })
    await buildPackFromArchive(archive, output, join(root, 'cache'))

    expect(download).toHaveBeenCalledTimes(1)
    expect(await readFile(join(output, 'preload.data'), 'utf8')).toBe('encodertokens')
    expect(JSON.parse(await readFile(join(output, 'preload.js.metadata'), 'utf8')).files.map((file: { filename: string }) => file.filename))
      .toEqual(['/encoder.onnx', '/tokens.txt'])
  })

  it('refuses an archive with the wrong SHA-256', async () => {
    const { archive } = await createArchive()
    vi.stubGlobal('fetch', vi.fn(async () => new Response('tampered')))

    await expect(buildPackFromArchive(archive, join(root, 'cache', 'out'), join(root, 'cache'))).rejects.toThrow(/SHA-256/)
  })
})
