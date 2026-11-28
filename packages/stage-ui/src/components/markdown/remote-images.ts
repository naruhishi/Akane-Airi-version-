/**
 * Keeps the images of sanitized HTML that the chat can load, and turns the other remote images into links.
 *
 * An image loads its address as soon as the chat shows it. A web page can tell the model to show an image
 * whose address carries chat text, so a reply loads remote images only from `origins`.
 * `data:` and `blob:` images stay, because they load nothing from the network.
 * A kept image loads lazily and sends no referrer.
 *
 * @example
 * restrictRemoteImages('<img src="https://example.com/a.png" alt="A">', ['https://upload.wikimedia.org'])
 * // => '<a href="https://example.com/a.png" target="_blank" rel="noopener noreferrer">A</a>'
 */
export function restrictRemoteImages(html: string, origins: readonly string[]): string {
  if (!html.includes('<img'))
    return html

  const template = document.createElement('template')
  template.innerHTML = html
  for (const image of template.content.querySelectorAll('img')) {
    const source = image.getAttribute('src') ?? ''
    let url: URL | undefined
    try {
      url = new URL(source)
    }
    catch {
      url = undefined
    }

    if (url && (url.protocol === 'data:' || url.protocol === 'blob:' || origins.includes(url.origin))) {
      image.setAttribute('loading', 'lazy')
      image.setAttribute('referrerpolicy', 'no-referrer')
      continue
    }

    const replacement = url && (url.protocol === 'https:' || url.protocol === 'http:')
      ? Object.assign(document.createElement('a'), { href: url.href, target: '_blank', rel: 'noopener noreferrer' })
      : document.createElement('span')
    replacement.textContent = image.getAttribute('alt') || url?.href || ''
    image.replaceWith(replacement)
  }
  return template.innerHTML
}
