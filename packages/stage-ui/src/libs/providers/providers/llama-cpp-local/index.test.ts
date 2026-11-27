import { afterEach, describe, expect, it, vi } from 'vitest'

import { providerLlamaCppLocal, setLocalLlmHost } from '.'

describe('providerLlamaCppLocal', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('loads the requested model and sends the request to the running server', async () => {
    const connect = vi.fn(async () => ({ baseUrl: 'http://127.0.0.1:41234/v1/', apiKey: 'secret' }))
    setLocalLlmHost({ listModels: async () => [], connect })
    const sent = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response('{}'))
    vi.stubGlobal('fetch', sent)

    const provider = await providerLlamaCppLocal.createProvider({})
    const request = (provider as { chat: (model: string) => { baseURL: string, fetch: typeof fetch } }).chat('qwen3-4b')
    await request.fetch(new URL('chat/completions', request.baseURL), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"model":"qwen3-4b"}',
    })

    expect(connect).toHaveBeenCalledWith('qwen3-4b')
    const [target, init] = sent.mock.calls[0]!
    expect(String(target)).toBe('http://127.0.0.1:41234/v1/chat/completions')
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer secret')
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json')
    expect(init?.body).toBe('{"model":"qwen3-4b"}')
  })

  it('lists the models of the host', async () => {
    setLocalLlmHost({
      listModels: async () => [{ id: 'qwen3-4b', name: 'Qwen3 4B' }, { id: 'qwen3-vl-4b', name: 'Qwen3 VL 4B', vision: true }],
      connect: vi.fn(),
    })

    const models = await providerLlamaCppLocal.extraMethods!.listModels!({}, await providerLlamaCppLocal.createProvider({}))

    expect(models).toEqual([
      { id: 'qwen3-4b', name: 'Qwen3 4B', description: undefined, provider: 'llama-cpp-local', inputModalities: ['text'] },
      { id: 'qwen3-vl-4b', name: 'Qwen3 VL 4B', description: undefined, provider: 'llama-cpp-local', inputModalities: ['text', 'image'] },
    ])
  })
})
