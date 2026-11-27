import { createHash } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { downloadPinnedAsset, PinnedAssetMismatchError } from './download'

const bytes = new TextEncoder().encode('model weights for a test')
const sha256 = createHash('sha256').update(bytes).digest('hex')

function serve(body: Uint8Array<ArrayBuffer>): typeof fetch {
  return async () => new Response(body)
}

describe('downloadPinnedAsset', () => {
  const directories: string[] = []

  afterEach(async () => {
    for (const directory of directories.splice(0))
      await rm(directory, { recursive: true, force: true })
  })

  async function workspace() {
    const directory = await mkdtemp(join(tmpdir(), 'local-llm-download-'))
    directories.push(directory)
    return directory
  }

  it('moves the file into place after the size and SHA-256 match', async () => {
    const directory = await workspace()
    const destination = join(directory, 'model.gguf')
    const onProgress = vi.fn()

    await downloadPinnedAsset({
      asset: { url: 'https://example.com/model.gguf', size: bytes.byteLength, sha256 },
      destination,
      download: serve(bytes),
      signal: new AbortController().signal,
      onProgress,
    })

    expect(new Uint8Array(await readFile(destination))).toEqual(bytes)
    expect(onProgress).toHaveBeenLastCalledWith(bytes.byteLength)
    expect(await readdir(directory)).toEqual(['model.gguf'])
  })

  it('deletes the download when the SHA-256 is wrong', async () => {
    const directory = await workspace()
    const tampered = new TextEncoder().encode('model weights for a tesT')

    await expect(downloadPinnedAsset({
      asset: { url: 'https://example.com/model.gguf', size: tampered.byteLength, sha256 },
      destination: join(directory, 'model.gguf'),
      download: serve(tampered),
      signal: new AbortController().signal,
      onProgress: () => {},
    })).rejects.toBeInstanceOf(PinnedAssetMismatchError)

    expect(await readdir(directory)).toEqual([])
  })

  it('stops when the server sends more bytes than the pinned size', async () => {
    const directory = await workspace()

    await expect(downloadPinnedAsset({
      asset: { url: 'https://example.com/model.gguf', size: bytes.byteLength - 1, sha256 },
      destination: join(directory, 'model.gguf'),
      download: serve(bytes),
      signal: new AbortController().signal,
      onProgress: () => {},
    })).rejects.toMatchObject({ kind: 'size' })

    expect(await readdir(directory)).toEqual([])
  })
})
