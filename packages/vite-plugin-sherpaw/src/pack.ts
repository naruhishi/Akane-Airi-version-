import type { SherpawModelArchive } from '@proj-airi/provider-inference/sherpaw-transcription/models'

import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, mkdtemp, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'

/** One entry of `preload.js.metadata`. Sherpaw copies bytes `start` to `end` of the data file to `filename`. */
interface PreloadPackEntry {
  filename: string
  start: number
  end: number
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  }
  catch {
    return false
  }
}

/**
 * Writes a Sherpaw preload pack into `directory`.
 *
 * `preload.data` holds the files one after another. `preload.js.metadata` gives the byte range of each file.
 * The recognizer reads the files at the root, for example `/encoder.onnx`.
 */
export async function writePreloadPack(files: ReadonlyArray<{ name: string, path: string }>, directory: string): Promise<void> {
  await mkdir(directory, { recursive: true })
  const data = createWriteStream(join(directory, 'preload.data'))
  const entries: PreloadPackEntry[] = []
  let offset = 0
  try {
    for (const file of files) {
      const { size } = await stat(file.path)
      await pipeline(createReadStream(file.path), data, { end: false })
      entries.push({ filename: `/${file.name}`, start: offset, end: offset + size })
      offset += size
    }
  }
  finally {
    await new Promise<void>((resolve, reject) => data.end((error?: Error | null) => error ? reject(error) : resolve()))
  }
  await writeFile(join(directory, 'preload.js.metadata'), JSON.stringify({ files: entries, remote_package_size: offset }))
}

async function sha256Of(path: string): Promise<string> {
  const hash = createHash('sha256')
  await pipeline(createReadStream(path), hash)
  return hash.digest('hex')
}

/** Downloads the archive once into `cacheDirectory`. A cached file with the wrong SHA-256 is downloaded again. */
async function downloadArchive(archive: SherpawModelArchive, cacheDirectory: string): Promise<string> {
  const target = join(cacheDirectory, 'sherpaw-archives', basename(new URL(archive.url).pathname))
  if (await exists(target) && await sha256Of(target) === archive.sha256)
    return target

  await mkdir(dirname(target), { recursive: true })
  const partial = `${target}.part`
  const response = await fetch(archive.url)
  if (!response.ok || !response.body)
    throw new Error(`Sherpaw archive download failed with HTTP ${response.status}: ${archive.url}`)
  await pipeline(response.body, createWriteStream(partial))

  const digest = await sha256Of(partial)
  if (digest !== archive.sha256) {
    await rm(partial, { force: true })
    throw new Error(`Sherpaw archive has SHA-256 ${digest}, expected ${archive.sha256}: ${archive.url}`)
  }
  await rename(partial, target)
  return target
}

/**
 * Builds the preload pack of an archive model into `outputDirectory`, unless the pack is already there.
 *
 * tar detects the compression of the archive. Windows 10 and later, macOS, and Linux include tar.
 */
export async function buildPackFromArchive(archive: SherpawModelArchive, outputDirectory: string, cacheDirectory: string): Promise<void> {
  if (await exists(join(outputDirectory, 'preload.data')) && await exists(join(outputDirectory, 'preload.js.metadata')))
    return

  const file = await downloadArchive(archive, cacheDirectory)
  await mkdir(cacheDirectory, { recursive: true })
  const extracted = await mkdtemp(join(cacheDirectory, 'sherpaw-extract-'))
  const staging = `${outputDirectory}.staging`
  try {
    await promisify(execFile)('tar', ['-xf', file, '-C', extracted, ...Object.values(archive.files)])
    await rm(staging, { recursive: true, force: true })
    await writePreloadPack(Object.entries(archive.files).map(([name, path]) => ({ name, path: join(extracted, path) })), staging)
    await rm(outputDirectory, { recursive: true, force: true })
    await mkdir(dirname(outputDirectory), { recursive: true })
    await rename(staging, outputDirectory)
  }
  finally {
    await rm(extracted, { recursive: true, force: true })
    await rm(staging, { recursive: true, force: true })
  }
}
