import { afterEach, describe, expect, it, vi } from 'vitest'

import { isLocalOnlyBuild } from './env-vars'

describe('isLocalOnlyBuild', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('is false when VITE_LOCAL_ONLY is not set', () => {
    vi.stubEnv('VITE_LOCAL_ONLY', undefined)
    expect(isLocalOnlyBuild()).toBe(false)
  })

  it('is true when VITE_LOCAL_ONLY is truthy', () => {
    vi.stubEnv('VITE_LOCAL_ONLY', 'true')
    expect(isLocalOnlyBuild()).toBe(true)
  })

  it('is false when VITE_LOCAL_ONLY is false', () => {
    vi.stubEnv('VITE_LOCAL_ONLY', 'false')
    expect(isLocalOnlyBuild()).toBe(false)
  })
})
