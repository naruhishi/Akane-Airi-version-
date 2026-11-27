import type { createContext } from '@moeru/eventa/adapters/electron/main'

import type { ElectronWebSearchRequest, ElectronWebSearchResponse } from '../../../../shared/eventa/web-search'

import { defineInvokeHandler } from '@moeru/eventa'
import { net } from 'electron'

import { electronWebSearchRequest } from '../../../../shared/eventa/web-search'

const SERPER_SEARCH_URL = 'https://google.serper.dev/search'
const TIMEOUT_MS = 15_000
/** A search answer is small. A larger body is not a search answer. */
const MAX_BODY_CHARACTERS = 2_000_000

/**
 * Accepts the two requests that the search tool sends: a Serper search, and a SearXNG JSON search.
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

  const response = await download(request.url, {
    method: request.method,
    headers: request.headers,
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
 * Lets the renderer reach search services that send no CORS headers, for example a self-hosted SearXNG.
 *
 * Triggering workflow:
 *
 * `web_search` tool with Serper or SearXNG
 *   -> renderer `setWebSearchFetch` host
 *     -> `electronWebSearchRequest`
 *       -> {@link sendSearchRequest}
 */
export function setupWebSearchProxy(context: ReturnType<typeof createContext>['context']): void {
  defineInvokeHandler(context, electronWebSearchRequest, request => sendSearchRequest(request, net.fetch as typeof fetch))
}
