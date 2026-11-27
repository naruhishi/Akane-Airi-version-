import { describe, expect, it, vi } from 'vitest'

import { isAllowedSearchRequest, sendSearchRequest } from '.'

vi.mock('electron', () => ({ net: { fetch: vi.fn() } }))

describe('web search proxy', () => {
  it.each([
    { url: 'https://google.serper.dev/search', method: 'POST' as const, allowed: true },
    { url: 'http://localhost:8080/search?q=airi&format=json', method: 'GET' as const, allowed: true },
    { url: 'https://search.example.com/searx/search?q=airi&format=json&engines=google', method: 'GET' as const, allowed: true },
    { url: 'https://google.serper.dev/images', method: 'POST' as const, allowed: false },
    { url: 'http://localhost:8080/search?q=airi', method: 'GET' as const, allowed: false },
    { url: 'http://192.0.2.1/admin?format=json', method: 'GET' as const, allowed: false },
    { url: 'file:///etc/passwd?format=json', method: 'GET' as const, allowed: false },
    { url: 'http://user:secret@localhost:8080/search?format=json', method: 'GET' as const, allowed: false },
    { url: 'http://localhost:8080/search?format=json', method: 'POST' as const, allowed: false },
  ])('allows $url with $method: $allowed', ({ url, method, allowed }) => {
    expect(isAllowedSearchRequest({ url, method })).toBe(allowed)
  })

  it('returns the status, type, and text of an allowed request', async () => {
    const download = vi.fn<typeof fetch>(async () => Response.json({ results: [] }))

    const response = await sendSearchRequest({ url: 'http://localhost:8080/search?q=airi&format=json', method: 'GET', headers: { accept: 'application/json' } }, download)

    expect(response).toEqual({ status: 200, contentType: 'application/json', body: '{"results":[]}' })
    expect(download).toHaveBeenCalledWith('http://localhost:8080/search?q=airi&format=json', expect.objectContaining({ method: 'GET', body: undefined }))
  })

  it('refuses other requests before the network', async () => {
    const download = vi.fn<typeof fetch>()

    await expect(sendSearchRequest({ url: 'https://example.com/', method: 'GET', headers: {} }, download)).rejects.toThrow(/not a web search/)
    expect(download).not.toHaveBeenCalled()
  })
})
