import type { Tool, ToolExecuteOptions } from '@xsai/shared-chat'

import { rawTool } from '@xsai/tool'
import { toJsonSchema } from 'xsschema'
import { z } from 'zod/v4'

import * as v from 'valibot'

import { hasWebSearchHost, sanitizeUrl, searchHostFetch, wrapUntrusted } from './web-search'

/** The name of the image search tool. */
export const IMAGE_SEARCH_TOOL_NAME = 'image_search'

/** The Wikimedia Commons API. Its files have free licenses, and the API needs no key. */
const COMMONS_API_URL = 'https://commons.wikimedia.org/w/api.php'

/**
 * The hosts of the Commons files and thumbnails. The chat shows them inline in assistant replies.
 *
 * Commons serves the files from `upload` and, since 2026, the thumbnails from `thumb`. See {@link ASSISTANT_IMAGE_ORIGINS}.
 */
export const COMMONS_IMAGE_ORIGINS = ['https://upload.wikimedia.org', 'https://thumb.wikimedia.org']

/**
 * Remote image origins that the chat loads in assistant replies. Other remote images become links.
 *
 * A page can tell the model to show an image whose address carries chat text to the server of the page.
 * Commons is not under the control of a page author, so its images cannot carry chat text out.
 */
export const ASSISTANT_IMAGE_ORIGINS = COMMONS_IMAGE_ORIGINS

const THUMBNAIL_WIDTH = 640
const DEFAULT_RESULTS = 4
const MAX_RESULTS = 8
const MAX_TEXT = 200
/** Commons also has PDF, video, and audio files. The chat shows only these types. */
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml'])

const metadataValue = v.optional(v.object({ value: v.unknown() }))

const commonsResponse = v.object({
  query: v.optional(v.object({
    pages: v.record(v.string(), v.object({
      index: v.optional(v.number(), 0),
      title: v.string(),
      imageinfo: v.optional(v.array(v.object({
        url: v.string(),
        mime: v.optional(v.string(), ''),
        thumburl: v.optional(v.string()),
        descriptionurl: v.string(),
        extmetadata: v.optional(v.object({
          ImageDescription: metadataValue,
          LicenseShortName: metadataValue,
          Artist: metadataValue,
        })),
      }))),
    })),
  })),
})

/** One Commons image as the tool returns it. */
export interface CommonsImage {
  title: string
  /** A thumbnail on one of {@link COMMONS_IMAGE_ORIGINS}. */
  imageUrl: string
  pageUrl: string
  description: string
  license: string
  author: string
}

/** The text of a Commons metadata value. Commons sends HTML in some values. */
function metadataText(entry: { value: unknown } | undefined): string {
  if (typeof entry?.value !== 'string')
    return ''
  const text = new DOMParser().parseFromString(entry.value, 'text/html').body.textContent ?? ''
  return text.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT)
}

/**
 * The Commons image address without its tracking parameters, or `undefined` for another host.
 *
 * @example
 * commonsImageUrl('https://thumb.wikimedia.org/a/960px-A.jpg?utm_source=commons.wikimedia.org')
 * // => 'https://thumb.wikimedia.org/a/960px-A.jpg'
 */
export function commonsImageUrl(address: string): string | undefined {
  let url: URL
  try {
    url = new URL(address)
  }
  catch {
    return undefined
  }
  if (!COMMONS_IMAGE_ORIGINS.includes(url.origin))
    return undefined
  for (const key of [...url.searchParams.keys()]) {
    if (key.startsWith('utm_'))
      url.searchParams.delete(key)
  }
  return url.href
}

