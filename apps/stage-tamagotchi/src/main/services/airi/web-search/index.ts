import type { createContext } from '@moeru/eventa/adapters/electron/main'

import type { ElectronWebSearchRequest, ElectronWebSearchResponse } from '../../../../shared/eventa/web-search'

import { defineInvokeHandler } from '@moeru/eventa'
import { net } from 'electron'

import { electronWebPageRequest, electronWebSearchRequest } from '../../../../shared/eventa/web-search'
import { electronPageTransport, fetchWebPage, resolveAllAddresses } from './page'

const SERPER_SEARCH_URL = 'https://google.serper.dev/search'
const DUCKDUCKGO_SEARCH_URL = 'https://html.duckduckgo.com/html/'
/** A Wikipedia API address in any language, for example `es.wikipedia.org`, or the Wikimedia Commons API. */
const WIKIPEDIA_API = /^https:\/\/(?:[a-z]{2,3}(?:-[a-z]+)?\.wikipedia|commons\.wikimedia)\.org\/w\/api\.php$/

/**
 * Wikimedia asks every API client for a User-Agent with a name and a contact.
 * Source: https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_User-Agent_Policy
 */
const WIKIPEDIA_USER_AGENT = 'AkaneDesktopAssistant/1.0 (https://github.com/moeru-ai/airi)'
const TIMEOUT_MS = 15_000
/** A search answer is small. A larger body is not a search answer. */
const MAX_BODY_CHARACTERS = 2_000_000

/**
 * Accepts the requests that the search tools send: a Serper search, a SearXNG JSON search,
 * a DuckDuckGo HTML search, a Wikipedia search, and a Wikimedia Commons image search.
 *
 * Other requests are refused, so the renderer cannot use main to reach any address without CORS.
 */
export function isAllowedSearchRequest(request: Pick<ElectronWebSearchRequest, 'url' | 'method'>): boolean {
  let url: URL
  try {
    url = new URL(request.url)
  }
  catch {
    return false
  }
  if (request.method === 'POST')
    return url.href === SERPER_SEARCH_URL
  if (url.origin + url.pathname === DUCKDUCKGO_SEARCH_URL)
    return url.searchParams.has('q')
  if (WIKIPEDIA_API.test(url.origin + url.pathname))
    return url.searchParams.get('action') === 'query' && url.searchParams.get('format') === 'json'
  return (url.protocol === 'http:' || url.protocol === 'https:')
    && url.pathname.endsWith('/search')
    && url.searchParams.get('format') === 'json'
    && url.username === ''
    && url.password === ''
}

/** Sends one allowed search request with the proxy settings of the system. */
export async function sendSearchRequest(request: ElectronWebSearchRequest, download: typeof fetch): Promise<ElectronWebSearchResponse> {
  if (!isAllowedSearchRequest(request))
    throw new Error('This request is not a web search request.')

  const target = new URL(request.url)
  const isWikipedia = WIKIPEDIA_API.test(target.origin + target.pathname)
  const response = await download(request.url, {
    method: request.method,
    headers: isWikipedia ? { ...request.headers, 'user-agent': WIKIPEDIA_USER_AGENT, 'api-user-agent': WIKIPEDIA_USER_AGENT } : request.headers,
    body: request.method === 'POST' ? request.body : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  return {
    status: response.status,
    contentType: response.headers.get('content-type') ?? '',
    body: (await response.text()).slice(0, MAX_BODY_CHARACTERS),
  }
}

/**
 * Lets the renderer reach search services that send no CORS headers, for example a self-hosted SearXNG,
 * and read public web pages.
 *
 * Triggering workflow:
 *
 * `web_search` tool with Serper, SearXNG, or the free search
 *   -> renderer `setWebSearchFetch` host
 *     -> `electronWebSearchRequest`
 *       -> {@link sendSearchRequest}
 *
 * `web_fetch` tool
 *   -> renderer `setWebPageFetch` host
 *     -> `electronWebPageRequest`
 *       -> {@link fetchWebPage}
 */
export function setupWebSearchProxy(context: ReturnType<typeof createContext>['context']): void {
  defineInvokeHandler(context, electronWebSearchRequest, request => sendSearchRequest(request, net.fetch as typeof fetch))
  defineInvokeHandler(context, electronWebPageRequest, request => fetchWebPage(request.url, { transport: electronPageTransport, resolveHost: resolveAllAddresses }))
}
