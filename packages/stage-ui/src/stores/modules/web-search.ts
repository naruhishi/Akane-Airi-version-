import type { WebSearchProvider } from '../../tools/web-search'

import { useLocalStorageManualReset } from '@proj-airi/stage-shared/composables'
import { defineStore } from 'pinia'
import { computed, watch } from 'vue'

import { WEB_SEARCH_TOOLSET_PROMPT } from '../../tools/web-search'
import { useLlmToolsetPromptsStore } from '../ai/chat-llm/toolset-prompts'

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

  const enabled = useLocalStorageManualReset<boolean>('settings/web-search/enabled', false)
  const apiKey = useLocalStorageManualReset<string>('settings/web-search/api-key', '')
  const provider = useLocalStorageManualReset<WebSearchProvider>('settings/web-search/provider', 'tavily')
  const deepSeekApiKey = useLocalStorageManualReset<string>('settings/web-search/deepseek-api-key', '')
  const serperApiKey = useLocalStorageManualReset<string>('settings/web-search/serper-api-key', '')
  const searxngUrl = useLocalStorageManualReset<string>('settings/web-search/searxng-url', '')
  const searxngGoogleOnly = useLocalStorageManualReset<boolean>('settings/web-search/searxng-google-only', false)

  /** The key of the selected service. SearXNG has no key, so it uses the Tavily slot and ignores it. */
  const keys = { tavily: apiKey, deepseek: deepSeekApiKey, serper: serperApiKey, searxng: apiKey }
  const activeApiKey = computed({
    get: () => keys[provider.value].value,
    set: (value: string) => {
      keys[provider.value].value = value
    },
  })
  const configured = computed(() => enabled.value && (provider.value === 'searxng'
    ? searxngUrl.value.trim().length > 0
    : activeApiKey.value.trim().length > 0))

  // Keep the safety/when-to-search guidance mounted iff the tool is mounted.
  // Clauses must key off the same `configured` gate the tool does, never a raw
  // key read, so the model is never told about a tool it cannot call.
  watch(configured, (isConfigured) => {
    if (isConfigured)
      toolsetPromptsStore.registerToolsetPrompts('web-search', [{ id: 'web-search', content: WEB_SEARCH_TOOLSET_PROMPT }])
    else
      toolsetPromptsStore.clearToolsetPrompts('web-search')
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
    resetState,
  }
})
