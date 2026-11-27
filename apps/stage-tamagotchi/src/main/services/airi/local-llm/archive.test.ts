import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import JSZip from 'jszip'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { extractArchive, findFile } from './archive'

describe('extractArchive', () => {
  let directory: string

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'local-llm-archive-'))
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  async function writeZip(entries: Record<string, string>) {
    const zip = new JSZip()
    for (const [name, content] of Object.entries(entries))
      zip.file(name, content)
    const file = join(directory, 'engine.zip')
    await writeFile(file, await zip.generateAsync({ type: 'uint8array' }))
    return file
  }

  it('extracts a Windows release and finds llama-server.exe', async () => {
    const file = await writeZip({ 'llama-server.exe': 'binary', 'ggml.dll': 'library' })

    await extractArchive(file, join(directory, 'engine'))

    expect((await readdir(join(directory, 'engine'))).sort()).toEqual(['ggml.dll', 'llama-server.exe'])
    const executable = await findFile(directory, 'llama-server.exe')
    expect(executable && await readFile(executable, 'utf8')).toBe('binary')
  })

  it('refuses an entry outside the target directory', async () => {
    const file = await writeZip({ '../outside.txt': 'escape' })

    // yauzl refuses the entry before our own check runs. Both checks give an error.
    await expect(extractArchive(file, join(directory, 'engine'))).rejects.toThrow(/outside|invalid relative path/)
    expect(await readdir(directory)).not.toContain('outside.txt')
  })
})
