<script setup lang="ts">
import type { LocalLlmBackend, LocalLlmDownload, LocalLlmState } from '../../../../../shared/local-llm'

import { errorMessageFrom } from '@moeru/std'
import { useElectronEventaContext, useElectronEventaInvoke } from '@proj-airi/electron-vueuse'
import { ProviderSettingsContainer, ProviderSettingsLayout } from '@proj-airi/stage-ui/components'
import { LLAMA_CPP_LOCAL_PROVIDER_ID } from '@proj-airi/stage-ui/libs/providers/providers/llama-cpp-local'
import { useConsciousnessStore } from '@proj-airi/stage-ui/stores/modules/consciousness'
import { useProviderStore } from '@proj-airi/stage-ui/stores/providers/provider'
import { Alert, Button, Checkbox, Progress, Select, SelectTab, Skeleton } from '@proj-airi/ui'
import { storeToRefs } from 'pinia'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import {
  electronLocalLlmAddCustomModel,
  electronLocalLlmCancelDownload,
  electronLocalLlmConnect,
  electronLocalLlmGetState,
  electronLocalLlmInstallEngine,
  electronLocalLlmInstallModel,
  electronLocalLlmRemoveModel,
  electronLocalLlmSetBackend,
  electronLocalLlmSetContextSize,
  electronLocalLlmSetReasoning,
  electronLocalLlmStateChanged,
  electronLocalLlmStop,
} from '../../../../../shared/eventa/local-llm'

const { t } = useI18n()
const router = useRouter()
const context = useElectronEventaContext()
const providersStore = useProviderStore()
const { activeProvider, activeModel } = storeToRefs(useConsciousnessStore())
const consciousnessStore = useConsciousnessStore()

const getState = useElectronEventaInvoke(electronLocalLlmGetState)
const installEngine = useElectronEventaInvoke(electronLocalLlmInstallEngine)
const installModel = useElectronEventaInvoke(electronLocalLlmInstallModel)
const cancelDownload = useElectronEventaInvoke(electronLocalLlmCancelDownload)
const removeModel = useElectronEventaInvoke(electronLocalLlmRemoveModel)
const addCustomModel = useElectronEventaInvoke(electronLocalLlmAddCustomModel)
const setBackend = useElectronEventaInvoke(electronLocalLlmSetBackend)
const setContextSize = useElectronEventaInvoke(electronLocalLlmSetContextSize)
const setReasoning = useElectronEventaInvoke(electronLocalLlmSetReasoning)
const connect = useElectronEventaInvoke(electronLocalLlmConnect)
const stop = useElectronEventaInvoke(electronLocalLlmStop)

const state = ref<LocalLlmState>()
const loadError = ref<string>()
const actionError = ref<string>()
let stopListening: (() => void) | undefined

const providerName = computed(() => t('settings.pages.providers.provider.llama-cpp-local.title'))
const contextOptions = [8192, 16384, 32768, 65536].map(value => ({ label: value.toLocaleString(), value }))
const backendOptions = computed(() => (state.value?.backends ?? []).map(backend => ({
  label: t(`settings.pages.providers.provider.llama-cpp-local.engine.backend.${backend}`),
  value: backend,
})))
const selectedEngine = computed(() => state.value?.engines.find(engine => engine.backend === state.value?.backend))
const usableCustomModels = computed(() => state.value?.custom ?? [])
const modelNames = computed(() => new Map([
  ...(state.value?.catalog ?? []).map(model => [model.id, model.name] as const),
  ...(state.value?.custom ?? []).map(model => [model.id, model.name] as const),
]))

const status = computed(() => {
  const server = state.value?.server
  if (!server || server.status === 'stopped')
    return { tone: 'info' as const, text: t('settings.pages.providers.provider.llama-cpp-local.status.stopped') }
  const model = modelNames.value.get(server.modelId) ?? server.modelId
  if (server.status === 'starting')
    return { tone: 'info' as const, text: t('settings.pages.providers.provider.llama-cpp-local.status.starting', { model }) }
  if (server.status === 'ready')
    return { tone: 'success' as const, text: t('settings.pages.providers.provider.llama-cpp-local.status.ready', { model }) }
  return { tone: 'danger' as const, text: t('settings.pages.providers.provider.llama-cpp-local.status.error', { model }), detail: server.message }
})

const backend = computed<LocalLlmBackend>({
  get: () => state.value?.backend ?? 'cpu',
  set: value => void run(() => setBackend(value)),
})

