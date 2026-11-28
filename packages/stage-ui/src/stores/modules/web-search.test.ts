import type { ComposerTranslation } from 'vue-i18n'

import en from '@proj-airi/i18n/locales/en'
import es from '@proj-airi/i18n/locales/es'

import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createI18n } from 'vue-i18n'

import { setWebPageFetch } from '../../tools/web-fetch'
import { composeWebSearchToolsetPrompt, setWebSearchFetch } from '../../tools/web-search'
import { useLlmToolsetPromptsStore } from '../ai/chat-llm/toolset-prompts'
import { useWebSearchStore } from './web-search'

/** Real messages, so the store registers the text that the app sends. */
function createTestI18n() {
  return createI18n({ legacy: false, locale: 'en', fallbackLocale: 'en', messages: { en, es } })
}

const i18n = vi.hoisted(() => ({ current: undefined as undefined | ReturnType<typeof createTestI18n> }))

// A store test has no component, so `useI18n` gets the global composer of a real instance.
vi.mock('vue-i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => i18n.current!.global }
})

const englishTranslate = createTestI18n().global.t
const WEB_SEARCH_TOOLSET_PROMPT = composeWebSearchToolsetPrompt(((key: string) => englishTranslate(key)) as ComposerTranslation)

describe('useWebSearchStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    i18n.current = createTestI18n()
  })

  describe('configured gate', () => {
    it('is false when disabled even with a key present', () => {
      const store = useWebSearchStore()
      store.enabled = false
      store.apiKey = 'tvly-key'
      expect(store.configured).toBe(false)
    })

    it('is false when enabled with an empty or whitespace-only key', () => {
      const store = useWebSearchStore()
      store.enabled = true

      store.apiKey = ''
      expect(store.configured).toBe(false)

      store.apiKey = '   \n\t'
      expect(store.configured).toBe(false)
    })

    it('is true when enabled with a non-empty key', () => {
      const store = useWebSearchStore()
      store.enabled = true
      store.apiKey = 'tvly-key'
      expect(store.configured).toBe(true)
    })
  })

  describe('toolset-prompt watcher', () => {
    it('uses only the selected service key and updates prompt availability on switching', async () => {
      const store = useWebSearchStore()
      const prompts = useLlmToolsetPromptsStore()
      store.enabled = true
      store.apiKey = 'tavily-key'
      store.provider = 'deepseek'
      await nextTick()
      expect(store.configured).toBe(false)
      expect(prompts.activeToolsetPrompt).not.toContain(WEB_SEARCH_TOOLSET_PROMPT)

      store.activeApiKey = 'deepseek-key'
      await nextTick()
      expect(store.deepSeekApiKey).toBe('deepseek-key')
      expect(store.apiKey).toBe('tavily-key')
      expect(store.configured).toBe(true)
      expect(prompts.activeToolsetPrompt).toContain(WEB_SEARCH_TOOLSET_PROMPT)

      store.provider = 'tavily'
      expect(store.activeApiKey).toBe('tavily-key')
      store.activeApiKey = ''
      await nextTick()
      expect(store.configured).toBe(false)
      expect(store.deepSeekApiKey).toBe('deepseek-key')
      expect(prompts.activeToolsetPrompt).not.toContain(WEB_SEARCH_TOOLSET_PROMPT)
    })

    it('clears both keys and disables search on reset', async () => {
      const store = useWebSearchStore()
      store.enabled = true
      store.apiKey = 'tavily-key'
      store.provider = 'deepseek'
      store.deepSeekApiKey = 'deepseek-key'
      await nextTick()
      store.resetState()
      await nextTick()
      expect(store.enabled).toBe(false)
      expect(store.provider).toBe('tavily')
      expect(store.apiKey).toBe('')
      expect(store.deepSeekApiKey).toBe('')
      expect(store.configured).toBe(false)
      expect(useLlmToolsetPromptsStore().activeToolsetPrompt).not.toContain(WEB_SEARCH_TOOLSET_PROMPT)
    })

    it('registers the safety prompt when configured and clears it when not', async () => {
      const store = useWebSearchStore()
      const prompts = useLlmToolsetPromptsStore()

      // { immediate: true } runs the watcher on creation while unconfigured, so
      // the safety prompt must be absent until a key is set.
      expect(prompts.promptsByProvider['web-search']).toBeUndefined()
      expect(prompts.activeToolsetPrompt).not.toContain(WEB_SEARCH_TOOLSET_PROMPT)

      store.enabled = true
      store.apiKey = 'tvly-key'
      await nextTick()

      expect(prompts.promptsByProvider['web-search']).toBeDefined()
      expect(prompts.activeToolsetPrompt).toContain(WEB_SEARCH_TOOLSET_PROMPT)

      // Disabling the module must remove the paired prompt so the model is never
      // told about a tool it can no longer call.
      store.enabled = false
      await nextTick()

      expect(prompts.promptsByProvider['web-search']).toBeUndefined()
      expect(prompts.activeToolsetPrompt).not.toContain(WEB_SEARCH_TOOLSET_PROMPT)
    })

    // A language change must reach the next request, not only the next start.
    it('registers the safety prompt again in a new language', async () => {
      const store = useWebSearchStore()
      const prompts = useLlmToolsetPromptsStore()
      store.enabled = true
      store.apiKey = 'tvly-key'
      await nextTick()

      i18n.current!.global.locale.value = 'es'
      await nextTick()

      expect(prompts.activeToolsetPrompt).toContain('Seguridad del contenido web')
      expect(prompts.activeToolsetPrompt).not.toContain(WEB_SEARCH_TOOLSET_PROMPT)
    })
  })

  describe('free search', () => {
    afterEach(() => {
      setWebPageFetch(undefined)
    })

    it('needs the host of the desktop app, and no key', () => {
      const store = useWebSearchStore()
      store.enabled = true
      store.provider = 'free'
      setWebSearchFetch(globalThis.fetch)

      expect(store.configured).toBe(true)
      expect(store.activeApiKey).toBe('')
    })

    it('keeps the Serper key in the slot of the free search', () => {
      const store = useWebSearchStore()
      store.provider = 'free'
      store.activeApiKey = 'serper-key'

      expect(store.serperApiKey).toBe('serper-key')
    })

    it('adds the page reading guidance only when the host can read pages', async () => {
      const store = useWebSearchStore()
      const prompts = useLlmToolsetPromptsStore()
      const pageGuidance = englishTranslate('base.prompt.web-fetch')
      store.enabled = true
      store.provider = 'free'
      setWebSearchFetch(globalThis.fetch)
      await nextTick()
      expect(prompts.activeToolsetPrompt).toContain(WEB_SEARCH_TOOLSET_PROMPT)
      expect(prompts.activeToolsetPrompt).not.toContain(pageGuidance)

      setWebPageFetch(async url => ({ url, status: 200, contentType: 'text/plain', body: '', truncated: false }))
      await nextTick()
      expect(store.pageReadingConfigured).toBe(true)
      expect(prompts.activeToolsetPrompt).toContain(pageGuidance)
    })
  })
})
