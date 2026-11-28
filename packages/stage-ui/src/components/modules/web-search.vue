<script setup lang="ts">
import { Alert, FieldCheckbox, FieldInput, FieldSelect, SettingsCard } from '@proj-airi/ui'
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'

import { useWebSearchStore } from '../../stores/modules/web-search'
import { hasWebSearchHost } from '../../tools/web-search'

const { t } = useI18n()
const webSearchStore = useWebSearchStore()
const { enabled, provider, activeApiKey, configured, searxngUrl, searxngGoogleOnly } = storeToRefs(webSearchStore)
const providers = [
  // The free search needs main, so only the desktop app offers it.
  ...(hasWebSearchHost() ? [{ label: t('settings.pages.modules.web-search.free.label'), value: 'free' }] : []),
  { label: 'Tavily', value: 'tavily' },
  { label: 'DeepSeek', value: 'deepseek' },
  { label: 'Google (Serper)', value: 'serper' },
  { label: 'SearXNG', value: 'searxng' },
]
</script>

<template>
  <SettingsCard>
    <FieldCheckbox
      v-model="enabled"
      :label="t('settings.pages.modules.web-search.enable')"
      :description="t('settings.pages.modules.web-search.enable-description')"
    />

    <FieldSelect
      v-model="provider"
      :label="t('settings.pages.modules.web-search.provider')"
      :options="providers"
    />

    <FieldInput
      v-if="provider === 'free'"
      v-model="activeApiKey"
      type="password"
      :label="t('settings.pages.modules.web-search.free.serper-fallback')"
      :description="t('settings.pages.modules.web-search.free.serper-fallback-description')"
      :placeholder="t('settings.pages.modules.web-search.serper.api-key-placeholder')"
    />
    <FieldInput
      v-else-if="provider === 'deepseek'"
      v-model="activeApiKey"
      type="password"
      :label="t('settings.pages.modules.web-search.deepseek.api-key')"
      :description="t('settings.pages.modules.web-search.deepseek.api-key-description')"
      :placeholder="t('settings.pages.modules.web-search.deepseek.api-key-placeholder')"
    />
    <FieldInput
      v-else-if="provider === 'serper'"
      v-model="activeApiKey"
      type="password"
      :label="t('settings.pages.modules.web-search.serper.api-key')"
      :description="t('settings.pages.modules.web-search.serper.api-key-description')"
      :placeholder="t('settings.pages.modules.web-search.serper.api-key-placeholder')"
    />
    <template v-else-if="provider === 'searxng'">
      <FieldInput
        v-model="searxngUrl"
        :label="t('settings.pages.modules.web-search.searxng.url')"
        :description="t('settings.pages.modules.web-search.searxng.url-description')"
        placeholder="http://localhost:8080"
      />
      <FieldCheckbox
        v-model="searxngGoogleOnly"
        :label="t('settings.pages.modules.web-search.searxng.google-only')"
        :description="t('settings.pages.modules.web-search.searxng.google-only-description')"
      />
    </template>
    <FieldInput
      v-else
      v-model="activeApiKey"
      type="password"
      :label="t('settings.pages.modules.web-search.api-key')"
      :description="t('settings.pages.modules.web-search.api-key-description')"
      :placeholder="t('settings.pages.modules.web-search.api-key-placeholder')"
    />

    <Alert
      v-if="configured"
      tone="success"
      :title="t('settings.pages.modules.web-search.configured')"
    />
  </SettingsCard>
</template>
