import { describe, expect, it } from 'vitest'

import { restrictRemoteImages } from './remote-images'

const ORIGINS = ['https://upload.wikimedia.org']

describe('restrictRemoteImages', () => {
  it('keeps an image of an allowed origin and loads it lazily without a referrer', () => {
    expect(restrictRemoteImages('<img src="https://upload.wikimedia.org/a.jpg" alt="A">', ORIGINS))
      .toBe('<img src="https://upload.wikimedia.org/a.jpg" alt="A" loading="lazy" referrerpolicy="no-referrer">')
  })

  it('keeps data and blob images', () => {
    const html = '<img src="data:image/png;base64,AAAA" alt="local">'
    expect(restrictRemoteImages(html, ORIGINS)).toContain('src="data:image/png;base64,AAAA"')
  })

  it('turns an image of another origin into a link, so it loads nothing', () => {
    expect(restrictRemoteImages('<p>Mira <img src="https://example.com/x.png?secret=1" alt="foto"></p>', ORIGINS))
      .toBe('<p>Mira <a href="https://example.com/x.png?secret=1" target="_blank" rel="noopener noreferrer">foto</a></p>')
  })

  it('drops an image without a usable address', () => {
    expect(restrictRemoteImages('<img src="javascript:alert(1)" alt="x">', ORIGINS)).toBe('<span>x</span>')
  })
})
