import type { ClientRequest, IncomingMessage } from 'electron'

import type { ElectronWebPageResponse } from '../../../../shared/eventa/web-search'

import { lookup } from 'node:dns/promises'
import { on } from 'node:events'
import { BlockList, isIP } from 'node:net'

import { net } from 'electron'

/** A page larger than this is cut. The tool keeps far less text for the model. */
export const MAX_PAGE_BYTES = 2 * 1024 * 1024
const MAX_REDIRECTS = 5
const TIMEOUT_MS = 20_000

/** Content types that hold text that a model can read. */
const TEXT_CONTENT_TYPES = ['text/html', 'application/xhtml+xml', 'text/plain', 'text/markdown', 'application/json', 'application/xml', 'text/xml']

/** One HTTP exchange without redirect following. A redirect has a `location` and no body. */
export interface PageHop {
  status: number
  contentType: string
  location?: string
  body?: AsyncIterable<Uint8Array>
}

export type PageTransport = (url: string, signal: AbortSignal) => Promise<PageHop>
/** Resolves a host name to all of its addresses. */
export type ResolveHost = (hostname: string) => Promise<string[]>

/**
 * Address ranges that a web page must not use: loopback, private, link-local, shared, multicast, and reserved.
 *
 * A page on such an address can be a router, a printer, or a service of this computer.
 */
const blockedAddresses = (() => {
  const list = new BlockList()
  for (const [network, prefix] of [
    ['0.0.0.0', 8],
    ['10.0.0.0', 8],
    ['100.64.0.0', 10],
    ['127.0.0.0', 8],
    ['169.254.0.0', 16],
    ['172.16.0.0', 12],
    ['192.0.0.0', 24],
    ['192.0.2.0', 24],
    ['192.168.0.0', 16],
    ['198.18.0.0', 15],
    ['198.51.100.0', 24],
    ['203.0.113.0', 24],
    ['224.0.0.0', 3],
  ] as const) {
    list.addSubnet(network, prefix, 'ipv4')
  }
  for (const [network, prefix] of [
    ['::', 128],
    ['::1', 128],
    ['64:ff9b::', 96],
    ['100::', 64],
    ['2001:db8::', 32],
    ['fc00::', 7],
    ['fe80::', 10],
    ['ff00::', 8],
  ] as const) {
    list.addSubnet(network, prefix, 'ipv6')
  }
  return list
})()

/**
 * True when the address is public.
 *
 * An IPv4-mapped IPv6 address, for example `::ffff:127.0.0.1`, is checked as IPv4.
 */
export function isPublicAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1]
  if (mapped)
    return isPublicAddress(mapped)
  const family = isIP(address)
  if (family === 4)
    return !blockedAddresses.check(address, 'ipv4')
  if (family === 6)
    return !blockedAddresses.check(address, 'ipv6') && !/^::ffff:/i.test(address)
  return false
}

/** Refuses an address that is not a public `http` or `https` URL. */
async function assertPublicUrl(address: string, resolveHost: ResolveHost): Promise<URL> {
  let url: URL
  try {
    url = new URL(address)
  }
  catch {
    throw new Error(`web fetch failed: not a URL: ${address.slice(0, 200)}`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new Error('web fetch failed: only http and https pages can be read')
  if (url.username || url.password)
    throw new Error('web fetch failed: URLs with credentials are refused')

  const hostname = url.hostname.replace(/^\[(.*)\]$/, '$1')
  const addresses = isIP(hostname) ? [hostname] : await resolveHost(hostname)
  if (addresses.length === 0 || !addresses.every(isPublicAddress))
    throw new Error('web fetch failed: local and private network addresses are refused')
  return url
}

/** The charset of a content type, if the text decoder knows it. */
function decoderFor(contentType: string): TextDecoder {
  const charset = /charset=["']?([\w-]+)/i.exec(contentType)?.[1]
  try {
    return new TextDecoder(charset ?? 'utf-8')
  }
  catch {
    return new TextDecoder('utf-8')
  }
}

async function readText(body: AsyncIterable<Uint8Array>, contentType: string): Promise<{ text: string, truncated: boolean }> {
  const chunks: Uint8Array[] = []
  let size = 0
  let truncated = false
  for await (const chunk of body) {
    const room = MAX_PAGE_BYTES - size
    chunks.push(chunk.byteLength > room ? chunk.subarray(0, room) : chunk)
    size += Math.min(chunk.byteLength, room)
    if (size >= MAX_PAGE_BYTES) {
      // Leaving the loop closes the stream, so the rest is not downloaded.
      truncated = true
      break
    }
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { text: decoderFor(contentType).decode(bytes), truncated }
}

/**
 * Downloads one public text page.
 *
 * Each address, the first one and each redirect target, must resolve only to public addresses.
 * The engine resolves the host again when it connects, so a DNS server that changes its answer can still pass.
 * The check stops a link or a redirect to a local address, which is the usual attack of a web page.
 */
export async function fetchWebPage(address: string, options: { transport: PageTransport, resolveHost: ResolveHost, signal?: AbortSignal }): Promise<ElectronWebPageResponse> {
  const timeout = AbortSignal.timeout(TIMEOUT_MS)
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout

  let url = await assertPublicUrl(address, options.resolveHost)
  for (let redirects = 0; ; redirects += 1) {
    const hop = await options.transport(url.href, signal)
    if (hop.location !== undefined) {
      if (redirects >= MAX_REDIRECTS)
        throw new Error('web fetch failed: too many redirects')
      url = await assertPublicUrl(new URL(hop.location, url).href, options.resolveHost)
      continue
    }

    const mediaType = hop.contentType.split(';')[0]!.trim().toLowerCase()
    if (mediaType && !TEXT_CONTENT_TYPES.includes(mediaType))
      throw new Error(`web fetch failed: ${mediaType} is not a text page`)
    const { text, truncated } = hop.body ? await readText(hop.body, hop.contentType) : { text: '', truncated: false }
    return { url: url.href, status: hop.status, contentType: hop.contentType, body: text, truncated }
  }
}

/**
 * The chunks of a response. Leaving the loop early aborts the request, so the rest is not downloaded.
 */
async function* responseChunks(request: ClientRequest, response: IncomingMessage): AsyncGenerator<Uint8Array> {
  try {
    for await (const [chunk] of on(response, 'data', { close: ['end'] }))
      yield chunk as Uint8Array
  }
  finally {
    request.abort()
  }
}

function headerValue(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? '' : value ?? ''
}

/**
 * One request with the network stack and proxy settings of Chromium.
 *
 * `net.request` reports each redirect before it follows it, so {@link fetchWebPage} can check the target first.
 */
export const electronPageTransport: PageTransport = (url, signal) => new Promise((resolve, reject) => {
  const request = net.request({ url, redirect: 'manual', credentials: 'omit' })
  request.setHeader('accept', 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5')
  const onAbort = () => {
    request.abort()
    reject(signal.reason)
  }
  signal.addEventListener('abort', onAbort, { once: true })
  request.on('redirect', (status, _method, redirectUrl) => {
    signal.removeEventListener('abort', onAbort)
    request.abort()
    resolve({ status, contentType: '', location: redirectUrl })
  })
  request.on('response', (response) => {
    signal.removeEventListener('abort', onAbort)
    resolve({ status: response.statusCode, contentType: headerValue(response.headers['content-type']), body: responseChunks(request, response) })
  })
  request.on('error', reject)
  request.end()
})

export const resolveAllAddresses: ResolveHost = async hostname => (await lookup(hostname, { all: true, verbatim: true })).map(entry => entry.address)
