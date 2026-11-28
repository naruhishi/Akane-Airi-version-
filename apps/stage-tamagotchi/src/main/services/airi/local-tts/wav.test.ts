import { describe, expect, it } from 'vitest'

import { encodeWav } from './wav'

describe('encodeWav', () => {
  it('writes a mono 16-bit header and clamps the samples', () => {
    const wav = encodeWav(new Float32Array([0, 1, -1, 2]), 22050)
    const view = new DataView(wav.buffer)

    expect(new TextDecoder().decode(wav.slice(0, 4))).toBe('RIFF')
    expect(new TextDecoder().decode(wav.slice(8, 12))).toBe('WAVE')
    expect(view.getUint16(22, true)).toBe(1)
    expect(view.getUint32(24, true)).toBe(22050)
    expect(view.getUint32(40, true)).toBe(8)
    expect([0, 1, 2, 3].map(index => view.getInt16(44 + index * 2, true))).toEqual([0, 32767, -32768, 32767])
  })
})
