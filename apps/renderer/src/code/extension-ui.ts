/**
 * Session F — pure projection of the installed-extension contribution registry into
 * the IDE's UI model.
 *
 * Nothing here talks to IPC or React. It answers, from real installed state only:
 *  - which activity-bar containers are visible (enabled + compatible + not hidden),
 *  - which views belong in a container for the current workspace,
 *  - which title/context/command-palette menu items apply,
 *  - which keybindings are safe to honour,
 *  - the honest compatibility status (including activation failure).
 */

import {
  evaluateWhenClause,
  platformKeybinding,
  parseKeybindingChord,
  type ExtensionCommandContribution,
  type ExtensionConfigurationProperty,
  type ExtensionHostStatus,
  type ExtensionMenuItem,
  type ExtensionViewContainer,
  type ExtensionViewContribution,
  type InstalledExtension,
  type ExtensionsState,
  type WhenValue
} from '@openassist/shared-contracts'

export const EXTENSION_TAB_PREFIX = 'ext.'
export const PINNED_VIEWS_STORAGE_KEY = 'sxclaw.code.pinnedViews.v1'

export interface ContributedView {
  readonly view: ExtensionViewContribution
  readonly iconPath: string | null
}

export interface ContributedContainer {
  /** Sidebar tab id, unique across extensions: `ext.<publisher.name>.<container>`. */
  readonly tabId: string
  readonly key: string
  readonly extension: InstalledExtension
  readonly container: ExtensionViewContainer
  readonly views: readonly ContributedView[]
  readonly pinned: boolean
}

export interface WhenContext extends Readonly<Record<string, WhenValue>> {
  readonly view?: string | null
  readonly viewItem?: string | null
  readonly workspaceFolderCount: number
  readonly resourceExtname: string | null
  readonly resourceLangId: string | null
  readonly editorFocus: boolean
  readonly workspaceName: string | null
}

export function whenContext(input: Partial<WhenContext> = {}): WhenContext {
  return {
    view: input.view ?? null,
    viewItem: input.viewItem ?? null,
    workspaceFolderCount: input.workspaceFolderCount ?? 0,
    resourceExtname: input.resourceExtname ?? null,
    resourceLangId: input.resourceLangId ?? null,
    editorFocus: input.editorFocus ?? false,
    workspaceName: input.workspaceName ?? null
  }
}

export function containerKey(extensionId: string, containerId: string): string {
  return `${extensionId}.${containerId}`
}

export function viewKey(extensionId: string, viewId: string): string {
  return `${extensionId}::${viewId}`
}

export function extensionTabId(extensionId: string, containerId: string): string {
  return `${EXTENSION_TAB_PREFIX}${containerKey(extensionId, containerId)}`
}

export function parsePinnedViewKeys(raw: unknown): readonly string[] {
  let value = raw
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw) as unknown
    } catch {
      return []
    }
  }
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0 && entry.length <= 200))].slice(0, 200)
}

export function togglePinnedView(keys: readonly string[], key: string): readonly string[] {
  const set = new Set(keys)
  if (set.has(key)) set.delete(key)
  else set.add(key)
  return [...set]
}

/** Enabled extensions only: a disabled package contributes nothing, by contract. */
export function activeExtensions(state: ExtensionsState | null): readonly InstalledExtension[] {
  return (state?.installed ?? []).filter((extension) => extension.enabled)
}

/**
 * Every renderable container, pinned first, then by extension display name and title.
 * Duplicate tab ids are impossible because the extension id is part of the key.
 */
export function contributedContainers(
  state: ExtensionsState | null,
  pinned: readonly string[]
): readonly ContributedContainer[] {
  const pinnedSet = new Set(pinned)
  const containers: ContributedContainer[] = []
  for (const extension of activeExtensions(state)) {
    for (const container of extension.contributions.viewsContainers) {
      const tabId = extensionTabId(extension.id, container.id)
      const key = containerKey(extension.id, container.id)
      containers.push({
        tabId,
        key,
        extension,
        container,
        views: extension.contributions.views
          .filter((view) => view.containerId === container.id)
          .map((view) => ({ view, iconPath: view.icon })),
        pinned: pinnedSet.has(key) || pinnedSet.has(tabId)
      })
    }
  }
  containers.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
    const nameA = a.extension.displayName ?? a.extension.id
    const nameB = b.extension.displayName ?? b.extension.id
    return nameA.localeCompare(nameB) || a.container.title.localeCompare(b.container.title)
  })
  return containers
}

export function visibleViews(container: ContributedContainer, context: WhenContext): readonly ContributedView[] {
  return container.views.filter((entry) => evaluateWhenClause(entry.view.when, whenContext({ ...context, view: entry.view.id })))
}

export function viewMenuItems(
  container: ContributedContainer,
  viewId: string,
  location: 'viewTitle' | 'viewItemContext',
  context: WhenContext,
  viewItem?: string | null
): readonly ExtensionMenuItem[] {
  const commands = new Map(container.extension.contributions.commands.map((command) => [command.id, command]))
  return container.extension.contributions.menus[location].filter((item) => {
    if (!commands.has(item.command)) return false
    return evaluateWhenClause(item.when, whenContext({ ...context, view: viewId, viewItem: viewItem ?? null }))
  })
}