/** Reads the images of a Commons search answer, in the order of the search. */
export function parseCommonsImages(json: unknown): CommonsImage[] {
  const parsed = v.safeParse(commonsResponse, json)
  if (!parsed.success)
    throw new Error('image search failed: commons returned an invalid response')

  return Object.values(parsed.output.query?.pages ?? {})
    .toSorted((a, b) => a.index - b.index)
    .flatMap((page) => {
      const info = page.imageinfo?.[0]
      const imageUrl = commonsImageUrl(info?.thumburl ?? info?.url ?? '')
      if (!info || !imageUrl || !IMAGE_TYPES.has(info.mime))
        return []
      return [{
        title: page.title.replace(/^File:/, '').replace(/\.[a-z0-9]+$/i, ''),
        imageUrl,
        pageUrl: info.descriptionurl,
        description: metadataText(info.extmetadata?.ImageDescription),
        license: metadataText(info.extmetadata?.LicenseShortName),
        author: metadataText(info.extmetadata?.Artist),
      }]
    })
}

/** Renders the images for the model. The texts come from Commons users, so they stay inside the envelope. */
export function formatImages(query: string, images: CommonsImage[]): string {
  if (images.length === 0)
    return `No images found on Wikimedia Commons for "${query}".`

  const blocks = images.map((image, index) => {
    const credit = [image.license, image.author].filter(Boolean).join(', ')
    const content = `${image.title}${credit ? ` (${credit})` : ''}\n${image.description}`.trim()
    return `[${index + 1}] image: ${sanitizeUrl(image.imageUrl)}\npage: ${sanitizeUrl(image.pageUrl)}\n${wrapUntrusted(content, image.pageUrl)}`
  })
  return `Found ${images.length} images on Wikimedia Commons for "${query}". To show one, write ![short description](image URL) in your reply, and name the license and the author.\n\n${blocks.join('\n\n')}`
}

const imageSearchParameters = z.object({
  query: z.string().min(2).max(200).describe('What the images show, for example "Teide volcano". English finds more images.'),
  max_results: z.union([z.number().int().min(1).max(MAX_RESULTS), z.null()]).describe(`How many images to return (1-${MAX_RESULTS}), or null for ${DEFAULT_RESULTS}.`),
})

/**
 * Builds the `image_search` tool, which finds free images on Wikimedia Commons.
 *
 * Returns no tool without the host fetch of the desktop app, because Commons asks for a named User-Agent.
 */
export async function createImageSearchTools(): Promise<Tool[]> {
  if (!hasWebSearchHost())
    return []

  return [
    rawTool({
      name: IMAGE_SEARCH_TOOL_NAME,
      description: 'Find free images on Wikimedia Commons, for example to show the user a place, an animal, or an object. Returns image URLs that the chat can show.',
      parameters: await toJsonSchema(imageSearchParameters),
      execute: async (rawInput, { abortSignal }: ToolExecuteOptions) => {
        const input = imageSearchParameters.parse(rawInput)
        const url = new URL(COMMONS_API_URL)
        url.searchParams.set('action', 'query')
        url.searchParams.set('generator', 'search')
        url.searchParams.set('gsrsearch', input.query)
        // Namespace 6 holds the files.
        url.searchParams.set('gsrnamespace', '6')
        url.searchParams.set('gsrlimit', String(input.max_results ?? DEFAULT_RESULTS))
        url.searchParams.set('prop', 'imageinfo')
        url.searchParams.set('iiprop', 'url|mime|extmetadata')
        url.searchParams.set('iiurlwidth', String(THUMBNAIL_WIDTH))
        url.searchParams.set('iiextmetadatafilter', 'ImageDescription|LicenseShortName|Artist')
        url.searchParams.set('format', 'json')
        url.searchParams.set('utf8', '1')

        const timeout = AbortSignal.timeout(15_000)
        const signal = abortSignal ? AbortSignal.any([abortSignal, timeout]) : timeout
        const response = await searchHostFetch()(url.href, { method: 'GET', headers: { accept: 'application/json' }, signal })
        if (!response.ok)
          throw new Error(`image search failed: commons ${response.status}`)
        return formatImages(input.query, parseCommonsImages(await response.json().catch(() => undefined)))
      },
    }),
  ]
}
