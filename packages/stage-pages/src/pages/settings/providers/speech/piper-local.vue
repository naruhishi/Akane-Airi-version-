<script setup lang="ts">
import type { SpeechProvider } from '@xsai-ext/providers/utils'

import {
  SpeechPlayground,
  SpeechProviderSettings,
} from '@proj-airi/stage-ui/components'
import { useSpeechStore } from '@proj-airi/stage-ui/stores/modules/speech'
import { useProviderConfigStore } from '@proj-airi/stage-ui/stores/providers/config'
import { useProviderStore } from '@proj-airi/stage-ui/stores/providers/provider'
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

const providerId = 'piper-local'
const defaultModel = 'piper'

const speechStore = useSpeechStore()
const providersStore = useProviderStore()
const providerConfigStore = useProviderConfigStore()
const { t } = useI18n()

const availableVoices = computed(() => speechStore.availableVoices[providerId] || [])
const voicesLoading = ref(false)

/** The first use of a voice downloads it, so the first test takes longer. */
async function handleGenerateSpeech(input: string, voiceId: string, _useSSML: boolean) {
  const provider = await providersStore.getProviderInstance(providerId) as SpeechProvider
  const result = await speechStore.speech(provider, defaultModel, input, voiceId, { ...providerConfigStore.getProviderConfig(providerId) })
  // A downloaded voice changes its name in the list.
  void speechStore.loadVoicesForProvider(providerId)
  return result
}

onMounted(async () => {
  voicesLoading.value = true
  try {
    await speechStore.loadVoicesForProvider(providerId)
  }
  finally {
    voicesLoading.value = false
  }
})
</script>

<template>
  <!-- The voices run on this computer, so the page has no API key field. -->
  <SpeechProviderSettings
    :provider-id="providerId"
    :default-model="defaultModel"
    hide-api-key
  >
    <template #playground>
      <SpeechPlayground
        :available-voices="availableVoices"
        :generate-speech="handleGenerateSpeech"
        :api-key-configured="true"
        :voices-loading="voicesLoading"
        :default-text="t('settings.pages.providers.provider.piper-local.playground.default-text')"
      />
    </template>
  </SpeechProviderSettings>
</template>

<route lang="yaml">
  meta:
    layout: settings
    stageTransition:
      name: slide
</route>
