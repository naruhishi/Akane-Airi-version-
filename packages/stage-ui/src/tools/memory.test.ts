import type { ComposerTranslation, NamedValue } from 'vue-i18n'

import type { MemoryEntry, MemoryWrite } from '../types/memory'

import en from '@proj-airi/i18n/locales/en'
import es from '@proj-airi/i18n/locales/es'

import { describe, expect, it, vi } from 'vitest'
import { createI18n } from 'vue-i18n'

import { composeMemoryPrompt, createMemoryTools, FORGET_MEMORY_TOOL_NAME, READ_MEMORY_TOOL_NAME, WRITE_MEMORY_TOOL_NAME } from './memory'

/** Renders the real messages. The prompt builders take the untyped translator that `useI18n()` gives the app. */
function translatorFor(locale: string) {
  const { t } = createI18n({ legacy: false, locale, fallbackLocale: 'en', messages: { en, es } }).global
  return ((key: string, named: NamedValue = {}) => t(key, named)) as ComposerTranslation
}

const t = translatorFor('en')
const tEs = translatorFor('es')

const entry: MemoryEntry = { id: 'nickname-id', description: 'What the owner likes to be called.', body: 'Yumeka.', updatedAt: 0 }

function options() {
  return {
    read: vi.fn((id: string) => id === 'nickname-id' ? entry : undefined),
    write: vi.fn(async (input: MemoryWrite): Promise<MemoryEntry> => ({ ...input, id: input.id ?? `${input.description}-id`, updatedAt: 0 })),
    forget: vi.fn(async () => true),
  }
}

describe('memory tools', () => {
  it('reads, writes, and forgets through the store bound to the run persona', async () => {
    const bound = options()
    const tools = await createMemoryTools(bound)
    const [read, write, forget] = tools
    const call = { messages: [], toolCallId: 'call' }

    expect(tools.map(tool => tool.function.name)).toEqual([READ_MEMORY_TOOL_NAME, WRITE_MEMORY_TOOL_NAME, FORGET_MEMORY_TOOL_NAME])
    // One call reads or writes every entry that the turn needs.
    expect(await read!.execute({ ids: ['nickname-id', 'unknown'] }, call)).toBe('nickname-id (general): Yumeka.\nNo memory entry with id "unknown".')
    // An id changes that entry. A null id adds an entry, and the store gives it an id.
    expect(await write!.execute({ entries: [{ id: 'nickname-id', description: 'Yumeka.', body: 'Yumeka.' }, { id: null, description: 'Tokyo.', body: 'Tokyo.' }] }, call)).toBe('Saved memory "nickname-id".\nSaved memory "Tokyo.-id".')
    expect(bound.write).toHaveBeenNthCalledWith(1, { id: 'nickname-id', description: 'Yumeka.', body: 'Yumeka.' })
    expect(bound.write).toHaveBeenNthCalledWith(2, { id: undefined, description: 'Tokyo.', body: 'Tokyo.' })
    expect(await forget!.execute({ id: 'nickname-id' }, call)).toBe('Forgot memory "nickname-id".')
  })

  // Strict function calling rejects a schema whose objects leave a property out of `required`.
  it('declares every write property as required, in each entry too', async () => {
    const [, write] = await createMemoryTools(options())
    const parameters = write!.function.parameters as { required: string[], properties: Record<string, unknown>, additionalProperties: boolean }
    const item = (parameters.properties.entries as { items: typeof parameters }).items

    expect(parameters.required.sort()).toEqual(Object.keys(parameters.properties).sort())
    expect(parameters.additionalProperties).toBe(false)
    expect(item.required.sort()).toEqual(Object.keys(item.properties).sort())
    expect(item.additionalProperties).toBe(false)
  })

  it('asks for few, plain writes and shows the index', () => {
    expect(composeMemoryPrompt('General:\n- nickname-id: d', t)).toContain('Memory index:\nGeneral:\n- nickname-id: d')
    expect(composeMemoryPrompt('', t)).toContain('An index line that already states the fact needs no read.')
    expect(composeMemoryPrompt('', t)).toContain('Most turns save nothing.')
    expect(composeMemoryPrompt('', t)).toContain('Never save what a recipe already holds')
    expect(composeMemoryPrompt('', t)).toContain('The memory index is empty.')
    expect(composeMemoryPrompt('', t)).toContain(`Read entries with ${READ_MEMORY_TOOL_NAME} when`)
  })

  it('writes the memory rules in the current language and keeps the tool names', () => {
    const prompt = composeMemoryPrompt('General:\n- nickname-id: d', tEs)

    expect(prompt).toContain(`Lee entradas con ${READ_MEMORY_TOOL_NAME}`)
    expect(prompt).toContain(`Guarda con ${WRITE_MEMORY_TOOL_NAME}`)
    expect(prompt).toContain(`con ${FORGET_MEMORY_TOOL_NAME}`)
    expect(prompt).toContain('Índice de memoria:\nGeneral:\n- nickname-id: d')
    expect(prompt).not.toContain('Long-term memory.')
  })
})
