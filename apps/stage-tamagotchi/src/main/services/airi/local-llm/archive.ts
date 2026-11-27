import type { Entry, ZipFile } from 'yauzl'

import { execFile } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { chmod, mkdir, readdir } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'

import yauzl from 'yauzl'

const openZip = promisify<string, yauzl.Options, ZipFile>(yauzl.open)

/** Resolves `name` inside `directory`, and refuses a path that leaves it. */
function insideDirectory(directory: string, name: string): string {
  const target = resolve(directory, name)
  const path = relative(directory, target)
  if (path === '' || path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path))
    throw new Error(`The archive has an entry outside its directory: ${name}`)
  return target
}

async function extractZip(file: string, directory: string): Promise<void> {
  const zip = await openZip(file, { lazyEntries: true, autoClose: true })
  const openEntry = promisify(zip.openReadStream.bind(zip)) as (entry: Entry) => Promise<NodeJS.ReadableStream>
  await new Promise<void>((resolvePromise, reject) => {
    zip.on('error', reject)
    zip.on('end', () => resolvePromise())
    zip.on('entry', (entry: Entry) => {
      void (async () => {
        const target = insideDirectory(directory, entry.fileName)
        if (entry.fileName.endsWith('/')) {
          await mkdir(target, { recursive: true })
        }
        else {
          await mkdir(dirname(target), { recursive: true })
          await pipeline(await openEntry(entry), createWriteStream(target, { flags: 'wx' }))
          // Keep the executable bit of Unix entries. Windows ignores it.
          const mode = (entry.externalFileAttributes >>> 16) & 0o777
          if (mode & 0o111)
            await chmod(target, mode)
        }
        zip.readEntry()
      })().catch((error) => {
        zip.close()
        reject(error)
      })
    })
    zip.readEntry()
  })
}

/** Extracts a `.zip` or `.tar.gz` llama.cpp release into `directory`. */
export async function extractArchive(file: string, directory: string): Promise<void> {
  await mkdir(directory, { recursive: true })
  if (file.endsWith('.zip')) {
    await extractZip(file, directory)
    return
  }
  if (file.endsWith('.tar.gz')) {
    // macOS and Linux always have tar. It refuses entries with `..` and strips a leading `/`.
    await promisify(execFile)('tar', ['-xzf', file, '-C', directory])
    return
  }
  throw new Error(`Unknown archive type: ${file}`)
}

/** Finds the first file named `name` under `directory`, at most four levels deep. */
export async function findFile(directory: string, name: string, depth = 4): Promise<string | undefined> {
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  }
  catch {
    return undefined
  }
  const match = entries.find(entry => entry.isFile() && entry.name === name)
  if (match)
    return join(directory, match.name)
  if (depth === 0)
    return undefined
  for (const entry of entries) {
    if (!entry.isDirectory())
      continue
    const found = await findFile(join(directory, entry.name), name, depth - 1)
    if (found)
      return found
  }
  return undefined
}