const contextSize = computed<number>({
  get: () => state.value?.contextSize ?? 16384,
  set: value => void run(() => setContextSize(value)),
})

const reasoning = computed<boolean>({
  get: () => state.value?.reasoning ?? false,
  set: value => void run(() => setReasoning(value)),
})

function downloadOf(key: string): LocalLlmDownload | undefined {
  return state.value?.downloads.find(download => download.key === key)
}

function percent(download: LocalLlmDownload): number {
  return download.total > 0 ? Math.min(100, Math.round(download.loaded / download.total * 100)) : 0
}

function formatGigabytes(bytes: number): string {
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`
}

/** Model IDs can hold dots, and i18n keys cannot. */
function descriptionOf(id: string, fallback: string): string {
  const key = `settings.pages.providers.provider.llama-cpp-local.models.${id.replaceAll('.', '-')}`
  const translated = t(key)
  return translated === key ? fallback : translated
}

function isInUse(id: string): boolean {
  return activeProvider.value === LLAMA_CPP_LOCAL_PROVIDER_ID && activeModel.value === id
}

async function run(task: () => Promise<unknown>) {
  actionError.value = undefined
  try {
    await task()
  }
  catch (error) {
    actionError.value = errorMessageFrom(error) ?? 'Unknown error'
  }
}

/** Selects the model for the chat and loads it now, so the first message does not wait for the load. */
async function useModel(id: string) {
  await run(async () => {
    await providersStore.initializeProvider(LLAMA_CPP_LOCAL_PROVIDER_ID)
    await providersStore.forceProviderConfigured(LLAMA_CPP_LOCAL_PROVIDER_ID)
    // The store clears the model when the provider changes, so the provider goes first.
    activeProvider.value = LLAMA_CPP_LOCAL_PROVIDER_ID
    activeModel.value = id
    await connect(id)
  })
}

async function load() {
  loadError.value = undefined
  try {
    state.value = await getState()
  }
  catch (error) {
    loadError.value = errorMessageFrom(error) ?? 'Unknown error'
  }
}

// A new download or a removal changes the models that the chat can pick.
watch(() => [...(state.value?.catalog ?? []).filter(model => model.installed).map(model => model.id), ...usableCustomModels.value.map(model => model.id)].join(','), (models, previous) => {
  if (previous !== undefined && models !== previous)
    void consciousnessStore.loadModelsForProvider(LLAMA_CPP_LOCAL_PROVIDER_ID)
})

onMounted(() => {
  stopListening = context.value.on(electronLocalLlmStateChanged, (event) => {
    if (event.body)
      state.value = event.body
  })
  void load()
})

onUnmounted(() => stopListening?.())
</script>

<template>
  <ProviderSettingsLayout
    :provider-name="providerName"
    provider-icon="i-solar:cpu-bolt-bold-duotone"
    :on-back="() => router.back()"
  >
    <ProviderSettingsContainer>
      <Alert v-if="loadError" tone="danger" :title="loadError">
        <template #actions>
          <Button size="sm" variant="secondary" @click="load">
            {{ t('settings.pages.providers.provider.llama-cpp-local.actions.retry') }}
          </Button>
        </template>
      </Alert>

      <div v-else-if="!state" :class="['flex flex-col gap-3']">
        <Skeleton :class="['h-12 w-full rounded-xl']" />
        <Skeleton :class="['h-24 w-full rounded-xl']" />
        <Skeleton :class="['h-40 w-full rounded-xl']" />
      </div>

      <Alert v-else-if="!state.supported" tone="warning" :title="t('settings.pages.providers.provider.llama-cpp-local.unsupported')" />

      <template v-else>
        <Alert :tone="status.tone" :title="status.text">
          <span v-if="status.detail" :class="['whitespace-pre-wrap font-mono text-xs']">{{ status.detail }}</span>
          <template v-if="state.server.status === 'ready'" #actions>
            <Button size="sm" variant="secondary" @click="run(stop)">
              {{ t('settings.pages.providers.provider.llama-cpp-local.actions.unload') }}
            </Button>
          </template>
        </Alert>

        <Alert v-if="actionError" tone="danger" :title="actionError" />

        <section :class="['flex flex-col gap-3']">
          <div>
            <h2 :class="['text-lg font-medium']">
              {{ t('settings.pages.providers.provider.llama-cpp-local.engine.title') }}
            </h2>
            <p :class="['text-sm text-neutral-500 dark:text-neutral-400']">
              {{ t('settings.pages.providers.provider.llama-cpp-local.engine.description') }}
            </p>
          </div>
          <SelectTab v-if="backendOptions.length > 1" v-model="backend" :options="backendOptions" />
          <div v-if="selectedEngine" :class="['flex items-center justify-between gap-3 rounded-xl bg-neutral-50 p-3 dark:bg-neutral-800/50']">
            <span :class="['text-sm']">
              {{ t(`settings.pages.providers.provider.llama-cpp-local.engine.backend.${selectedEngine.backend}`) }}
              · {{ formatGigabytes(selectedEngine.sizeBytes) }}
            </span>
            <span v-if="selectedEngine.installed" :class="['text-sm text-primary-600 dark:text-primary-400']">
              {{ t('settings.pages.providers.provider.llama-cpp-local.engine.installed') }}
            </span>
            <template v-else-if="downloadOf(`engine:${selectedEngine.backend}`)?.error === undefined && downloadOf(`engine:${selectedEngine.backend}`)">
              <Progress :class="['max-w-48 flex-1']" :progress="percent(downloadOf(`engine:${selectedEngine.backend}`)!)" />
              <Button size="sm" variant="secondary" @click="run(() => cancelDownload(`engine:${selectedEngine!.backend}`))">
                {{ t('settings.pages.providers.provider.llama-cpp-local.actions.cancel') }}
              </Button>
            </template>
            <Button v-else size="sm" variant="primary" @click="run(() => installEngine(selectedEngine!.backend))">
              {{ t('settings.pages.providers.provider.llama-cpp-local.engine.install') }}
            </Button>
          </div>
          <p v-if="selectedEngine && downloadOf(`engine:${selectedEngine.backend}`)?.error" :class="['text-sm text-red-600 dark:text-red-400']">
            {{ downloadOf(`engine:${selectedEngine.backend}`)?.error }}
          </p>
        </section>

        <section :class="['flex flex-col gap-2']">
          <h2 :class="['text-lg font-medium']">
            {{ t('settings.pages.providers.provider.llama-cpp-local.context.label') }}
          </h2>
          <p :class="['text-sm text-neutral-500 dark:text-neutral-400']">
            {{ t('settings.pages.providers.provider.llama-cpp-local.context.description') }}
          </p>
          <Select v-model="contextSize" :options="contextOptions" :class="['max-w-48']" />
        </section>

        <section :class="['flex items-start justify-between gap-4']">
          <div>
            <h2 :class="['text-lg font-medium']">
              {{ t('settings.pages.providers.provider.llama-cpp-local.reasoning.label') }}
            </h2>
            <p :class="['text-sm text-neutral-500 dark:text-neutral-400']">
              {{ t('settings.pages.providers.provider.llama-cpp-local.reasoning.description') }}
            </p>
          </div>
          <Checkbox v-model="reasoning" />
        </section>

        <section :class="['flex flex-col gap-3']">
          <div>
            <h2 :class="['text-lg font-medium']">
              {{ t('settings.pages.providers.provider.llama-cpp-local.catalog.title') }}
            </h2>
            <p :class="['text-sm text-neutral-500 dark:text-neutral-400']">
              {{ t('settings.pages.providers.provider.llama-cpp-local.catalog.description') }}
            </p>
          </div>
          <div
            v-for="model in state.catalog"
            :key="model.id"
            :class="['flex flex-col gap-2 rounded-xl bg-neutral-50 p-3 dark:bg-neutral-800/50']"
          >
            <div :class="['flex items-start justify-between gap-3']">
              <div :class="['min-w-0']">
                <div :class="['flex items-center gap-2 font-medium']">
                  {{ model.name }}
                  <span
                    v-if="model.vision"
                    :class="['rounded-md bg-primary-100 px-1.5 py-0.5 text-xs text-primary-700 dark:bg-primary-900/40 dark:text-primary-300']"
                  >
                    {{ t('settings.pages.providers.provider.llama-cpp-local.catalog.vision') }}
                  </span>
                </div>
                <div :class="['text-xs text-neutral-500 dark:text-neutral-400']">
                  {{ formatGigabytes(model.sizeBytes) }} · {{ model.license }} ·
                  {{ t('settings.pages.providers.provider.llama-cpp-local.catalog.memory', { ram: model.ramGiB, vram: model.vramGiB }) }}
                </div>
              </div>
              <div :class="['flex shrink-0 items-center gap-2']">
                <template v-if="model.installed">
                  <Button
                    size="sm"
                    :variant="isInUse(model.id) ? 'secondary' : 'primary'"
                    :disabled="isInUse(model.id)"
                    :loading="state.server.status === 'starting' && state.server.modelId === model.id"
                    @click="useModel(model.id)"
                  >
                    {{ isInUse(model.id) ? t('settings.pages.providers.provider.llama-cpp-local.actions.in-use') : t('settings.pages.providers.provider.llama-cpp-local.actions.use') }}
                  </Button>
                  <Button size="sm" variant="secondary" @click="run(() => removeModel(model.id))">
                    {{ t('settings.pages.providers.provider.llama-cpp-local.actions.remove') }}
                  </Button>
                </template>
                <Button
                  v-else-if="downloadOf(`model:${model.id}`) && downloadOf(`model:${model.id}`)?.error === undefined"
                  size="sm"
                  variant="secondary"
                  @click="run(() => cancelDownload(`model:${model.id}`))"
                >
                  {{ t('settings.pages.providers.provider.llama-cpp-local.actions.cancel') }}
                </Button>
                <Button v-else size="sm" variant="primary" @click="run(() => installModel(model.id))">
                  {{ downloadOf(`model:${model.id}`)?.error ? t('settings.pages.providers.provider.llama-cpp-local.actions.retry') : t('settings.pages.providers.provider.llama-cpp-local.actions.download') }}
                </Button>
              </div>
            </div>
            <p :class="['text-sm text-neutral-600 dark:text-neutral-300']">
              {{ descriptionOf(model.id, model.description) }}
            </p>
            <Progress
              v-if="!model.installed && downloadOf(`model:${model.id}`) && downloadOf(`model:${model.id}`)?.error === undefined"
              :progress="percent(downloadOf(`model:${model.id}`)!)"
            />
            <p v-if="downloadOf(`model:${model.id}`)?.error" :class="['text-sm text-red-600 dark:text-red-400']">
              {{ downloadOf(`model:${model.id}`)?.error }}
            </p>
          </div>
        </section>

        <section :class="['flex flex-col gap-3']">
          <div :class="['flex items-start justify-between gap-3']">
            <div>
              <h2 :class="['text-lg font-medium']">
                {{ t('settings.pages.providers.provider.llama-cpp-local.custom.title') }}
              </h2>
              <p :class="['text-sm text-neutral-500 dark:text-neutral-400']">
                {{ t('settings.pages.providers.provider.llama-cpp-local.custom.description') }}
              </p>
            </div>
            <Button size="sm" variant="secondary" icon="i-solar:add-circle-bold-duotone" @click="run(addCustomModel)">
              {{ t('settings.pages.providers.provider.llama-cpp-local.custom.add') }}
            </Button>
          </div>
          <div
            v-for="model in usableCustomModels"
            :key="model.id"
            :class="['flex items-center justify-between gap-3 rounded-xl bg-neutral-50 p-3 dark:bg-neutral-800/50']"
          >
            <div :class="['min-w-0']">
              <div :class="['truncate font-medium']">
                {{ model.name }}
              </div>
              <div :class="['truncate text-xs', model.missing ? 'text-red-600 dark:text-red-400' : 'text-neutral-500 dark:text-neutral-400']">
                {{ model.missing ? t('settings.pages.providers.provider.llama-cpp-local.custom.missing') : model.path }}
              </div>
            </div>
            <div :class="['flex shrink-0 items-center gap-2']">
              <Button
                v-if="!model.missing"
                size="sm"
                :variant="isInUse(model.id) ? 'secondary' : 'primary'"
                :disabled="isInUse(model.id)"
                :loading="state.server.status === 'starting' && state.server.modelId === model.id"
                @click="useModel(model.id)"
              >
                {{ isInUse(model.id) ? t('settings.pages.providers.provider.llama-cpp-local.actions.in-use') : t('settings.pages.providers.provider.llama-cpp-local.actions.use') }}
              </Button>
              <Button size="sm" variant="secondary" @click="run(() => removeModel(model.id))">
                {{ t('settings.pages.providers.provider.llama-cpp-local.actions.remove') }}
              </Button>
            </div>
          </div>
        </section>
      </template>
    </ProviderSettingsContainer>
  </ProviderSettingsLayout>
</template>

<route lang="yaml">
meta:
  layout: settings
  stageTransition:
    name: slide
</route>
