import type { LocalLlmBackend, LocalLlmCustomModelView, LocalLlmEndpoint, LocalLlmModelOption, LocalLlmState } from '../local-llm'

import { defineEventa, defineInvokeEventa } from '@moeru/eventa'

export const electronLocalLlmGetState = defineInvokeEventa<LocalLlmState>('eventa:invoke:electron:local-llm:get-state')
export const electronLocalLlmListModels = defineInvokeEventa<LocalLlmModelOption[]>('eventa:invoke:electron:local-llm:list-models')
export const electronLocalLlmInstallEngine = defineInvokeEventa<void, LocalLlmBackend>('eventa:invoke:electron:local-llm:install-engine')
export const electronLocalLlmInstallModel = defineInvokeEventa<void, string>('eventa:invoke:electron:local-llm:install-model')
export const electronLocalLlmCancelDownload = defineInvokeEventa<void, string>('eventa:invoke:electron:local-llm:cancel-download')
export const electronLocalLlmRemoveModel = defineInvokeEventa<void, string>('eventa:invoke:electron:local-llm:remove-model')
/** Opens a file dialog in main. Resolves `undefined` when the user cancels. */
export const electronLocalLlmAddCustomModel = defineInvokeEventa<LocalLlmCustomModelView | undefined>('eventa:invoke:electron:local-llm:add-custom-model')
export const electronLocalLlmSetBackend = defineInvokeEventa<void, LocalLlmBackend>('eventa:invoke:electron:local-llm:set-backend')
export const electronLocalLlmSetContextSize = defineInvokeEventa<void, number>('eventa:invoke:electron:local-llm:set-context-size')
export const electronLocalLlmSetReasoning = defineInvokeEventa<void, boolean>('eventa:invoke:electron:local-llm:set-reasoning')
/** Starts llama-server with the model, or switches to it, and resolves its endpoint. */
export const electronLocalLlmConnect = defineInvokeEventa<LocalLlmEndpoint, string>('eventa:invoke:electron:local-llm:connect')
export const electronLocalLlmStop = defineInvokeEventa<void>('eventa:invoke:electron:local-llm:stop')
export const electronLocalLlmStateChanged = defineEventa<LocalLlmState>('eventa:event:electron:local-llm:state-changed')
