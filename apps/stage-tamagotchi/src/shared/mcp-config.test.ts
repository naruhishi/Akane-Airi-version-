import { describe, expect, it } from 'vitest'

import { isBundledTerminalEnabled } from './mcp-config'

describe('isBundledTerminalEnabled', () => {
  it('follows the switch when the config has one', () => {
    expect(isBundledTerminalEnabled({ terminalEnabled: false }, true)).toBe(false)
    expect(isBundledTerminalEnabled({ terminalEnabled: true }, false)).toBe(true)
  })

  it('runs the bundled Terminal by default only in a local-only build', () => {
    expect(isBundledTerminalEnabled({}, true)).toBe(true)
    expect(isBundledTerminalEnabled({}, false)).toBe(false)
  })
})
