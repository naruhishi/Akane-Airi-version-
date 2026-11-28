import type { ActionInvocation } from './types'

interface KnownAppDefinition {
  canonical: string
  aliases: string[]
  launchNames?: string[]
  /** The fixed target that `Start-Process` opens on Windows. Model text never reaches the launch command. */
  windowsTarget?: string
}

const knownApps: KnownAppDefinition[] = [
  { canonical: 'Finder', aliases: ['finder'] },
  { canonical: 'Terminal', aliases: ['terminal', 'terminal.app'] },
  { canonical: 'Cursor', aliases: ['cursor'] },
  {
    canonical: 'Visual Studio Code',
    aliases: ['visual studio code', 'visual studio code for mac', 'vs code', 'vscode', 'code'],
    launchNames: ['Visual Studio Code', 'Visual Studio Code for mac'],
  },
  { canonical: 'Google Chrome', aliases: ['google chrome', 'chrome'], windowsTarget: 'chrome.exe' },
  { canonical: 'Electron', aliases: ['electron'] },
  // Windows apps. The aliases include the Spanish names that users type.
  { canonical: 'Notepad', aliases: ['notepad', 'bloc de notas'], windowsTarget: 'notepad.exe' },
  { canonical: 'Calculator', aliases: ['calculator', 'calculadora', 'calc'], windowsTarget: 'calc.exe' },
  { canonical: 'Paint', aliases: ['paint', 'mspaint'], windowsTarget: 'mspaint.exe' },
  { canonical: 'File Explorer', aliases: ['file explorer', 'explorer', 'explorador de archivos', 'explorador'], windowsTarget: 'explorer.exe' },
  { canonical: 'Microsoft Edge', aliases: ['microsoft edge', 'edge', 'msedge'], windowsTarget: 'msedge.exe' },
  { canonical: 'Microsoft Word', aliases: ['microsoft word', 'word', 'winword'], windowsTarget: 'winword.exe' },
  { canonical: 'Microsoft Excel', aliases: ['microsoft excel', 'excel'], windowsTarget: 'excel.exe' },
  { canonical: 'Microsoft PowerPoint', aliases: ['microsoft powerpoint', 'powerpoint'], windowsTarget: 'powerpnt.exe' },
  { canonical: 'Spotify', aliases: ['spotify'], windowsTarget: 'spotify:' },
]

/** The apps that the AUV executor can open on Windows by default. Each one has a fixed launch target. */
export const defaultWindowsOpenableApps = knownApps.filter(app => app.windowsTarget).map(app => app.canonical)

/** The fixed `Start-Process` target of a known Windows app, or `undefined` for another app. */
export function getWindowsLaunchTarget(value: string) {
  return getKnownAppDefinition(value)?.windowsTarget
}

const APP_SUFFIX_RE = /\.app$/u
const WHITESPACE_RE = /\s+/gu

function normalizeAppNameKey(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(APP_SUFFIX_RE, '')
    .replace(WHITESPACE_RE, ' ')
}

function getCanonicalKnownAppName(value: string) {
  const requestedKey = normalizeAppNameKey(value)
  const match = knownApps.find(app => app.aliases.some(alias => normalizeAppNameKey(alias) === requestedKey))
  return match?.canonical
}

function getKnownAppDefinition(value: string) {
  const requestedKey = normalizeAppNameKey(value)
  return knownApps.find((app) => {
    const candidates = [app.canonical, ...app.aliases, ...(app.launchNames ?? [])]
    return candidates.some(candidate => normalizeAppNameKey(candidate) === requestedKey)
  })
}

export function canonicalizeKnownAppName(value: string) {
  return getCanonicalKnownAppName(value) ?? value.trim()
}

export function getKnownAppLaunchNames(value: string) {
  const definition = getKnownAppDefinition(value)
  if (!definition) {
    return [value.trim()]
  }

  return Array.from(new Set([definition.canonical, ...(definition.launchNames ?? []), value.trim()]))
}

export function appNamesMatch(left: string | undefined, right: string | undefined) {
  if (!left || !right) {
    return false
  }

  const leftKey = normalizeAppNameKey(left)
  const rightKey = normalizeAppNameKey(right)
  if (leftKey === rightKey) {
    return true
  }

  const leftCanonical = canonicalizeKnownAppName(left)
  const rightCanonical = canonicalizeKnownAppName(right)
  return normalizeAppNameKey(leftCanonical) === normalizeAppNameKey(rightCanonical)
}

export function resolveConfiguredOpenableApp(requested: string, openableApps: string[]) {
  return openableApps.find(candidate => appNamesMatch(candidate, requested))
}

export function normalizeConfiguredAppAction(action: ActionInvocation, openableApps: string[]): ActionInvocation {
  if (action.kind !== 'open_app' && action.kind !== 'focus_app') {
    return action
  }

  const resolvedApp = resolveConfiguredOpenableApp(action.input.app, openableApps)
  if (!resolvedApp) {
    return action
  }

  return {
    ...action,
    input: {
      ...action.input,
      app: resolvedApp,
    },
  }
}

export function findKnownAppMention(text: string) {
  const normalized = normalizeAppNameKey(text)
  const match = knownApps.find(app => app.aliases.some(alias => normalized.includes(normalizeAppNameKey(alias))))
  return match?.canonical
}
