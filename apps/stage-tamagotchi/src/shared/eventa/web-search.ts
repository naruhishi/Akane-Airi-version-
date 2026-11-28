import { defineInvokeEventa } from '@moeru/eventa'

export interface ElectronWebSearchRequest {
  url: string
  method: 'GET' | 'POST'
  headers: Record<string, string>
  body?: string
}

export interface ElectronWebSearchResponse {
  status: number
  contentType: string
  body: string
}

/**
 * Sends one search request from main, where CORS does not apply.
 *
 * Main accepts only the Serper endpoint, SearXNG JSON searches, DuckDuckGo HTML searches, and Wikipedia searches.
 * See `src/main/services/airi/web-search`.
 */
export const electronWebSearchRequest = defineInvokeEventa<ElectronWebSearchResponse, ElectronWebSearchRequest>('eventa:invoke:electron:web-search:request')

export interface ElectronWebPageRequest {
  url: string
}

export interface ElectronWebPageResponse {
  /** The address after redirects. */
  url: string
  status: number
  contentType: string
  /** The page text, cut at the size limit of main. */
  body: string
  /** True when main stopped reading at the size limit. */
  truncated: boolean
}

/**
 * Downloads one public web page from main for the `web_fetch` tool.
 *
 * Main refuses local and private addresses, also after each redirect, and accepts only text content.
 * See `src/main/services/airi/web-search/page.ts`.
 */
export const electronWebPageRequest = defineInvokeEventa<ElectronWebPageResponse, ElectronWebPageRequest>('eventa:invoke:electron:web-search:page')
