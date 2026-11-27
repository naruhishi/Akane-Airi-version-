import { afterEach, describe, expect, it, vi } from 'vitest'

import { createWebSearchTools, parseWebSearchResults, searxngBaseUrl, setWebSearchFetch, withSiteOperators } from './web-search'

const context = { messages: [], toolCallId: 'search' }

function respond(payload: unknown, status = 200) {
  const request = vi.fn<typeof fetch>(async () => Response.json(payload, { status }))
  setWebSearchFetch(request)
  return request
}

afterEach(() => {
  setWebSearchFetch(globalThis.fetch)
})

describe('serper web search', () => {
  it('sends the Google query with filters and maps the organic results', async () => {
    const request = respond({ organic: [{ title: 'AIRI', link: 'https://example.com/airi', snippet: 'A companion.', date: '2 days ago' }] })
    const [tool] = await createWebSearchTools({ provider: 'serper', apiKey: 'serper-key' })

    const result = await tool!.execute({ query: 'airi', max_results: 3, time_range: 'week', include_domains: ['github.com'], exclude_domains: null }, context)

    expect(request).toHaveBeenCalledExactlyOnceWith('https://google.serper.dev/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': 'serper-key' },
      body: JSON.stringify({ q: 'airi (site:github.com)', num: 3, tbs: 'qdr:w' }),
      signal: expect.any(AbortSignal),
    })
    expect(parseWebSearchResults(String(result))).toEqual({
      query: 'airi',
      links: [{ url: 'https://example.com/airi', title: 'AIRI (2 days ago)', snippet: 'A companion.', favicon: undefined }],
    })
  })

  it('fails the tool call with the status of a rejected key', async () => {
    respond({ message: 'Unauthorized.' }, 403)
    const [tool] = await createWebSearchTools({ provider: 'serper', apiKey: 'wrong' })

    await expect(tool!.execute({ query: 'airi', max_results: null, time_range: null, include_domains: null, exclude_domains: null }, context))
      .rejects
      .toThrow(/serper 403/)
  })
})

describe('searxng web search', () => {
  it('asks the instance for JSON and Google results only', async () => {
    const request = respond({ results: [{ title: 'AIRI', url: 'https://example.com/airi', content: 'A companion.', publishedDate: null }] })
    const [tool] = await createWebSearchTools({ provider: 'searxng', apiKey: '', searxngUrl: 'http://localhost:8080/search?q=<query>', searxngGoogleOnly: true })

    const result = await tool!.execute({ query: 'airi', max_results: null, time_range: 'day', include_domains: null, exclude_domains: ['example.org'] }, context)

    const url = new URL(String(request.mock.calls[0]![0]))
    expect(url.origin + url.pathname).toBe('http://localhost:8080/search')
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: 'airi -site:example.org', format: 'json', time_range: 'day', engines: 'google' })
    expect(parseWebSearchResults(String(result))?.links).toEqual([{ url: 'https://example.com/airi', title: 'AIRI', snippet: 'A companion.', favicon: undefined }])
  })

  it('explains the settings change when JSON output is off', async () => {
    respond({}, 403)
    const [tool] = await createWebSearchTools({ provider: 'searxng', apiKey: '', searxngUrl: 'http://localhost:8080' })

    await expect(tool!.execute({ query: 'airi', max_results: null, time_range: null, include_domains: null, exclude_domains: null }, context))
      .rejects
      .toThrow(/search\.formats/)
  })

  it.each([
    ['http://localhost:8080', 'http://localhost:8080/'],
    ['http://localhost:8080/', 'http://localhost:8080/'],
    ['https://search.example.com/searx/search?q=<query>', 'https://search.example.com/searx/'],
  ])('reads %s as the base URL %s', (address, base) => {
    expect(searxngBaseUrl(address)).toBe(base)
  })

  it('refuses an address that is not http or https', () => {
    expect(() => searxngBaseUrl('file:///etc/passwd')).toThrow(/http/)
  })
})

describe('withSiteOperators', () => {
  it('joins included domains with OR and excludes the others', () => {
    expect(withSiteOperators({ query: 'airi', include_domains: ['a.example', 'b.example'], exclude_domains: ['c.example'] }))
      .toBe('airi (site:a.example OR site:b.example) -site:c.example')
  })
})
