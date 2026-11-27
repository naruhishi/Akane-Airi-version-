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
 * Main accepts only the Serper endpoint and SearXNG JSON searches. See `src/main/services/airi/web-search`.
 */
export const electronWebSearchRequest = defineInvokeEventa<ElectronWebSearchResponse, ElectronWebSearchRequest>('eventa:invoke:electron:web-search:request')
