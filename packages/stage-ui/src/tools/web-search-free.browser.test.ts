import { afterEach, describe, expect, it, vi } from 'vitest'

import { createWebSearchTools, duckDuckGoTarget, parseDuckDuckGoResults, parseWebSearchResults, setWebSearchFetch, wikipediaLanguage } from './web-search'

const context = { messages: [], toolCallId: 'search' }
const input = { query: 'clima Madrid', max_results: 3, time_range: null, include_domains: null, exclude_domains: null }

/** The shape of a DuckDuckGo HTML result page, with an ad first. */
const DUCKDUCKGO_PAGE = `
<div class="results">
  <div class="result results_links result--ad">
    <h2 class="result__title"><a class="result__a" href="//duckduckgo.com/y.js?ad_domain=example.net">Ad</a></h2>
  </div>
  <div class="result results_links results_links_deep web-result">
    <h2 class="result__title">
      <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fmadrid&amp;rut=abc">El tiempo en <b>Madrid</b></a>
    </h2>
    <a class="result__snippet" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fmadrid">Previsión de <b>Madrid</b> a 7 días.</a>
  </div>
</div>`

const BOT_CHECK_PAGE = '<div class="anomaly-modal__box"></div><form id="challenge-form" action="//duckduckgo.com/anomaly.js" method="POST"></form>'

const WIKIPEDIA_ANSWER = { query: { search: [{ title: 'Clima de Madrid', snippet: 'El <span class="searchmatch">clima</span> de Madrid es mediterráneo.' }] } }

/** Answers DuckDuckGo with `duckDuckGo` and Wikipedia with `wikipedia`. */
function hosts(duckDuckGo: () => Response, wikipedia: () => Response, serper?: () => Response) {
  const request = vi.fn<typeof fetch>(async (url) => {
    const address = String(url)
    if (address.startsWith('https://html.duckduckgo.com/'))
      return duckDuckGo()
    if (address.startsWith('https://es.wikipedia.org/'))
      return wikipedia()
    if (serper && address === 'https://google.serper.dev/search')
      return serper()
    return new Response('unexpected', { status: 500 })
  })
  setWebSearchFetch(request)
  return request
}

afterEach(() => {
  setWebSearchFetch(globalThis.fetch)
})

describe('duckDuckGo results', () => {
  it('reads the target of a result link', () => {
    expect(duckDuckGoTarget('//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2F&rut=0')).toBe('https://example.com/')
    expect(duckDuckGoTarget('//duckduckgo.com/l/?uddg=javascript%3Aalert(1)')).toBeUndefined()
  })

  it('skips ads and keeps the title and the snippet', () => {
    expect(parseDuckDuckGoResults(DUCKDUCKGO_PAGE)).toEqual([
      { title: 'El tiempo en Madrid', url: 'https://example.com/madrid', snippet: 'Previsión de Madrid a 7 días.' },
    ])
  })

  it('reports the bot check', () => {
    expect(() => parseDuckDuckGoResults(BOT_CHECK_PAGE)).toThrow(/bot check/)
  })
})

describe('free web search', () => {
  it('takes the Wikipedia language from the app language', () => {
    expect(wikipediaLanguage('es-MX')).toBe('es')
    expect(wikipediaLanguage('zh-Hans')).toBe('zh')
    expect(wikipediaLanguage('')).toBe('en')
  })

  it('combines DuckDuckGo and Wikipedia hits', async () => {
    const request = hosts(() => new Response(DUCKDUCKGO_PAGE, { headers: { 'content-type': 'text/html' } }), () => Response.json(WIKIPEDIA_ANSWER))
    const [tool] = await createWebSearchTools({ provider: 'free', apiKey: '', language: 'es-ES' })

    const result = parseWebSearchResults(String(await tool!.execute(input, context)))

    expect(result?.links.map(link => link.url)).toEqual(['https://example.com/madrid', 'https://es.wikipedia.org/wiki/Clima_de_Madrid'])
    expect(result?.links[1]?.snippet).toBe('El clima de Madrid es mediterráneo.')
    expect(String(request.mock.calls[0]![0])).toBe('https://html.duckduckgo.com/html/?q=clima+Madrid')
  })

  it('keeps the Wikipedia hits when DuckDuckGo asks for a bot check', async () => {
    hosts(() => new Response(BOT_CHECK_PAGE, { status: 202 }), () => Response.json(WIKIPEDIA_ANSWER))
    const [tool] = await createWebSearchTools({ provider: 'free', apiKey: '', language: 'es' })

    const result = parseWebSearchResults(String(await tool!.execute(input, context)))

    expect(result?.links.map(link => link.url)).toEqual(['https://es.wikipedia.org/wiki/Clima_de_Madrid'])
  })

  it('uses Serper when DuckDuckGo and Wikipedia fail and a Serper key is set', async () => {
    const request = hosts(
      () => new Response(BOT_CHECK_PAGE, { status: 202 }),
      () => new Response('busy', { status: 429 }),
      () => Response.json({ organic: [{ title: 'AIRI', link: 'https://example.com/airi', snippet: 'A companion.' }] }),
    )
    const [tool] = await createWebSearchTools({ provider: 'free', apiKey: '', serperApiKey: 'serper-key', language: 'es' })

    const result = parseWebSearchResults(String(await tool!.execute(input, context)))

    expect(result?.links.map(link => link.url)).toEqual(['https://example.com/airi'])
    expect(request).toHaveBeenCalledWith('https://google.serper.dev/search', expect.objectContaining({ method: 'POST' }))
  })

  it('reports both failures without a Serper key', async () => {
    hosts(() => new Response(BOT_CHECK_PAGE, { status: 202 }), () => new Response('busy', { status: 429 }))
    const [tool] = await createWebSearchTools({ provider: 'free', apiKey: '', language: 'es' })

    await expect(tool!.execute(input, context)).rejects.toThrow(/duckduckgo asked for a bot check; web search failed: wikipedia 429/)
  })
})
