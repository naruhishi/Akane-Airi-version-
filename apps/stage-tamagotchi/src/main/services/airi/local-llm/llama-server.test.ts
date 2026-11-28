import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { LlamaServer, llamaServerArguments } from './llama-server'

// A stand-in for llama-server. It reports "loading" twice, then serves `/v1/models` behind the API key.
const FAKE_SERVER = `#!/usr/bin/env node
const http = require('node:http')
const args = process.argv.slice(2)
const value = name => args[args.indexOf(name) + 1]
if (value('--model').endsWith('broken.gguf')) {
  console.error('failed to load model')
  process.exit(1)
}
let checks = 0
http.createServer((request, response) => {
  if (request.url === '/health') {
    checks += 1
    response.writeHead(checks > 2 ? 200 : 503)
    return response.end()
  }
  if (request.headers.authorization !== 'Bearer ' + value('--api-key')) {
    response.writeHead(401)
    return response.end()
  }
  response.writeHead(200, { 'content-type': 'application/json' })
  response.end(JSON.stringify({ data: [{ id: value('--alias'), ctx: Number(value('--ctx-size')) }] }))
}).listen(Number(value('--port')), value('--host'))
`

describe('llamaServerArguments', () => {
  it('passes the projector, keeps the chat template on, and turns thinking off', () => {
    const args = llamaServerArguments({ executable: 'llama-server', model: 'a.gguf', projector: 'mmproj.gguf', alias: 'a', contextSize: 16384, reasoning: false }, 8080, 'key')

    expect(args).toEqual(expect.arrayContaining(['--mmproj', 'mmproj.gguf', '--jinja', '--host', '127.0.0.1']))
    expect(args.slice(args.indexOf('--reasoning'), args.indexOf('--reasoning') + 2)).toEqual(['--reasoning', 'off'])
  })

  it('replaces the chat template of the GGUF only when the launch has one', () => {
    const launch = { executable: 'llama-server', model: 'a.gguf', alias: 'a', contextSize: 4096, reasoning: false }

    const args = llamaServerArguments({ ...launch, chatTemplate: 'tools.jinja' }, 8080, 'key')
    expect(args.slice(args.indexOf('--chat-template-file'), args.indexOf('--chat-template-file') + 2)).toEqual(['--chat-template-file', 'tools.jinja'])
    expect(args).toContain('--jinja')
    expect(llamaServerArguments(launch, 8080, 'key')).not.toContain('--chat-template-file')
  })

  it('lets the chat template decide when thinking is on', () => {
    const args = llamaServerArguments({ executable: 'llama-server', model: 'a.gguf', alias: 'a', contextSize: 4096, reasoning: true }, 8080, 'key')

    expect(args).not.toContain('--mmproj')
    expect(args.slice(args.indexOf('--reasoning'), args.indexOf('--reasoning') + 2)).toEqual(['--reasoning', 'auto'])
  })
})

describe.skipIf(process.platform === 'win32')('llamaServer', () => {
  let directory: string
  let executable: string
  let server: LlamaServer

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'llama-server-'))
    executable = join(directory, 'llama-server')
    await writeFile(executable, FAKE_SERVER)
    await chmod(executable, 0o755)
    server = new LlamaServer({ readyTimeoutMs: 10_000 })
  })

  afterEach(async () => {
    await server.stop()
    await rm(directory, { recursive: true, force: true })
  })

  it('waits for the model to load and returns a private endpoint', async () => {
    const endpoint = await server.start({ executable, model: join(directory, 'tiny.gguf'), alias: 'tiny', contextSize: 4096, reasoning: false })

    expect(endpoint.baseUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/v1\/$/)
    expect((await fetch(new URL('models', endpoint.baseUrl))).status).toBe(401)
    const response = await fetch(new URL('models', endpoint.baseUrl), { headers: { Authorization: `Bearer ${endpoint.apiKey}` } })
    expect(await response.json()).toEqual({ data: [{ id: 'tiny', ctx: 4096 }] })
  })

  it('reports the output of a process that stops during the start', async () => {
    await expect(server.start({ executable, model: join(directory, 'broken.gguf'), alias: 'broken', contextSize: 4096, reasoning: false }))
      .rejects
      .toThrow(/failed to load model/)
    expect(server.running).toBe(false)
  })

  it('stops the previous process on a new start', async () => {
    const first = await server.start({ executable, model: join(directory, 'a.gguf'), alias: 'a', contextSize: 4096, reasoning: false })
    const second = await server.start({ executable, model: join(directory, 'b.gguf'), alias: 'b', contextSize: 4096, reasoning: false })

    await expect(fetch(new URL('models', first.baseUrl))).rejects.toThrow()
    expect(second.baseUrl).not.toBe(first.baseUrl)
  })
})
