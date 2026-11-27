import type { createContext } from '@moeru/eventa/adapters/electron/main'

import type { LocalLlmBackend } from '../../../../shared/local-llm'

import process from 'node:process'

import { join } from 'node:path'

import { useLogg } from '@guiiai/logg'
import { defineInvokeHandler } from '@moeru/eventa'
import { createContext as createWindowContext } from '@moeru/eventa/adapters/electron/main'
import { app, BrowserWindow, dialog, ipcMain, net } from 'electron'

import {
  electronLocalLlmAddCustomModel,
  electronLocalLlmCancelDownload,
  electronLocalLlmConnect,
  electronLocalLlmGetState,
  electronLocalLlmInstallEngine,
  electronLocalLlmInstallModel,
  electronLocalLlmListModels,
  electronLocalLlmRemoveModel,
  electronLocalLlmSetBackend,
  electronLocalLlmSetContextSize,
  electronLocalLlmSetReasoning,
  electronLocalLlmStateChanged,
  electronLocalLlmStop,
} from '../../../../shared/eventa/local-llm'
import { onAppBeforeQuit } from '../../../libs/bootkit/lifecycle'
import { LocalLlmManager } from './manager'

/** The PCI vendor ID of NVIDIA. */
const NVIDIA_VENDOR_ID = 0x10DE

/** Picks CUDA when Chromium reports an NVIDIA GPU. Other GPUs use Vulkan. */
async function detectDefaultBackend(): Promise<LocalLlmBackend | undefined> {
  if (process.platform !== 'win32' && process.platform !== 'linux')
    return undefined
  try {
    const info = await app.getGPUInfo('basic') as { gpuDevice?: Array<{ vendorId?: number }> }
    const nvidia = info.gpuDevice?.some(device => device.vendorId === NVIDIA_VENDOR_ID)
    if (nvidia && process.platform === 'win32')
      return 'cuda'
    return info.gpuDevice?.length ? 'vulkan' : 'cpu'
  }
  catch {
    return undefined
  }
}

/**
 * Exposes the local llama.cpp runtime to the renderers.
 *
 * Triggering workflow:
 *
 * Chat request with the `llama-cpp-local` provider
 *   -> renderer `fetch` of the provider
 *     -> `electronLocalLlmConnect`
 *       -> {@link LocalLlmManager.connect}, which starts or switches llama-server
 */
export function setupLocalLlm(context: ReturnType<typeof createContext>['context']): void {
  const log = useLogg('local-llm').useGlobalConfig()
  const manager = detectDefaultBackend().then(defaultBackend => LocalLlmManager.create({
    directory: join(app.getPath('userData'), 'local-llm'),
    platform: `${process.platform}-${process.arch}`,
    // `net.fetch` uses the proxy settings of the system.
    download: net.fetch as typeof fetch,
    defaultBackend,
  }))

  // NOTICE:
  // An unbound Eventa main context sends only to the sender of an incoming call.
  // Download progress has no call sender, so each open window needs a bound context.
  // Source: @moeru/eventa/adapters/electron/main createContext, and sherpaw-model-assets.ts.
  // Remove when Eventa supports broadcasts from an unbound main context.
  const windowContexts = new WeakMap<BrowserWindow, ReturnType<typeof createWindowContext>>()
  void manager.then(instance => instance.subscribe((state) => {
    for (const window of BrowserWindow.getAllWindows()) {
      let target = windowContexts.get(window)
      if (!target) {
        target = createWindowContext(ipcMain, window, { onlySameWindow: true })
        windowContexts.set(window, target)
      }
      void target.context.emit(electronLocalLlmStateChanged, state).catch(error => log.withError(error).warn('Failed to publish the local model state'))
    }
  })).catch(error => log.withError(error).error('The local model runtime failed to start'))

  // A download failure is in the state. The renderer reads the message there, so the call itself resolves.
  const report = (task: Promise<void>) => task.catch(error => log.withError(error).warn('A local model task failed'))

  defineInvokeHandler(context, electronLocalLlmGetState, async () => (await manager).getState())
  defineInvokeHandler(context, electronLocalLlmListModels, async () => (await manager).listModels())
  defineInvokeHandler(context, electronLocalLlmInstallEngine, async backend => report((await manager).installEngine(backend)))
  defineInvokeHandler(context, electronLocalLlmInstallModel, async id => report((await manager).installModel(id)))
  defineInvokeHandler(context, electronLocalLlmCancelDownload, async key => (await manager).cancelDownload(key))
  defineInvokeHandler(context, electronLocalLlmRemoveModel, async id => (await manager).removeModel(id))
  defineInvokeHandler(context, electronLocalLlmSetBackend, async backend => (await manager).setBackend(backend))
  defineInvokeHandler(context, electronLocalLlmSetContextSize, async size => (await manager).setContextSize(size))
  defineInvokeHandler(context, electronLocalLlmSetReasoning, async enabled => (await manager).setReasoning(enabled))
  defineInvokeHandler(context, electronLocalLlmConnect, async modelId => (await manager).connect(modelId))
  defineInvokeHandler(context, electronLocalLlmStop, async () => (await manager).stop())
  defineInvokeHandler(context, electronLocalLlmAddCustomModel, async (_, options) => {
    const sender = options?.raw.ipcMainEvent.sender
    const window = sender ? BrowserWindow.fromWebContents(sender) : undefined
    const dialogOptions: Electron.OpenDialogOptions = {
      properties: ['openFile'],
      filters: [{ name: 'GGUF', extensions: ['gguf'] }],
    }
    const result = window ? await dialog.showOpenDialog(window, dialogOptions) : await dialog.showOpenDialog(dialogOptions)
    const path = result.filePaths[0]
    if (result.canceled || !path)
      return undefined
    return (await manager).addCustomModel(path)
  })

  // A model can hold gigabytes of GPU memory. Stop the server before the app quits.
  onAppBeforeQuit(async () => {
    await (await manager).dispose()
  })
}
