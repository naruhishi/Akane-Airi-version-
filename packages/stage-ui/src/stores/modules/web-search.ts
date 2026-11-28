import type { ComposerTranslation } from 'vue-i18n'

import type { WebSearchProvider } from '../../tools/web-search'

import enMessages from '@proj-airi/i18n/locales/en'

import { isLocalOnlyBuild } from '@proj-airi/stage-shared'
import { useLocalStorageManualReset } from '@proj-airi/stage-shared/composables'
import { defineStore } from 'pinia'
import { object, parse, string } from 'valibot'
import { computed, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { hasWebPageHost } from '../../tools/web-fetch'
import { composeWebSearchToolsetPrompt, hasWebSearchHost } from '../../tools/web-search'
import { useLlmToolsetPromptsStore } from '../ai/chat-llm/toolset-prompts'

/** The English source text of the guidance. The messages have no interpolation, so the messages are the text. */
const sourcePrompts = parse(object({ base: object({ prompt: object({ 'web-search': string(), 'web-fetch': string(), 'image-search': string() }) }) }), enMessages).base.prompt

/** The translator of the component that creates the store. It is undefined without one. */
function componentTranslator(): ComposerTranslation | undefined {
  // NOTICE:
  // The tool resolver can create this store outside a component. The guidance then stays English.
  // Root cause: `useI18n` finds its instance through the current component.
  // Source: useI18n (MUST_BE_CALL_SETUP_TOP) in node_modules/vue-i18n/dist/vue-i18n.mjs.
  // Removal condition: vue-i18n works in the app context without a component.
  try {
    return useI18n().t
  }
  catch {
    return undefined
  }
}

/**
 * Device-local search credentials and tool-prompt lifecycle for the selected service.
 *
 * Renderer-only: unlike the messaging modules it does not broadcast to a backend
 * service, so there is no configurator channel here. The tool itself is mounted
 * by `resolveWebSearchTools` in `stores/ai/chat-llm/tool-resolver.ts`, gated on
 * {@link configured}; this store owns the paired system-prompt guidance so the
 * "web content is data, not instructions" rule is present exactly when the tool
 * is, and gone when it is not.
 */
export const useWebSearchStore = defineStore('web-search', () => {
  const toolsetPromptsStore = useLlmToolsetPromptsStore()
  const t = componentTranslator()

  // A local-only build offers the search that needs no key, so it starts with search on.
  const enabled = useLocalStorageManualReset<boolean>('settings/web-search/enabled', isLocalOnlyBuild())
  const apiKey = useLocalStorageManualReset<string>('settings/web-search/api-key', '')
  // A local-only build has no account for a paid service, so it starts with the search that needs no key.
  const provider = useLocalStorageManualReset<WebSearchProvider>('settings/web-search/provider', isLocalOnlyBuild() ? 'free' : 'tavily')
  const deepSeekApiKey = useLocalStorageManualReset<string>('settings/web-search/deepseek-api-key', '')
  const serperApiKey = useLocalStorageManualReset<string>('settings/web-search/serper-api-key', '')
  const searxngUrl = useLocalStorageManualReset<string>('settings/web-search/searxng-url', '')
  const searxngGoogleOnly = useLocalStorageManualReset<boolean>('settings/web-search/searxng-google-only', false)

  /**
   * The key of the selected service. SearXNG has no key, so it uses the Tavily slot and ignores it.
   * The free search needs no key. Its slot is the Serper key, which it uses when DuckDuckGo and Wikipedia fail.
   */
  const keys = { tavily: apiKey, deepseek: deepSeekApiKey, serper: serperApiKey, searxng: apiKey, free: serperApiKey }
  const activeApiKey = computed({
    get: () => keys[provider.value].value,
    set: (value: string) => {
      keys[provider.value].value = value
    },
  })
  const configured = computed(() => {
    if (!enabled.value)
      return false
    if (provider.value === 'free')
      return hasWebSearchHost()
    if (provider.value === 'searxng')
      return searxngUrl.value.trim().length > 0
    return activeApiKey.value.trim().length > 0
  })
  /** The page reading tool comes with the search tool, in the desktop app only. */
  const pageReadingConfigured = computed(() => configured.value && hasWebPageHost())
  /** The Commons image search comes with the search tool, in the desktop app only. */
  const imageSearchConfigured = computed(() => configured.value && hasWebSearchHost())

  // Keep the safety/when-to-search guidance mounted iff the tool is mounted.
  // Clauses must key off the same `configured` gate the tool does, never a raw
  // key read, so the model is never told about a tool it cannot call.
  // A language change registers the guidance again in the new language.
  const toolsetPrompt = computed(() => t ? composeWebSearchToolsetPrompt(t) : sourcePrompts['web-search'])
  const pageReadingPrompt = computed(() => t ? t('base.prompt.web-fetch') : sourcePrompts['web-fetch'])
  const imageSearchPrompt = computed(() => t ? t('base.prompt.image-search') : sourcePrompts['image-search'])
  watch([configured, pageReadingConfigured, imageSearchConfigured, toolsetPrompt, pageReadingPrompt, imageSearchPrompt], ([isConfigured, readsPages, findsImages, content, pageContent, imageContent]) => {
    if (isConfigured) {
      toolsetPromptsStore.registerToolsetPrompts('web-search', [
        { id: 'web-search', content },
        ...(readsPages ? [{ id: 'web-fetch', content: pageContent }] : []),
        ...(findsImages ? [{ id: 'image-search', content: imageContent }] : []),
      ])
    }
    else {
      toolsetPromptsStore.clearToolsetPrompts('web-search')
    }
  }, { immediate: true })

  function resetState() {
    enabled.reset()
    apiKey.reset()
    provider.reset()
    deepSeekApiKey.reset()
    serperApiKey.reset()
    searxngUrl.reset()
    searxngGoogleOnly.reset()
  }

  return {
    enabled,
    apiKey,
    provider,
    deepSeekApiKey,
    serperApiKey,
    searxngUrl,
    searxngGoogleOnly,
    activeApiKey,
    configured,
    pageReadingConfigured,
    imageSearchConfigured,
    resetState,
  }
})