export interface PaletteCommand {
  readonly extension: InstalledExtension
  readonly command: ExtensionCommandContribution
  readonly category: string
  readonly keybinding: string | null
}

/** Commands discoverable in the palette, honouring their commandPalette `when`. */
export function paletteExtensionCommands(state: ExtensionsState | null, context: WhenContext): readonly PaletteCommand[] {
  const out: PaletteCommand[] = []
  for (const extension of activeExtensions(state)) {
    const commands = new Map(extension.contributions.commands.map((command) => [command.id, command]))
    const palette = extension.contributions.menus.commandPalette
    const allowed = new Set<string>()
    for (const item of palette) {
      if (commands.has(item.command) && evaluateWhenClause(item.when, whenContext(context))) allowed.add(item.command)
    }
    // A package with no commandPalette entries still exposes its commands: the palette
    // is the discoverability surface the directive asks for. A `when` that excludes
    // the command keeps it out when explicitly declared.
    const explicitlyHidden = new Set(
      palette.filter((item) => item.when !== null).map((item) => item.command)
    )
    for (const command of extension.contributions.commands) {
      if (palette.length > 0 && explicitlyHidden.has(command.id) && !allowed.has(command.id)) continue
      const binding = extension.contributions.keybindings.find((entry) => entry.command === command.id)
      out.push({
        extension,
        command,
        category: command.category ?? `Extension: ${extension.displayName ?? extension.id}`,
        keybinding: binding === undefined ? null : binding.key
      })
    }
  }
  return out
}

export function extensionStatus(
  extension: InstalledExtension,
  host: ExtensionHostStatus | null | undefined
): InstalledExtension['status'] {
  if (!extension.enabled) return 'disabled'
  if (host !== null && host !== undefined && host.extensionId === extension.id && host.state === 'failed') return 'activation-failed'
  return extension.status
}

export interface SafeKeybinding {
  readonly extensionId: string
  readonly command: string
  readonly chord: string
  readonly mac: string | null
  readonly when: string | null
  readonly display: string
}

// Built-in CODE shortcuts. An extension may not shadow them; the renderer skips the
// binding rather than turning an IDE standard into a surprise.
const RESERVED_CHORDS = new Set([
  'ctrl+shift+p',
  'ctrl+shift+c',
  'ctrl+,',
  'ctrl+`',
  'ctrl+alt+b',
  'ctrl+s',
  'ctrl+w',
  'f5',
  'shift+f5',
  'f9',
  'f10',
  'f11',
  'shift+f11'
])

const normalizeChordForReservation = (raw: string): string =>
  raw.toLowerCase().split('+').map((part) => (part === 'control' ? 'ctrl' : part === 'cmd' ? 'meta' : part === 'option' ? 'alt' : part)).join('+')

export function safeKeybindings(state: ExtensionsState | null, isMac: boolean): readonly SafeKeybinding[] {
  const seen = new Set<string>()
  const out: SafeKeybinding[] = []
  for (const extension of activeExtensions(state)) {
    for (const binding of extension.contributions.keybindings) {
      const source = platformKeybinding(binding.key, binding.mac, isMac)
      const chord = parseKeybindingChord(source)
      if (chord === null) continue
      const canonical = normalizeChordForReservation(source)
      if (RESERVED_CHORDS.has(canonical) || seen.has(canonical)) continue
      // The command must exist in the package's own registry; a dangling binding
      // would otherwise let a manifest claim another extension's command.
      if (!extension.contributions.commands.some((command) => command.id === binding.command)) continue
      seen.add(canonical)
      out.push({
        extensionId: extension.id,
        command: binding.command,
        chord: source,
        mac: binding.mac,
        when: binding.when,
        display: chord.key.length === 1 ? chord.key.toUpperCase() : chord.key
      })
    }
  }
  return out
}

export function configurationProperties(extension: InstalledExtension): readonly ExtensionConfigurationProperty[] {
  return extension.contributions.configuration
}

/** A copy of a declared property's constraints for UI validation before IPC. */
export function validateConfigurationValue(
  property: ExtensionConfigurationProperty,
  value: string | number | boolean | null
): string | null {
  if (property.type === 'boolean') return typeof value === 'boolean' ? null : 'expected a boolean'
  if (property.type === 'string') return typeof value === 'string' ? null : 'expected text'
  if (property.type === 'enum') return typeof value === 'string' && property.enum.includes(value) ? null : 'choose one of the listed values'
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'expected a number'
  if (property.type === 'integer' && !Number.isInteger(value)) return 'expected a whole number'
  if (property.minimum !== null && value < property.minimum) return `minimum is ${property.minimum}`
  if (property.maximum !== null && value > property.maximum) return `maximum is ${property.maximum}`
  return null
}

export function findContainerByTab(
  containers: readonly ContributedContainer[],
  tabId: string | null
): ContributedContainer | null {
  if (tabId === null) return null
  return containers.find((container) => container.tabId === tabId) ?? null
}
