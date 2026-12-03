/**
 * Session F — validated contribution registry.
 *
 * The manifest is untrusted input. Every contribution is shape-checked, bounded, and
 * resolved against the extracted package before the renderer ever sees it:
 *  - ids and titles are bounded; duplicates are dropped;
 *  - container/view icons must be real image files INSIDE the package;
 *  - configuration keys must live under the extension's own namespace;
 *  - keybindings must be parseable chords belonging to a command this package declares;
 *  - `when` clauses are parsed by the restricted evaluator (invalid clauses stay invalid
 *    and therefore hide their UI).
 *
 * Anything outside the supported subset is returned in `unsupported` and shown to the
 * user. Nothing here executes extension code.
 */

import { statSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import {
  isValidWhenClause,
  parseKeybindingChord,
  type ExtensionCommandContribution,
  type ExtensionConfigurationProperty,
  type ExtensionContributions,
  type ExtensionKeybinding,
  type ExtensionMenuItem,
  type ExtensionViewContainer,
  type ExtensionViewContribution
} from '@openassist/shared-contracts'

const MAX_ICON_BYTES = 256 * 1024
const ICON_EXTENSIONS: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp'
}

const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/u
const KEYBINDING_MODIFIER_ORDER = ['ctrl', 'alt', 'shift', 'meta'] as const

export interface ContributionParseInput {
  readonly extensionId: string
  readonly publisher: string
  readonly name: string
  readonly packageDir: string
  readonly contributes: Record<string, unknown>
  readonly activationEvents: unknown
  readonly engines: unknown
}

