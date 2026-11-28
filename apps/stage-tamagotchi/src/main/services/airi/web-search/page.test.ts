import type { PageHop, PageTransport } from './page'

import { describe, expect, it, vi } from 'vitest'

import { fetchWebPage, isPublicAddress, MAX_PAGE_BYTES } from './page'

vi.mock('electron', () => ({ net: { request: vi.fn() } }))

async function* chunks(...parts: string[]) {
  for (const part of parts)
    yield new TextEncoder().encode(part)
}

function page(body: string, contentType = 'text/html; charset=utf-8'): PageHop {
  return { status: 200, contentType, body: chunks(body) }
}

/** Every host resolves to one public address, except the hosts in `addresses`. */
function resolver(addresses: Record<string, string[]> = {}) {
  return vi.fn(async (hostname: string) => addresses[hostname] ?? ['93.184.215.14'])
}

describe('isPublicAddress', () => {
  it.each([
    ['93.184.215.14', true],
    ['2606:4700::1111', true],
    ['127.0.0.1', false],
    ['10.1.2.3', false],
    ['172.20.0.1', false],
    ['192.168.1.1', false],
    ['169.254.169.254', false],
    ['100.64.0.1', false],
    ['0.0.0.0', false],
    ['::1', false],
    ['fe80::1', false],
    ['fd00::1', false],
    ['::ffff:127.0.0.1', false],
    ['not an address', false],
  ])('%s is public: %s', (address, expected) => {
    expect(isPublicAddress(address)).toBe(expected)
  })
})

describe('fetchWebPage', () => {
  it('returns the text and the final address after a redirect', async () => {
    const transport = vi.fn<PageTransport>(async url => url === 'http://example.com/'
      ? { status: 301, contentType: '', location: 'https://example.com/home' }
      : page('<p>Hola</p>'))

    const result = await fetchWebPage('http://example.com/', { transport, resolveHost: resolver() })

    expect(result).toEqual({ url: 'https://example.com/home', status: 200, contentType: 'text/html; charset=utf-8', body: '<p>Hola</p>', truncated: false })
  })

  it.each([
    'http://127.0.0.1:8080/',
    'http://[::1]/',
    'file:///etc/passwd',
    'http://user:secret@example.com/',
    'http://router.example/',
  ])('refuses %s before the network', async (url) => {
    const transport = vi.fn<PageTransport>()

    await expect(fetchWebPage(url, { transport, resolveHost: resolver({ 'router.example': ['192.168.0.1'] }) })).rejects.toThrow(/web fetch failed/)
    expect(transport).not.toHaveBeenCalled()
  })

  it('refuses a redirect to a private address', async () => {
    const transport = vi.fn<PageTransport>(async () => ({ status: 302, contentType: '', location: 'http://169.254.169.254/latest/meta-data/' }))

    await expect(fetchWebPage('https://example.com/', { transport, resolveHost: resolver() })).rejects.toThrow(/private network/)
    expect(transport).toHaveBeenCalledTimes(1)
  })

  it('refuses a host with one private address among public ones', async () => {
    const transport = vi.fn<PageTransport>()

    await expect(fetchWebPage('https://example.com/', { transport, resolveHost: resolver({ 'example.com': ['93.184.215.14', '10.0.0.5'] }) })).rejects.toThrow(/private network/)
  })

  it('stops after five redirects', async () => {
    const transport = vi.fn<PageTransport>(async url => ({ status: 302, contentType: '', location: `${url}x` }))

    await expect(fetchWebPage('https://example.com/', { transport, resolveHost: resolver() })).rejects.toThrow(/too many redirects/)
    expect(transport).toHaveBeenCalledTimes(6)
  })

  it('refuses content that is not text', async () => {
    const transport = vi.fn<PageTransport>(async () => page('binary', 'application/pdf'))

    await expect(fetchWebPage('https://example.com/a.pdf', { transport, resolveHost: resolver() })).rejects.toThrow(/application\/pdf is not a text page/)
  })

  it('cuts a page at the size limit', async () => {
    const transport = vi.fn<PageTransport>(async () => ({ status: 200, contentType: 'text/plain', body: chunks('a'.repeat(MAX_PAGE_BYTES), 'b'.repeat(10)) }))

    const result = await fetchWebPage('https://example.com/', { transport, resolveHost: resolver() })

    expect(result.truncated).toBe(true)
    expect(result.body).toHaveLength(MAX_PAGE_BYTES)
    expect(result.body).not.toContain('b')
  })

  it('decodes the charset of the content type', async () => {
    const latin1 = Uint8Array.from([0x63, 0x61, 0x66, 0xE9])
    const transport = vi.fn<PageTransport>(async () => ({ status: 200, contentType: 'text/plain; charset=iso-8859-1', body: (async function* () {
      yield latin1
    })() }))

    expect((await fetchWebPage('https://example.com/', { transport, resolveHost: resolver() })).body).toBe('café')
  })
})
