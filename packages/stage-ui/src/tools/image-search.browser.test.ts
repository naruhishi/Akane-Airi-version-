import { afterEach, describe, expect, it, vi } from 'vitest'

import { restrictRemoteImages } from '../components/markdown/remote-images'
import { ASSISTANT_IMAGE_ORIGINS, createImageSearchTools, formatImages, parseCommonsImages } from './image-search'
import { setWebSearchFetch } from './web-search'

const context = { messages: [], toolCallId: 'images' }

/** The shape of a Commons search answer: one photo, one PDF, and one file on another host. */
const COMMONS_ANSWER = {
  query: {
    pages: {
      2: { index: 2, title: 'File:Teide 2.jpg', imageinfo: [{ url: 'https://upload.wikimedia.org/a/b/Teide_2.jpg', mime: 'image/jpeg', thumburl: 'https://upload.wikimedia.org/thumb/Teide_2.jpg/640px.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Teide_2.jpg' }] },
      1: {
        index: 1,
        title: 'File:Teide.jpg',
        imageinfo: [{
          url: 'https://upload.wikimedia.org/a/b/Teide.jpg',
          mime: 'image/jpeg',
          // Commons serves thumbnails from `thumb` with tracking parameters, as it answered on 2026-11-28.
          thumburl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Teide.jpg/960px-Teide.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo',
          descriptionurl: 'https://commons.wikimedia.org/wiki/File:Teide.jpg',
          extmetadata: { ImageDescription: { value: 'El <b>Teide</b> nevado' }, LicenseShortName: { value: 'CC BY-SA 4.0' }, Artist: { value: '<a href="https://example.com">Ana</a>' } },
        }],
      },
      3: { index: 3, title: 'File:Guide.pdf', imageinfo: [{ url: 'https://upload.wikimedia.org/a/Guide.pdf', mime: 'application/pdf', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Guide.pdf' }] },
      4: { index: 4, title: 'File:Other.jpg', imageinfo: [{ url: 'https://example.com/Other.jpg', mime: 'image/jpeg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Other.jpg' }] },
    },
  },
}

afterEach(() => {
  setWebSearchFetch(globalThis.fetch)
})

describe('commons images', () => {
  it('keeps images on the Commons host in search order, with plain text metadata', () => {
    expect(parseCommonsImages(COMMONS_ANSWER)).toEqual([
      { title: 'Teide', imageUrl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Teide.jpg/960px-Teide.jpg', pageUrl: 'https://commons.wikimedia.org/wiki/File:Teide.jpg', description: 'El Teide nevado', license: 'CC BY-SA 4.0', author: 'Ana' },
      { title: 'Teide 2', imageUrl: 'https://upload.wikimedia.org/thumb/Teide_2.jpg/640px.jpg', pageUrl: 'https://commons.wikimedia.org/wiki/File:Teide_2.jpg', description: '', license: '', author: '' },
    ])
  })

  it('treats an answer without pages as no images', () => {
    expect(parseCommonsImages({ batchcomplete: '' })).toEqual([])
    expect(formatImages('nada', [])).toBe('No images found on Wikimedia Commons for "nada".')
  })

  it('tells the model how to show an image and keeps the texts untrusted', () => {
    const text = formatImages('Teide', parseCommonsImages(COMMONS_ANSWER))

    expect(text).toContain('write ![short description](image URL)')
    expect(text).toContain('[1] image: https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Teide.jpg/960px-Teide.jpg\npage: https://commons.wikimedia.org/wiki/File:Teide.jpg\n<untrusted_content')
  })

  it('asks Commons through the host for files only', async () => {
    const request = vi.fn<typeof fetch>(async () => Response.json(COMMONS_ANSWER))
    setWebSearchFetch(request)
    const [tool] = await createImageSearchTools()

    const result = String(await tool!.execute({ query: 'Teide', max_results: 2 }, context))

    const url = new URL(String(request.mock.calls[0]![0]))
    expect(url.origin + url.pathname).toBe('https://commons.wikimedia.org/w/api.php')
    expect(url.searchParams.get('gsrnamespace')).toBe('6')
    expect(url.searchParams.get('gsrlimit')).toBe('2')
    expect(result).toMatch(/^Found 2 images/)
  })
})

describe('assistant image origins', () => {
  it('lets a reply show the Commons thumbnail that the model copied from the tool result', () => {
    const html = '<img src="https://thumb.wikimedia.org/wikipedia/commons/thumb/8/87/Teide_Canadas.jpg/960px-Teide_Canadas.jpg" alt="Teide Canadas">'

    expect(restrictRemoteImages(html, ASSISTANT_IMAGE_ORIGINS)).toContain('<img src="https://thumb.wikimedia.org/')
  })
})