export interface ParsedContributions {
  readonly contributions: ExtensionContributions
  /** Declared contribution kinds/keys this build does not activate. */
  readonly unsupported: string[]
  /** Human-readable audit lines (not all are failures). */
  readonly notes: string[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const text = (value: unknown, max: number): string | null =>
  typeof value === 'string' ? value.trim().slice(0, max) || null : null

const safeWithin = (root: string, candidate: string): string | null => {
  const resolvedRoot = resolve(root)
  const resolved = resolve(resolvedRoot, candidate)
  return resolved === resolvedRoot || resolved.startsWith(`${resolvedRoot}${sep}`) ? resolved : null
}

/** A package-relative image path that really exists, is bounded, and stays inside. */
export function resolvePackageIcon(
  packageDir: string,
  value: unknown,
  notes: string[]
): string | null {
  const raw = text(value, 300)
  if (raw === null) return null
  const normalized = raw.replace(/\\/gu, '/').replace(/^\.\//u, '')
  if (normalized.startsWith('/') || /^[A-Za-z]:/u.test(normalized) || normalized.split('/').includes('..')) {
    notes.push(`Icon ${normalized} is not a package-relative path and was skipped.`)
    return null
  }
  const resolved = safeWithin(packageDir, normalized)
  if (resolved === null) {
    notes.push(`Icon ${normalized} leaves the extension directory and was skipped.`)
    return null
  }
  try {
    const info = statSync(resolved)
    if (!info.isFile() || info.size === 0 || info.size > MAX_ICON_BYTES) {
      notes.push(`Icon ${normalized} is missing, empty or larger than 256 KB.`)
      return null
    }
    const dot = normalized.lastIndexOf('.')
    const mime = dot === -1 ? undefined : ICON_EXTENSIONS[normalized.slice(dot).toLowerCase()]
    if (mime === undefined) {
      notes.push(`Icon ${normalized} is not PNG, SVG, JPEG or WebP and was skipped.`)
      return null
    }
    return normalized
  } catch {
    notes.push(`Icon ${normalized} could not be read and was skipped.`)
    return null
  }
}

const parseKeybinding = (entry: unknown): ExtensionKeybinding | null => {
  if (!isRecord(entry) || typeof entry['command'] !== 'string' || !ID.test(entry['command'])) return null
  if (typeof entry['key'] !== 'string') return null
  const parsed = parseKeybindingChord(entry['key'])
  if (parsed === null) return null
  const normalize = (chord: NonNullable<ReturnType<typeof parseKeybindingChord>>): string => {
    const parts: string[] = []
    for (const modifier of KEYBINDING_MODIFIER_ORDER) if (chord[modifier]) parts.push(modifier)
    parts.push(chord.key)
    return parts.join('+')
  }
  const macRaw = typeof entry['mac'] === 'string' ? parseKeybindingChord(entry['mac']) : null
  const when = typeof entry['when'] === 'string' ? text(entry['when'], 300) : null
  return {
    command: entry['command'],
    key: normalize(parsed),
    mac: macRaw === null ? null : normalize(macRaw),
    when
  }
}

const configurationTypeOf = (
  raw: Record<string, unknown>
): ExtensionConfigurationProperty['type'] | null => {
  const type = raw['type']
  // VS Code's conventional enum shape is `type: 'string'` plus an `enum` list.
  if ((type === 'string' || type === undefined || type === 'enum') && Array.isArray(raw['enum']) && raw['enum'].length > 0) return 'enum'
  if (type === 'boolean' || type === 'string' || type === 'number' || type === 'integer') return type
  if (type === 'array' || type === 'object') return null
  return type === undefined ? 'string' : null
}

const parseConfigurationProperty = (
  key: string,
  raw: unknown,
  extensionName: string,
  publisher: string,
  notes: string[]
): ExtensionConfigurationProperty | null => {
  if (!isRecord(raw)) return null
  const lower = key.toLowerCase()
  const allowedPrefixes = [`${extensionName.toLowerCase()}.`, `${publisher}.${extensionName}.`.toLowerCase()]
  if (!allowedPrefixes.some((prefix) => lower.startsWith(prefix))) {
    notes.push(`Setting "${key}" is outside this extension's namespace and was skipped.`)
    return null
  }
  if (key.length > 160) return null
  const type = configurationTypeOf(raw)
  if (type === null) {
    notes.push(`Setting "${key}" uses an unsupported type and was skipped.`)
    return null
  }
  const enumValues = type === 'enum'
    ? (Array.isArray(raw['enum']) ? raw['enum'] : [])
        .filter((value): value is string => typeof value === 'string' && value.length > 0 && value.length <= 120)
        .slice(0, 50)
    : []
  if (type === 'enum' && enumValues.length === 0) return null
  const rawDefault = raw['default']
  let defaultValue: string | number | boolean | null
  if (type === 'boolean') {
    if (rawDefault !== undefined && typeof rawDefault !== 'boolean') {
      notes.push(`Setting "${key}" declares a non-boolean default and was skipped.`)
      return null
    }
    defaultValue = typeof rawDefault === 'boolean' ? rawDefault : false
  } else if (type === 'number' || type === 'integer') {
    if (rawDefault !== undefined && (typeof rawDefault !== 'number' || !Number.isFinite(rawDefault))) {
      notes.push(`Setting "${key}" declares a non-numeric default and was skipped.`)
      return null
    }
    defaultValue = typeof rawDefault === 'number'
      ? (type === 'integer' ? Math.trunc(rawDefault) : rawDefault)
      : 0
  } else if (type === 'enum') {
    if (rawDefault !== undefined && (typeof rawDefault !== 'string' || !enumValues.includes(rawDefault))) {
      notes.push(`Setting "${key}" declares a default outside its enum and was skipped.`)
      return null
    }
    defaultValue = typeof rawDefault === 'string' ? rawDefault : enumValues[0] ?? ''
  } else {
    if (rawDefault !== undefined && typeof rawDefault !== 'string') {
      notes.push(`Setting "${key}" declares a non-string default and was skipped.`)
      return null
    }
    defaultValue = typeof rawDefault === 'string' ? rawDefault.slice(0, 4_000) : ''
  }
  const minimum = typeof raw['minimum'] === 'number' && Number.isFinite(raw['minimum']) ? raw['minimum'] : null
  const maximum = typeof raw['maximum'] === 'number' && Number.isFinite(raw['maximum']) ? raw['maximum'] : null
  if (typeof defaultValue === 'number') {
    if (minimum !== null && defaultValue < minimum) defaultValue = minimum
    if (maximum !== null && defaultValue > maximum) defaultValue = maximum
  }
  const scopeRaw = raw['scope']
  const scope = scopeRaw === 'resource' ? 'resource' : 'window'
  if (scopeRaw !== undefined && scopeRaw !== 'window' && scopeRaw !== 'resource') {
    notes.push(`Setting "${key}" declares an unsupported scope; it is treated as window-scoped.`)
  }
  return {
    key,
    title: text(raw['title'], 120),
    description: text(raw['description'] ?? raw['markdownDescription'], 500),
    type,
    default: defaultValue,
    enum: enumValues,
    scope,
    minimum,
    maximum
  }
}

const unsupportedKey = (kind: string, detail: string): string =>
  `${kind}.${detail}`.slice(0, 80)

export function parseContributions(input: ContributionParseInput): ParsedContributions {
  const notes: string[] = []
  const unsupported = new Set<string>()
  const { packageDir, contributes, extensionId, publisher, name } = input
  const lowerName = name.toLowerCase()
  const lowerPublisher = publisher.toLowerCase()

  const viewsContainers: ExtensionViewContainer[] = []
  const declaredContainerIds = new Set<string>()
  if (contributes['viewsContainers'] !== undefined) {
    if (!isRecord(contributes['viewsContainers'])) {
      unsupported.add('viewsContainers')
    } else {
      for (const [location, rawEntries] of Object.entries(contributes['viewsContainers'])) {
        if (location !== 'activitybar') {
          unsupported.add(unsupportedKey('viewsContainers', location))
          continue
        }
        if (!Array.isArray(rawEntries)) continue
        for (const entry of rawEntries.slice(0, 10)) {
          if (!isRecord(entry)) continue
          const id = text(entry['id'], 80)
          const title = text(entry['title'], 80)
          if (id === null || title === null || !ID.test(id)) {
            notes.push('A view container without a valid id/title was skipped.')
            continue
          }
          if (declaredContainerIds.has(id)) continue
          const iconValue = entry['icon']
          const icon = resolvePackageIcon(
            packageDir,
            typeof iconValue === 'string'
              ? iconValue
              : isRecord(iconValue)
                ? iconValue['dark'] ?? iconValue['light']
                : null,
            notes
          )
          declaredContainerIds.add(id)
          viewsContainers.push({ id, title, icon })
          if (viewsContainers.length >= 10) break
        }
      }
    }
  }

  const views: ExtensionViewContribution[] = []
  const viewIds = new Set<string>()
  if (contributes['views'] !== undefined) {
    if (!isRecord(contributes['views'])) {
      unsupported.add('views')
    } else {
      for (const [containerId, rawEntries] of Object.entries(contributes['views'])) {
        if (!declaredContainerIds.has(containerId)) {
          unsupported.add(unsupportedKey('views', containerId))
          continue
        }
        if (!Array.isArray(rawEntries)) continue
        for (const entry of rawEntries.slice(0, 20)) {
          if (!isRecord(entry)) continue
          const id = text(entry['id'], 120)
          const viewName = text(entry['name'], 80)
          if (id === null || viewName === null || !ID.test(id)) {
            notes.push('A view without a valid id/name was skipped.')
            continue
          }
          const rawType = entry['type']
          if (rawType !== undefined && rawType !== 'tree' && rawType !== 'webview') {
            notes.push(`View "${id}" declares an unsupported type and was skipped.`)
            continue
          }
          if (viewIds.has(id)) continue
          const when = typeof entry['when'] === 'string' ? text(entry['when'], 300) : null
          if (when !== null && !isValidWhenClause(when)) {
            notes.push(`View "${id}" has an invalid when clause; it stays hidden.`)
          }
          const icon = typeof entry['icon'] === 'string' ? resolvePackageIcon(packageDir, entry['icon'], notes) : null
          viewIds.add(id)
          views.push({ id, name: viewName, containerId, type: rawType === 'webview' ? 'webview' : 'tree', when, icon })
          if (views.length >= 50) break
        }
        if (views.length >= 50) break
      }
    }
  }

  const commands: ExtensionCommandContribution[] = []
  const commandIds = new Set<string>()
  if (contributes['commands'] !== undefined) {
    if (Array.isArray(contributes['commands'])) {
      for (const entry of contributes['commands'].slice(0, 200)) {
        if (!isRecord(entry)) continue
        const id = text(entry['command'] ?? entry['id'], 120)
        const title = text(entry['title'], 120)
        if (id === null || title === null || !ID.test(id) || commandIds.has(id)) continue
        commandIds.add(id)
        commands.push({
          id,
          title,
          category: text(entry['category'], 80),
          icon: text(entry['icon'], 300)
        })
      }
    } else {
      unsupported.add('commands')
    }
  }

  const menus: ExtensionContributions['menus'] = { viewTitle: [], viewItemContext: [], commandPalette: [] }
  if (contributes['menus'] !== undefined) {
    if (!isRecord(contributes['menus'])) {
      unsupported.add('menus')
    } else {
      const byLocation: Readonly<Record<string, keyof ExtensionContributions['menus']>> = {
        'view/title': 'viewTitle',
        'view/item/context': 'viewItemContext',
        commandPalette: 'commandPalette'
      }
      for (const [location, rawEntries] of Object.entries(contributes['menus'])) {
        const target = byLocation[location]
        if (target === undefined) {
          unsupported.add(unsupportedKey('menus', location))
          continue
        }
        if (!Array.isArray(rawEntries)) continue
        const limit = target === 'commandPalette' ? 100 : 50
        for (const entry of rawEntries.slice(0, limit)) {
          if (!isRecord(entry)) continue
          const command = text(entry['command'], 120)
          if (command === null || !ID.test(command) || !commandIds.has(command)) {
            notes.push(`Menu item for "${command ?? '?'}" was skipped: the command is not contributed by this package.`)
            continue
          }
          const when = typeof entry['when'] === 'string' ? text(entry['when'], 300) : null
          if (when !== null && !isValidWhenClause(when)) {
            notes.push(`Menu item for "${command}" has an invalid when clause; it stays hidden.`)
          }
          const item: ExtensionMenuItem = { command, when, group: text(entry['group'], 80) }
          menus[target].push(item)
        }
      }
    }
  }

  const configuration: ExtensionConfigurationProperty[] = []
  const addConfiguration = (key: string, raw: unknown): void => {
    if (configuration.some((property) => property.key === key)) return
    const property = parseConfigurationProperty(key, raw, lowerName, lowerPublisher, notes)
    if (property !== null) configuration.push(property)
  }
  if (contributes['configuration'] !== undefined) {
    const raw = contributes['configuration']
    if (isRecord(raw) && isRecord(raw['properties'])) {
      for (const [key, value] of Object.entries(raw['properties']).slice(0, 100)) addConfiguration(key.slice(0, 160), value)
    } else if (Array.isArray(raw)) {
      for (const section of raw.slice(0, 10)) {
        if (!isRecord(section) || !isRecord(section['properties'])) continue
        for (const [key, value] of Object.entries(section['properties']).slice(0, 100)) addConfiguration(key.slice(0, 160), value)
        if (configuration.length >= 100) break
      }
    } else {
      unsupported.add('configuration')
    }
  }

  const keybindings: ExtensionKeybinding[] = []
  if (contributes['keybindings'] !== undefined) {
    if (Array.isArray(contributes['keybindings'])) {
      for (const entry of contributes['keybindings'].slice(0, 50)) {
        const parsed = parseKeybinding(entry)
        if (parsed === null) {
          notes.push('A keybinding with an unparseable chord was skipped.')
          continue
        }
        if (!commandIds.has(parsed.command)) {
          notes.push(`Keybinding for "${parsed.command}" was skipped: the command is not contributed by this package.`)
          continue
        }
        if (keybindings.some((binding) => binding.key === parsed.key)) {
          notes.push(`Duplicate keybinding ${parsed.key} was skipped.`)
          continue
        }
        keybindings.push(parsed)
      }
    } else {
      unsupported.add('keybindings')
    }
  }

  const declaredEvents = Array.isArray(input.activationEvents) ? input.activationEvents : []
  const activationEvents = new Set<string>()
  if (declaredEvents.length > 0) {
    for (const raw of declaredEvents.slice(0, 100)) {
      if (typeof raw !== 'string' || raw.length === 0 || raw.length > 160) continue
      if (raw.startsWith('onView:')) {
        const id = raw.slice('onView:'.length)
        if (viewIds.has(id)) activationEvents.add(raw)
        else notes.push(`Activation event ${raw} was ignored: the view is not contributed.`)
      } else if (raw.startsWith('onCommand:')) {
        const id = raw.slice('onCommand:'.length)
        if (commandIds.has(id)) activationEvents.add(raw)
        else notes.push(`Activation event ${raw} was ignored: the command is not contributed.`)
      } else {
        unsupported.add(unsupportedKey('activationEvents', raw))
        notes.push(`Activation event ${raw} is not supported; this build activates on view or command only.`)
      }
    }
  } else {
    // VS Code 1.74+ derives these events; mirror that rather than leaving the package inert.
    for (const view of views) activationEvents.add(`onView:${view.id}`)
    for (const command of commands) activationEvents.add(`onCommand:${command.id}`)
  }

  const supportedKeys = new Set([
    'languages', 'snippets', 'themes', 'grammars',
    'viewsContainers', 'views', 'commands', 'menus', 'configuration', 'keybindings'
  ])
  for (const key of Object.keys(contributes)) {
    if (!supportedKeys.has(key)) unsupported.add(key.slice(0, 80))
  }
  if (isRecord(input.engines) && typeof input.engines['vscode'] === 'string') {
    notes.push(`Declares engines.vscode ${input.engines['vscode'].slice(0, 40)}; SXCLAW implements a scoped subset, not the full VS Code API.`)
  }

  return {
    contributions: {
      viewsContainers,
      views,
      commands,
      menus,
      configuration,
      keybindings,
      activationEvents: [...activationEvents].slice(0, 100)
    },
    unsupported: [...unsupported].slice(0, 60),
    notes: notes.slice(0, 50)
  }
}

/** Whether the package contributes anything this build can activate. */
export function hasActivatableContributions(contributions: ExtensionContributions, hasCode: boolean): boolean {
  if (hasCode) return true
  return contributions.viewsContainers.length > 0 ||
    contributions.views.length > 0 ||
    contributions.commands.length > 0 ||
    contributions.configuration.length > 0 ||
    contributions.keybindings.length > 0
}
