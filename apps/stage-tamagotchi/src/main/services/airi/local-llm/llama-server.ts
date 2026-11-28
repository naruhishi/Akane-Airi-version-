import type { Buffer } from 'node:buffer'
import type { ChildProcess } from 'node:child_process'

import type { LocalLlmEndpoint } from '../../../../shared/local-llm'

import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:net'
import { dirname } from 'node:path'

import { delay } from 'es-toolkit'

/** The values that change between two starts of llama-server. */
export interface LlamaServerLaunch {
  executable: string
  model: string
  /** The model name that the API reports. */
  alias: string
  contextSize: number
  /** The multimodal projector of a model that reads images. */
  projector?: string
  /** A Jinja file that replaces the chat template in the GGUF. */
  chatTemplate?: string
  /** False starts the server with `--reasoning off`, so models skip their thinking phase. */
  reasoning: boolean
}

/** Builds the llama-server arguments. The server listens only on 127.0.0.1. */
export function llamaServerArguments(launch: LlamaServerLaunch, port: number, apiKey: string): string[] {
  return [
    '--model',
    launch.model,
    ...(launch.projector ? ['--mmproj', launch.projector] : []),
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
    '--api-key',
    apiKey,
    '--ctx-size',
    String(launch.contextSize),
    '--alias',
    launch.alias,
    // Tool calls need the chat template of the model. Recent builds turn it on by default, and this keeps it on.
    '--jinja',
    ...(launch.chatTemplate ? ['--chat-template-file', launch.chatTemplate] : []),
    '--reasoning',
    launch.reasoning ? 'auto' : 'off',
    '--no-webui',
  ]
}

export interface LlamaServerOptions {
  /** A large model on a slow disk can take minutes to load. */
  readyTimeoutMs?: number
  download?: typeof fetch
  /** Called when the process stops without a call to {@link LlamaServer.stop}. */
  onUnexpectedExit?: (message: string) => void
}

/** Keeps this many output lines, so a failed start can tell why. */
const OUTPUT_LINES = 30

async function findFreePort(): Promise<number> {
  return await new Promise((resolvePort, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close(() => port ? resolvePort(port) : reject(new Error('No free port')))
    })
  })
}

/**
 * Owns one llama-server process that listens on a random local port with a random API key.
 *
 * Only this app knows the key, so other programs on the computer cannot use the server.
 * A new start stops the previous process first.
 */
export class LlamaServer {
  private child?: ChildProcess

  constructor(private readonly options: LlamaServerOptions = {}) {}

  get running(): boolean {
    return this.child !== undefined
  }

  async start(launch: LlamaServerLaunch): Promise<LocalLlmEndpoint> {
    await this.stop()

    const port = await findFreePort()
    const apiKey = randomBytes(24).toString('base64url')
    const child = spawn(launch.executable, llamaServerArguments(launch, port, apiKey), {
      // The Windows builds load their DLLs from the directory of the executable.
      cwd: dirname(launch.executable),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    this.child = child

    const output: string[] = []
    const collect = (chunk: Buffer) => {
      output.push(...chunk.toString('utf8').split(/\r?\n/).filter(Boolean))
      output.splice(0, Math.max(0, output.length - OUTPUT_LINES))
    }
    child.stdout?.on('data', collect)
    child.stderr?.on('data', collect)

    const ended = new Promise<never>((_, reject) => {
      child.once('error', reject)
      child.once('exit', code => reject(new Error(`llama-server stopped with code ${code}.\n${output.slice(-8).join('\n')}`)))
    })
    // Keep a late rejection from becoming unhandled after the race below settles.
    ended.catch(() => {})

    try {
      await Promise.race([this.waitUntilReady(port), ended])
    }
    catch (error) {
      await this.stop()
      throw error
    }

    child.once('exit', (code) => {
      if (this.child !== child)
        return
      this.child = undefined
      this.options.onUnexpectedExit?.(`llama-server stopped with code ${code}.\n${output.slice(-8).join('\n')}`)
    })

    return { baseUrl: `http://127.0.0.1:${port}/v1/`, apiKey }
  }

  /** Stops the process. After five seconds, it kills the process. */
  async stop(): Promise<void> {
    const child = this.child
    if (!child)
      return
    this.child = undefined
    if (child.exitCode !== null || child.signalCode !== null)
      return

    await new Promise<void>((resolveStop) => {
      const timer = setTimeout(() => child.kill('SIGKILL'), 5_000)
      child.once('exit', () => {
        clearTimeout(timer)
        resolveStop()
      })
      child.kill()
    })
  }

  /** `/health` answers 503 while the model loads and 200 when the server is ready. */
  private async waitUntilReady(port: number): Promise<void> {
    const download = this.options.download ?? fetch
    const timeout = AbortSignal.timeout(this.options.readyTimeoutMs ?? 10 * 60_000)
    while (!timeout.aborted) {
      try {
        const response = await download(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.any([timeout, AbortSignal.timeout(2_000)]) })
        if (response.ok)
          return
      }
      catch {
        // The server does not listen yet.
      }
      await delay(250)
    }
    throw new Error('llama-server did not become ready in time.')
  }
}
