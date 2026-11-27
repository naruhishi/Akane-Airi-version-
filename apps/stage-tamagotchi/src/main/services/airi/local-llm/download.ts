import type { PinnedAsset } from './catalog'

import { createHash } from 'node:crypto'
import { mkdir, open, rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'

import { readModelAssetChunk, requestModelAssetFile } from '@proj-airi/stage-shared/model-assets'

/** The download ended, but its size or SHA-256 is not the pinned value. */
export class PinnedAssetMismatchError extends Error {
  constructor(readonly asset: PinnedAsset, readonly kind: 'size' | 'sha256') {
    super(kind === 'size'
      ? `The download of ${asset.url} has the wrong size.`
      : `The download of ${asset.url} has the wrong SHA-256. The file was deleted.`)
    this.name = 'PinnedAssetMismatchError'
  }
}

export interface DownloadPinnedAssetOptions {
  asset: PinnedAsset
  destination: string
  download: typeof fetch
  signal: AbortSignal
  /** `loaded` counts the bytes of this file only. */
  onProgress: (loaded: number) => void
}

/**
 * Downloads one pinned file to `destination`.
 *
 * The bytes go to `<destination>.part` first. The file moves to `destination` only after its size and SHA-256 match.
 * A failure or an abort deletes the partial file.
 */
export async function downloadPinnedAsset(options: DownloadPinnedAssetOptions): Promise<void> {
  const { asset, destination, signal } = options
  const partial = `${destination}.part`
  await mkdir(dirname(destination), { recursive: true })
  await rm(partial, { force: true })

  const hash = createHash('sha256')
  let loaded = 0
  try {
    const response = await requestModelAssetFile(options.download, asset.url, signal)
    if (!response.body)
      throw new PinnedAssetMismatchError(asset, 'size')

    const handle = await open(partial, 'wx')
    const reader = response.body.getReader()
    try {
      while (true) {
        const { done, value: chunk } = await readModelAssetChunk(reader, asset.url, signal)
        if (done)
          break
        signal.throwIfAborted()
        if (loaded + chunk.byteLength > asset.size)
          throw new PinnedAssetMismatchError(asset, 'size')
        hash.update(chunk)
        let offset = 0
        while (offset < chunk.byteLength) {
          const { bytesWritten } = await handle.write(chunk, offset, chunk.byteLength - offset)
          if (bytesWritten === 0)
            throw new Error(`Write stalled: ${partial}`)
          offset += bytesWritten
        }
        loaded += chunk.byteLength
        options.onProgress(loaded)
      }
    }
    finally {
      // A write error or an abort leaves the body unread. Cancel it, so the connection closes now.
      await reader.cancel().catch(() => {})
      reader.releaseLock()
      await handle.close()
    }

    if (loaded !== asset.size)
      throw new PinnedAssetMismatchError(asset, 'size')
    if (hash.digest('hex') !== asset.sha256)
      throw new PinnedAssetMismatchError(asset, 'sha256')

    await rename(partial, destination)
  }
  catch (error) {
    await rm(partial, { force: true })
    throw error
  }
}
