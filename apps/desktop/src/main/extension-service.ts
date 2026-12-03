/**
 * A25 §25 (Tier 2) — the declarative extension service.
 *
 * What this build actually supports, stated plainly:
 *  - `contributes.languages` (file associations + a sanitized Monaco language
 *    configuration), `contributes.snippets`, `contributes.themes` and TextMate
 *    `contributes.grammars` for the package's own languages are activated.
 *  - Opt-in Tier 1 packages can run the supported command/view/configuration APIs
 *    in the separate host after explicit permission grants. Unsupported contributions
 *    are recorded and the package is marked partial.
 *  - Unmarked `main`/`browser` packages need a full VS Code host and are refused
 *    before installation. Changing this gate alone does not implement their APIs.
 *  - Sources: a local `.vsix` file, or Open VSX (never the Microsoft Marketplace).
 *
 * Archives are extracted by the existing atomic, CRC-verified zip reader
 * (`extractZip`); files live under `<userData>/extensions/<publisher>.<name>-<version>`
 * and the registry row is the durable truth for enable/disable/uninstall.
 */

import { createHash, randomUUID } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { extractZip } from '@openassist/environment'
import type { ExtensionsRepository, ExtensionRecord, ExtensionConfigurationRepository } from '@openassist/database'
import {
  EMPTY_EXTENSION_CONTRIBUTIONS,
  extensionContributionsSchema,
  type ExtensionActivation,
  type ExtensionCompatibility,
  type ExtensionCompatibilityStatus,
  type ExtensionCatalogDetail,
  type ExtensionInstallReview,
  type ExtensionCatalogDetailInput,
  type ExtensionSearchInput,
  type ExtensionConfiguration,
  type ExtensionConfigurationProperty,
  type ExtensionContributions,
  type ExtensionGrammarContribution,
  type ExtensionGrammarSource,
  type ExtensionLanguageContribution,
  type ExtensionSnippet,
  type ExtensionSource,
  type ExtensionTheme,
  type ExtensionUpdateStatus,
  type InstalledExtension,
  type OpenVsxExtension
} from '@openassist/shared-contracts'
import { parseJsonc } from './extension-jsonc'
import { isExtensionPermission, type ExtensionPermission } from './extension-sandbox'
import { hasActivatableContributions, parseContributions } from './extension-contributions'

const MAX_MANIFEST_BYTES = 512 * 1024
const MAX_CONTRIBUTED_FILE_BYTES = 512 * 1024
const MAX_GRAMMAR_BYTES = 8 * 1024 * 1024
const MAX_TIER1_ENTRY_BYTES = 2 * 1024 * 1024
const MAX_ARTIFACT_BYTES = 100 * 1024 * 1024
const SEARCH_LIMIT = 24
const MAX_REVIEWS = 3
const REVIEW_TTL_MS = 10 * 60_000
// Milestone 40 added grammars; Session F adds the contributed UI registry.
const SUPPORTED_CONTRIBUTIONS = new Set([
  'languages', 'snippets', 'themes', 'grammars',
  'viewsContainers', 'views', 'commands', 'menus', 'configuration', 'keybindings'
])

export class ExtensionError extends Error {
  readonly code:
    | 'E-EXT-ARCHIVE'
    | 'E-EXT-MANIFEST'
    | 'E-EXT-VSCODE-API'
    | 'E-EXT-EXISTS'
    | 'E-EXT-UNKNOWN'
    | 'E-EXT-UNSUPPORTED'
    | 'E-EXT-SOURCE'
    | 'E-EXT-NETWORK'
    | 'E-EXT-DOWNLOAD'
    | 'E-EXT-LIMIT'
    | 'E-EXT-PERMISSIONS'
    | 'E-EXT-CONFIG'
    | 'E-EXT-REVIEW'
    | 'E-EXT-REVIEW-REQUIRED'
    | 'E-EXT-UPDATE-REVIEW'
    | 'E-EXT-NO-UPDATE'
    | 'E-EXT-ROLLBACK'

  constructor(code: ExtensionError['code'], message: string) {
    super(message)
    this.name = 'ExtensionError'
    this.code = code
  }
}

interface ExtensionManifest {
  readonly publisher: string
  readonly name: string
  readonly version: string
  readonly displayName: string | null
  readonly description: string | null
  readonly icon: string | null
  readonly contributes: Record<string, unknown>
  /** Package-relative CommonJS entry for Tier 1 (null for declarative packages). */
  readonly main: string | null
  /** Declared `activationEvents`; the registry parses/validates them. */
  readonly activationEvents: readonly unknown[]
  /** Raw `engines` object, audited (never executed). */
  readonly engines: unknown
  /** 1 = opt-in code host, 2 = declarative only. */
  readonly tier: 1 | 2
  /** Permissions the package asks for; none are granted until the user approves them. */
  readonly permissions: readonly ExtensionPermission[]
}

interface StoredContributions {
  readonly activation: ExtensionActivation
  /** Validated contributed UI/config registry (Session F). */
  readonly contributions: ExtensionContributions
  readonly unsupported: readonly string[]
}

/**
 * A recoverable copy of the installed version taken before a staged update.
 * `record.json` is persisted beside `package/`, so rollback remains possible
 * after a renderer/window restart.
 */
interface StagedRollback {
  readonly extensionId: string
  readonly backupDirectory: string
  readonly packageDirectory: string
  readonly previous: ExtensionRecord
}

export interface ExtensionServiceDependencies {
  readonly extensions: ExtensionsRepository
  /** User/workspace overrides for package-declared settings. */
  readonly extensionConfiguration: ExtensionConfigurationRepository
  /** `<userData>/extensions` — the only place extension files are written. */
  readonly extensionsRoot: string
  /** `https://open-vsx.org` in production; overridable for mirrors and tests. */
  readonly registryBaseUrl?: string
  readonly fetchImpl?: typeof fetch
  readonly now?: () => number
  /** Remove extension-owned state and indexed secrets on uninstall. */
  readonly cleanupExtensionData?: (id: string) => Promise<void>
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const idPart = (value: unknown): string | null => {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(trimmed) && trimmed.length <= 120 ? trimmed : null
}

const versionPart = (value: unknown): string | null => {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return /^[A-Za-z0-9][A-Za-z0-9._+-]*$/u.test(trimmed) && trimmed.length <= 40 ? trimmed : null
}

const stringOrNull = (value: unknown, max: number): string | null =>
  typeof value === 'string' && value.length > 0 && value.length <= max ? value : null

/** Resolve a package-relative path and refuse anything that escapes the package. */
const safeWithin = (root: string, candidate: string): string | null => {
  const resolvedRoot = resolve(root)
  const resolved = resolve(resolvedRoot, candidate)
  return resolved === resolvedRoot || resolved.startsWith(`${resolvedRoot}${sep}`) ? resolved : null
}

/** A package-relative grammar path that really is a readable file inside the package. */
const grammarPathWithin = (packageDir: string, value: unknown, notes: string[]): string | null => {
  if (typeof value !== 'string' || value.length === 0 || value.length > 500) return null
  const normalized = value.replace(/\\/gu, '/').replace(/^\.\//u, '')
  if (normalized.startsWith('/') || /^[A-Za-z]:/u.test(normalized)) {
    notes.push(`${normalized} is an absolute path and was skipped.`)
    return null
  }
  const resolved = safeWithin(packageDir, normalized)
  if (resolved === null) {
    notes.push(`${normalized} leaves the extension directory and was skipped.`)
    return null
  }
  try {
    const info = statSync(resolved)
    if (!info.isFile() || info.size > MAX_GRAMMAR_BYTES) {
      notes.push(`${normalized} is not a readable grammar file of a supported size.`)
      return null
    }
  } catch {
    notes.push(`${normalized} could not be read.`)
    return null
  }
  return normalized
}

const sanitizePairList = (value: unknown): Array<[string, string]> | null => {
  if (!Array.isArray(value)) return null
  const pairs: Array<[string, string]> = []
  for (const entry of value.slice(0, 200)) {
    if (Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'string') {
      pairs.push([entry[0], entry[1]])
    } else if (isRecord(entry) && typeof entry['open'] === 'string' && typeof entry['close'] === 'string') {
      pairs.push([entry['open'], entry['close']])
    }
  }
  return pairs.length === 0 ? null : pairs
}

/**
 * Monaco's `LanguageConfiguration` accepts more than this, but each extra key is
 * another shape an untrusted package could get wrong. Only well-understood keys are
 * forwarded, so a malformed extension degrades instead of breaking the editor.
 */
const sanitizeLanguageConfiguration = (value: unknown): Record<string, unknown> | null => {
  if (!isRecord(value)) return null
  const out: Record<string, unknown> = {}
  const comments = value['comments']
  if (isRecord(comments)) {
    const block = comments['blockComment']
    const cleaned = {
      ...(typeof comments['lineComment'] === 'string' ? { lineComment: comments['lineComment'] } : {}),
      ...(Array.isArray(block) && typeof block[0] === 'string' && typeof block[1] === 'string'
        ? { blockComment: [block[0], block[1]] }
        : {})
    }
    if (Object.keys(cleaned).length > 0) out['comments'] = cleaned
  }
  const brackets = sanitizePairList(value['brackets'])
  if (brackets !== null) out['brackets'] = brackets
  const autoClosingPairs = sanitizePairList(value['autoClosingPairs'])
  if (autoClosingPairs !== null) out['autoClosingPairs'] = autoClosingPairs
  const surroundingPairs = sanitizePairList(value['surroundingPairs'])
  if (surroundingPairs !== null) out['surroundingPairs'] = surroundingPairs
  if (typeof value['wordPattern'] === 'string' && value['wordPattern'].length <= 500) {
    out['wordPattern'] = value['wordPattern']
  }
  return Object.keys(out).length === 0 ? null : out
}

const snippetBody = (value: unknown): string[] | null => {
  const lines = typeof value === 'string' ? [value] : Array.isArray(value) ? value.filter((line): line is string => typeof line === 'string') : null
  if (lines === null || lines.length === 0 || lines.length > 200) return null
  return lines.map((line) => line.slice(0, 4_000))
}

const readManifest = async (extractDir: string, allowRuntime = false): Promise<{ manifest: ExtensionManifest; packageDir: string; runtime: boolean }> => {
  const candidates = [join(extractDir, 'extension', 'package.json'), join(extractDir, 'package.json')]
  const packageJson = candidates.find((candidate) => existsSync(candidate))
  if (packageJson === undefined) {
    throw new ExtensionError('E-EXT-MANIFEST', 'The package has no extension/package.json manifest.')
  }
  const info = await stat(packageJson)
  if (info.size > MAX_MANIFEST_BYTES) {
    throw new ExtensionError('E-EXT-MANIFEST', 'The extension manifest is larger than 512 KB.')
  }
  const parsed = parseJsonc(await readFile(packageJson, 'utf8'))
  if (!isRecord(parsed)) {
    throw new ExtensionError('E-EXT-MANIFEST', 'The extension manifest is not valid JSON.')
  }
  const publisher = idPart(parsed['publisher'])
  const name = idPart(parsed['name'])
  const version = versionPart(parsed['version'])
  if (publisher === null || name === null || version === null) {
    throw new ExtensionError('E-EXT-MANIFEST', 'The manifest needs a valid publisher, name and version.')
  }
  const contributes = isRecord(parsed['contributes']) ? parsed['contributes'] : {}
  const sxclaw = isRecord(parsed['sxclaw']) ? parsed['sxclaw'] : {}
  const rawEntry = typeof parsed['main'] === 'string' ? parsed['main'] : typeof parsed['browser'] === 'string' ? parsed['browser'] : null
  // Code extensions are Tier 1 ONLY when the package opts in explicitly. Anything else
  // that ships a main/browser entry expects the VS Code API, which this build does not
  // provide: refuse BEFORE writing anything; the UI states why.
  const tierOne = rawEntry !== null && (sxclaw['tier'] === 1 || sxclaw['tier'] === '1')
  const runtime = rawEntry !== null && !tierOne
  if (runtime && !allowRuntime) {
    throw new ExtensionError(
      'E-EXT-VSCODE-API',
      `${stringOrNull(parsed['displayName'], 120) ?? `${publisher}.${name}`} requires a full VS Code extension host. Choose Extension tools → Install VSIX in this workspace.`
    )
  }
  const declaredPermissions = Array.isArray(sxclaw['permissions'])
    ? [...new Set(sxclaw['permissions'].filter(isExtensionPermission))].slice(0, 20)
    : []
  let main: string | null = null
  if (tierOne && rawEntry !== null) {
    main = grammarPathWithin(dirname(packageJson), rawEntry, [])
    if (main === null) {
      throw new ExtensionError('E-EXT-MANIFEST', 'The Tier 1 entry file is missing, outside the package, or larger than 2 MB.')
    }
    const entryInfo = await stat(safeWithin(dirname(packageJson), main) as string)
    if (entryInfo.size > MAX_TIER1_ENTRY_BYTES) {
      throw new ExtensionError('E-EXT-MANIFEST', 'The Tier 1 entry file is larger than 2 MB.')
    }
  }
  return {
    runtime,
    packageDir: dirname(packageJson),
    manifest: {
      publisher,
      name,
      version,
      displayName: stringOrNull(parsed['displayName'], 120),
      description: stringOrNull(parsed['description'], 500),
      icon: stringOrNull(parsed['icon'], 500),
      contributes,
      main,
      activationEvents: Array.isArray(parsed['activationEvents']) ? parsed['activationEvents'] : [],
      engines: parsed['engines'],
      tier: tierOne ? 1 : 2,
      permissions: declaredPermissions
    }
  }
}

const readContributedJson = async (packageDir: string, relative: unknown, notes: string[]): Promise<unknown | null> => {
  if (typeof relative !== 'string' || relative.length === 0) return null
  const path = safeWithin(packageDir, relative)
  if (path === null) {
    notes.push(`Skipped ${relative}: the path leaves the extension directory.`)
    return null
  }
  try {
    const info = await stat(path)
    if (info.size > MAX_CONTRIBUTED_FILE_BYTES) {
      notes.push(`Skipped ${relative}: the file is larger than 512 KB.`)
      return null
    }
    const parsed = parseJsonc(await readFile(path, 'utf8'))
    if (parsed === null) notes.push(`Skipped ${relative}: the file is not valid JSON/JSONC.`)
    return parsed
  } catch {
    notes.push(`Skipped ${relative}: the file could not be read.`)
    return null
  }
}

const THEME_BASES = new Set(['vs', 'vs-dark', 'hc-black'])
const FONT_STYLES = new Set(['', 'italic', 'bold', 'underline', 'italic bold', 'bold italic'])
const THEME_INCLUDE_DEPTH = 3

const sanitizeColorMap = (value: unknown): Record<string, string> => {
  const out: Record<string, string> = {}
  if (!isRecord(value)) return out
  for (const [key, color] of Object.entries(value).slice(0, 1_000)) {
    if (typeof color === 'string' && key.length > 0 && key.length <= 60 && color.length > 0 && color.length <= 32) {
      out[key] = color
    }
  }
  return out
}

const sanitizeTokenColors = (value: unknown): ExtensionTheme['tokenColors'] => {
  if (!Array.isArray(value)) return []
  const out: ExtensionTheme['tokenColors'] = []
  for (const entry of value.slice(0, 400)) {
    if (!isRecord(entry) || !isRecord(entry['settings'])) continue
    const rawScope = entry['scope']
    const scopes = (Array.isArray(rawScope) ? rawScope : typeof rawScope === 'string' ? [rawScope] : [])
      .filter((scope): scope is string => typeof scope === 'string' && scope.length > 0 && scope.length <= 200)
      .slice(0, 8)
    if (scopes.length === 0) continue
    const settings = entry['settings']
    const foreground = typeof settings['foreground'] === 'string' && settings['foreground'].length <= 32
      ? settings['foreground']
      : null
    const fontStyleRaw = typeof settings['fontStyle'] === 'string' ? settings['fontStyle'] : null
    const fontStyle = fontStyleRaw !== null && FONT_STYLES.has(fontStyleRaw)
      ? (fontStyleRaw as ExtensionTheme['tokenColors'][number]['fontStyle'])
      : null
    if (foreground === null && fontStyle === null) continue
    out.push({ scopes, foreground, fontStyle })
    if (out.length >= 200) break
  }
  return out
}

/** A VS Code theme may `include` a base theme; resolve it inside the package only. */
const readThemeBody = async (
  packageDir: string,
  themePath: string,
  notes: string[]
): Promise<{ colors: Record<string, string>; tokenColors: ExtensionTheme['tokenColors']; type: string } | null> => {
  let currentPath = safeWithin(packageDir, themePath)
  if (currentPath === null) {
    notes.push(`Skipped theme ${themePath}: the path leaves the extension directory.`)
    return null
  }
  let depth = 0
  const visited = new Set<string>()
  // Includes merge parent-first; the including theme's entries win.
  const chain: Array<{ colors: Record<string, string>; tokenColors: ExtensionTheme['tokenColors']; type: string }> = []
  while (currentPath !== null && depth <= THEME_INCLUDE_DEPTH) {
    if (visited.has(currentPath)) break
    visited.add(currentPath)
    try {
      const info = await stat(currentPath)
      if (info.size > MAX_CONTRIBUTED_FILE_BYTES) {
        notes.push('Skipped a theme file larger than 512 KB.')
        break
      }
      const parsed = parseJsonc(await readFile(currentPath, 'utf8'))
      if (!isRecord(parsed)) {
        notes.push('Skipped a theme file that is not valid JSON/JSONC.')
        break
      }
      chain.push({
        colors: sanitizeColorMap(parsed['colors']),
        tokenColors: sanitizeTokenColors(parsed['tokenColors']),
        type: typeof parsed['type'] === 'string' ? parsed['type'] : 'dark'
      })
      const include = typeof parsed['include'] === 'string' ? parsed['include'] : null
      if (include === null) break
      currentPath = safeWithin(packageDir, relative(packageDir, resolve(dirname(currentPath), include)))
      if (currentPath === null) notes.push('Skipped a theme include that leaves the extension directory.')
      depth += 1
    } catch {
      notes.push('Skipped a theme file that could not be read.')
      break
    }
  }
  if (chain.length === 0) return null
  let colors: Record<string, string> = {}
  let tokenColors: ExtensionTheme['tokenColors'] = []
  let type = 'dark'
  for (const part of chain.reverse()) {
    colors = { ...colors, ...part.colors }
    const merged = new Map<string, ExtensionTheme['tokenColors'][number]>()
    for (const rule of [...tokenColors, ...part.tokenColors]) {
      merged.set(rule.scopes.join('|'), rule)
    }
    tokenColors = [...merged.values()]
    type = part.type
  }
  return { colors, tokenColors, type }
}

const buildActivation = async (
  packageDir: string,
  manifest: ExtensionManifest,
  extensionId: string
): Promise<StoredContributions> => {
  const notes: string[] = []
  const languages: ExtensionLanguageContribution[] = []
  const snippets: ExtensionSnippet[] = []
  const themes: ExtensionTheme[] = []
  const grammars: ExtensionGrammarContribution[] = []

  const declaredLanguages = Array.isArray(manifest.contributes['languages']) ? manifest.contributes['languages'] : []
  for (const entry of declaredLanguages.slice(0, 100)) {
    if (!isRecord(entry)) continue
    const id = typeof entry['id'] === 'string' ? entry['id'].trim().toLowerCase() : ''
    if (!/^[a-z0-9][a-z0-9._-]*$/u.test(id) || id.length > 80) continue
    const extensions = Array.isArray(entry['extensions'])
      ? entry['extensions'].filter((ext): ext is string => typeof ext === 'string' && /^\.[A-Za-z0-9._+-]+$/u.test(ext)).slice(0, 40)
      : []
    const aliases = Array.isArray(entry['aliases'])
      ? entry['aliases'].filter((alias): alias is string => typeof alias === 'string' && alias.length > 0 && alias.length <= 80).slice(0, 40)
      : []
    let configuration: Record<string, unknown> | null = null
    if (typeof entry['configuration'] === 'string') {
      configuration = sanitizeLanguageConfiguration(await readContributedJson(packageDir, entry['configuration'], notes))
    } else {
      configuration = sanitizeLanguageConfiguration(entry['configuration'])
    }
    languages.push({ id, extensions, aliases, configuration })
  }

  // TextMate grammars (Milestone 40). Only for languages this package declares, one
  // grammar per language, file verified to be inside the extracted package.
  const declaredGrammars = Array.isArray(manifest.contributes['grammars']) ? manifest.contributes['grammars'] : []
  const declaredLanguageIds = new Set(languages.map((language) => language.id))
  const grammarsByLanguage = new Set<string>()
  for (const entry of declaredGrammars.slice(0, 50)) {
    if (!isRecord(entry)) continue
    const language = typeof entry['language'] === 'string' ? entry['language'].trim().toLowerCase() : ''
    const scopeName = stringOrNull(entry['scopeName'], 200)
    if (scopeName === null || !declaredLanguageIds.has(language)) {
      notes.push('A grammar was skipped: it needs a scopeName and a language the package declares.')
      continue
    }
    if (grammarsByLanguage.has(language)) {
      notes.push(`A second grammar for ${language} was skipped; one grammar per language is activated.`)
      continue
    }
    const path = grammarPathWithin(packageDir, entry['path'], notes)
    if (path === null) continue
    grammars.push({ language, scopeName, path })
    grammarsByLanguage.add(language)
    if (grammars.length >= 20) break
  }

  const declaredSnippets = Array.isArray(manifest.contributes['snippets']) ? manifest.contributes['snippets'] : []
  for (const entry of declaredSnippets.slice(0, 100)) {
    if (!isRecord(entry)) continue
    const language = typeof entry['language'] === 'string' ? entry['language'].trim().toLowerCase() : ''
    if (!/^[a-z0-9][a-z0-9._-]*$/u.test(language)) continue
    const file = await readContributedJson(packageDir, entry['path'], notes)
    if (!isRecord(file)) continue
    for (const [name, raw] of Object.entries(file).slice(0, 500)) {
      if (!isRecord(raw)) continue
      const prefixRaw = raw['prefix']
      const prefixes = (Array.isArray(prefixRaw) ? prefixRaw : typeof prefixRaw === 'string' ? [prefixRaw] : [])
        .filter((prefix): prefix is string => typeof prefix === 'string' && prefix.length > 0 && prefix.length <= 80)
        .slice(0, 20)
      const body = snippetBody(raw['body'])
      if (prefixes.length === 0 || body === null) continue
      snippets.push({
        language,
        name: name.slice(0, 120),
        prefixes,
        body,
        description: stringOrNull(raw['description'], 500)
      })
      if (snippets.length >= 2_000) break
    }
    if (snippets.length >= 2_000) break
  }

  const declaredThemes = Array.isArray(manifest.contributes['themes']) ? manifest.contributes['themes'] : []
  for (const entry of declaredThemes.slice(0, 10)) {
    if (!isRecord(entry) || typeof entry['path'] !== 'string') continue
    const label = typeof entry['label'] === 'string' && entry['label'].length > 0 && entry['label'].length <= 120
      ? entry['label']
      : null
    const body = await readThemeBody(packageDir, entry['path'], notes)
    if (body === null) continue
    const uiTheme = typeof entry['uiTheme'] === 'string' && THEME_BASES.has(entry['uiTheme'])
      ? (entry['uiTheme'] as ExtensionTheme['base'])
      : body.type === 'hc-black'
        ? 'hc-black'
        : body.type === 'light'
          ? 'vs'
          : 'vs-dark'
    const fallbackLabel = entry['path'].split('/').pop()?.slice(0, 120) ?? 'Theme'
    themes.push({
      id: `${extensionId}::${label ?? fallbackLabel}`.slice(0, 200),
      label: label ?? fallbackLabel,
      base: uiTheme,
      colors: body.colors,
      tokenColors: body.tokenColors
    })
    if (themes.length >= 10) break
  }

  const unsupported = Object.keys(manifest.contributes)
    .filter((key) => !SUPPORTED_CONTRIBUTIONS.has(key))
    .slice(0, 60)

  // Session F: the contributed UI/config registry is parsed and validated separately
  // from the language activation payload. Its audit lines join the same notes list.
  const registry = parseContributions({
    extensionId,
    publisher: manifest.publisher,
    name: manifest.name,
    packageDir,
    contributes: manifest.contributes,
    activationEvents: manifest.activationEvents,
    engines: manifest.engines
  })

  // Tree views, menus, commands and keybindings need the Tier 1 host to execute.
  // A declarative-only package cannot back them, so they are audited instead of
  // rendering a container that can never load.
  let contributions = registry.contributions
  const registryUnsupported = [...registry.unsupported]
  if (manifest.tier !== 1) {
    const executable = contributions.viewsContainers.length + contributions.views.length +
      contributions.commands.length + contributions.configuration.length + contributions.keybindings.length +
      contributions.menus.viewTitle.length + contributions.menus.viewItemContext.length + contributions.menus.commandPalette.length
    if (executable > 0) {
      registryUnsupported.push('views/commands/config (need Tier 1 code)')
      notes.push('Contributed views, commands, menus, settings and keybindings need a Tier 1 entry and were not activated.')
      contributions = {
        viewsContainers: [],
        views: [],
        commands: [],
        menus: { viewTitle: [], viewItemContext: [], commandPalette: [] },
        configuration: [],
        keybindings: [],
        activationEvents: []
      }
    }
  }

  return {
    activation: { languages, snippets, themes, grammars, notes: [...notes, ...registry.notes].slice(0, 50) },
    contributions,
    unsupported: [...new Set([...unsupported, ...registryUnsupported])].slice(0, 60)
  }
}

const contributionsFor = (record: ExtensionRecord): StoredContributions => {
  try {
    const parsed = JSON.parse(record.contributionsJson) as unknown
    if (!isRecord(parsed) || !isRecord(parsed['activation'])) throw new Error('invalid')
    const activation = parsed['activation']
    const languages = Array.isArray(activation['languages']) ? (activation['languages'] as ExtensionLanguageContribution[]) : []
    const snippets = Array.isArray(activation['snippets']) ? (activation['snippets'] as ExtensionSnippet[]) : []
    const themes = Array.isArray(activation['themes']) ? (activation['themes'] as ExtensionTheme[]) : []
    const grammars = Array.isArray(activation['grammars']) ? (activation['grammars'] as ExtensionGrammarContribution[]) : []
    const notes = Array.isArray(activation['notes']) ? activation['notes'].filter((note): note is string => typeof note === 'string') : []
    const unsupported = Array.isArray(parsed['unsupported']) ? parsed['unsupported'].filter((entry): entry is string => typeof entry === 'string') : []
    const parsedContributions = extensionContributionsSchema.safeParse(parsed['contributions'])
    return {
      activation: { languages, snippets, themes, grammars, notes },
      contributions: parsedContributions.success ? parsedContributions.data : EMPTY_EXTENSION_CONTRIBUTIONS,
      unsupported
    }
  } catch {
    return {
      activation: { languages: [], snippets: [], themes: [], grammars: [], notes: ['The stored activation data is unreadable.'] },
      contributions: EMPTY_EXTENSION_CONTRIBUTIONS,
      unsupported: []
    }
  }
}

interface ManifestInfo {
  readonly tier: 1 | 2
  readonly permissions: ExtensionPermission[]
  readonly main: string | null
  readonly icon: string | null
}

/** The opt-in and permission facts a record's manifest carries, re-read defensively. */
const manifestInfo = (record: ExtensionRecord): ManifestInfo => {
  try {
    const parsed = JSON.parse(record.manifestJson) as unknown
    if (!isRecord(parsed)) return { tier: 2, permissions: [], main: null, icon: null }
    const sxclaw = isRecord(parsed['sxclaw']) ? parsed['sxclaw'] : {}
    const main = typeof parsed['main'] === 'string' ? parsed['main'] : typeof parsed['browser'] === 'string' ? parsed['browser'] : null
    // The stored manifest is the NORMALIZED one from install (tier/main/permissions at the
    // top level), while a hand-written raw manifest keeps them under `sxclaw`. Read both.
    const tierOne = main !== null && (parsed['tier'] === 1 || sxclaw['tier'] === 1 || sxclaw['tier'] === '1')
    const declaredRaw = Array.isArray(sxclaw['permissions']) ? sxclaw['permissions'] : Array.isArray(parsed['permissions']) ? parsed['permissions'] : []
    const permissions = [...new Set(declaredRaw.filter(isExtensionPermission))].slice(0, 20)
    return { tier: tierOne ? 1 : 2, permissions, main: tierOne ? main : null, icon: stringOrNull(parsed['icon'], 500) }
  } catch {
    return { tier: 2, permissions: [], main: null, icon: null }
  }
}

const approvedOf = (record: ExtensionRecord): ExtensionPermission[] => {
  try {
    const parsed = JSON.parse(record.approvedPermissionsJson) as unknown
    return Array.isArray(parsed) ? parsed.filter(isExtensionPermission) : []
  } catch {
    return []
  }
}

const TIER1_SUPPORTED_APIS = [
  'Position',
  'Range',
  'Selection',
  'TextEdit',
  'WorkspaceEdit (text descriptions only)',
  'EndOfLine',
  'Uri.file',
  'Uri.parse',
  'Uri.joinPath',
  'workspace.workspaceFolders',
  'workspace.getConfiguration',
  'workspace.onDidChangeConfiguration',
  'workspace.fs.readFile',
  'workspace.openTextDocument (read-only snapshots; open editor buffers included)',
  'workspace.applyEdit (up to 16 open documents, batch validation and rollback, explicit workspace-edit permission)',
  'TextDocument.save (open document snapshot, explicit workspace-save permission, editor conflict checks)',
  'workspace.textDocuments / document lifecycle events (explicitly opened documents; coalesced full-text changes)',
  'window.activeTextEditor / selection events (read-only primary editor, coalesced)',
  'workspace.fs.stat',
  'workspace.fs.readDirectory',
  'workspace.fs.isWritableFileSystem',
  'commands.registerCommand',
  'commands.getCommands',
  'commands.executeCommand',
  'window.showInformationMessage',
  'window.showWarningMessage',
  'window.showErrorMessage',
  'window.createOutputChannel',
  'window.showQuickPick',
  'window.showInputBox',
  'window.registerTreeDataProvider',
  'window.createTreeView',
  'window.createStatusBarItem',
  'window.setStatusBarMessage',
  'window.registerWebviewViewProvider'
] as const

const TIER1_UNSUPPORTED_APIS = [
  'window.createWebviewPanel',
  'window.createTerminal',
  'window.showOpenDialog',
  'window.withProgress',
  'window.createStatusBarItem.alignment',
  'workspace.fs.writeFile',
  'workspace.fs.rename',
  'workspace.fs.delete',
  'workspace.openTextDocument (untitled/content overloads and automatic discovery of all editor documents)',
  'workspace.findFiles',
  'workspace.applyEdit (closed files, resource operations and workspace-wide undo)',
  'languages.*',
  'debug.*',
  'tasks.*',
  'extensions.*',
  'env.*',
  'secrets.*',
  'webview.retainContextWhenHidden',
  'webview.options.localResourceRoots beyond the extension package'
] as const

const capabilityReport = (
  info: ManifestInfo,
  stored: StoredContributions
): InstalledExtension['capabilities'] => {
  const unsupported = [...new Set(stored.unsupported)]
  if (info.tier === 1) {
    return {
      supported: [...TIER1_SUPPORTED_APIS],
      unsupported: [...new Set([...TIER1_UNSUPPORTED_APIS, ...unsupported])].slice(0, 100),
      limitations: [
        'Single-folder workspace only.',
        'workspace.fs is read-only (no write, rename or delete).',
        'Explicitly opened documents receive full-text change/save/close events (limit 32). applyEdit needs a fresh read. Save requires workspace-save and editor conflict checks. Untitled documents and automatic discovery are unsupported.',
        'Webviews render in a sandboxed opaque iframe without Node, Electron preload or IDE IPC.',
        'The vm sandbox is not a hard OS security boundary; the separate process and explicit grants are the compensating controls.',
        'This is not full VS Code compatibility; supported APIs are listed exactly.'
      ]
    }
  }
  const declarative: string[] = []
  if (stored.activation.languages.length > 0) declarative.push('languages')
  if (stored.activation.snippets.length > 0) declarative.push('snippets')
  if (stored.activation.themes.length > 0) declarative.push('themes')
  if (stored.activation.grammars.length > 0) declarative.push('grammars')
  if (stored.contributions.viewsContainers.length > 0) declarative.push('viewsContainers')
  if (stored.contributions.views.length > 0) declarative.push('views')
  if (stored.contributions.commands.length > 0) declarative.push('commands')
  if (stored.contributions.configuration.length > 0) declarative.push('configuration')
  if (stored.contributions.keybindings.length > 0) declarative.push('keybindings')
  return {
    supported: declarative,
    unsupported: [...new Set([...unsupported, 'extension code (declare sxclaw.tier: 1)'])].slice(0, 100),
    limitations: ['Declarative contributions only; no extension code runs.']
  }
}

const installedFrom = (record: ExtensionRecord): InstalledExtension => {
  const stored = contributionsFor(record)
  // A disabled extension contributes NOTHING; its stored payload is kept only so
  // re-enabling is immediate. The UI must not show active counts for it.
  const activeLanguages = record.enabled ? stored.activation.languages : []
  const activeSnippets = record.enabled ? stored.activation.snippets.length : 0
  const activeThemes = record.enabled ? stored.activation.themes : []
  const activeGrammars = record.enabled ? stored.activation.grammars : []
  const activeContributions = record.enabled
    ? stored.contributions
    : EMPTY_EXTENSION_CONTRIBUTIONS
  const info = manifestInfo(record)
  const supportedContributionCount = activeContributions.viewsContainers.length +
    activeContributions.views.length +
    activeContributions.commands.length +
    activeContributions.configuration.length +
    activeLanguages.length + activeSnippets + activeThemes.length + activeGrammars.length +
    activeContributions.keybindings.length
  const status: ExtensionCompatibilityStatus = !record.enabled
    ? 'disabled'
    : record.compatibility === 'partial'
      ? 'partially-compatible'
      : supportedContributionCount === 0
        ? 'installed-unsupported'
        : 'verified-compatible'
  return {
    id: record.id,
    version: record.version,
    source: record.source,
    enabled: record.enabled,
    displayName: record.displayName,
    description: record.description,
    iconPath: info.icon,
    compatibility: record.compatibility,
    status,
    active: {
      languages: activeLanguages.map((language) => language.id),
      snippets: activeSnippets,
      themes: activeThemes.map((theme) => ({ id: theme.id, label: theme.label })),
      grammars: activeGrammars.map((grammar) => grammar.scopeName),
      views: activeContributions.views.map((view) => view.id),
      webviews: activeContributions.views.filter((view) => view.type === 'webview').map((view) => view.id),
      commands: activeContributions.commands.map((command) => command.id),
      configuration: activeContributions.configuration.length,
      keybindings: activeContributions.keybindings.length
    },
    contributions: activeContributions,
    capabilities: capabilityReport(info, stored),
    unsupported: [...stored.unsupported],
    tier: info.tier,
    permissions: { declared: info.permissions, approved: approvedOf(record) },
    installedAt: record.installedAt
  }
}

export class ExtensionService {
  readonly #repository: ExtensionsRepository
  readonly #configuration: ExtensionConfigurationRepository
  readonly #root: string
  readonly #registryBaseUrl: string
  readonly #fetch: typeof fetch
  readonly #now: () => number
  readonly #cleanupExtensionData: ((id: string) => Promise<void>) | undefined
  readonly #reviews = new Map<string, { directory: string; archivePath: string; expiresAt: number; runtime?: boolean; rollback?: StagedRollback }>()
  readonly #rollbacks = new Map<string, StagedRollback>()

  constructor(dependencies: ExtensionServiceDependencies) {
    this.#repository = dependencies.extensions
    this.#configuration = dependencies.extensionConfiguration
    this.#root = dependencies.extensionsRoot
    this.#registryBaseUrl = (dependencies.registryBaseUrl ?? 'https://open-vsx.org').replace(/\/+$/u, '')
    this.#fetch = dependencies.fetchImpl ?? fetch
    this.#now = dependencies.now ?? (() => Date.now())
    this.#cleanupExtensionData = dependencies.cleanupExtensionData
  }

  state(): { installed: InstalledExtension[]; activation: ExtensionActivation } {
    const records = this.#repository.list()
    const languages: ExtensionLanguageContribution[] = []
    const snippets: ExtensionSnippet[] = []
    const themes: ExtensionTheme[] = []
    const grammars: ExtensionGrammarContribution[] = []
    const notes: string[] = []
    for (const record of records) {
      if (!record.enabled) continue
      const stored = contributionsFor(record)
      languages.push(...stored.activation.languages)
      if (snippets.length < 2_000) snippets.push(...stored.activation.snippets.slice(0, Math.max(0, 2_000 - snippets.length)))
      if (themes.length < 2_000) themes.push(...stored.activation.themes.slice(0, Math.max(0, 2_000 - themes.length)))
      if (grammars.length < 50) grammars.push(...stored.activation.grammars.slice(0, Math.max(0, 50 - grammars.length)))
      for (const note of stored.activation.notes) notes.push(`${record.id}: ${note}`)
    }
    return {
      installed: records.map(installedFrom),
      activation: { languages, snippets, themes, grammars, notes: notes.slice(0, 50) }
    }
  }

  async installFromVsixArchive(archivePath: string, source: ExtensionSource): Promise<InstalledExtension> {
    await mkdir(this.#root, { recursive: true })
    const work = await mkdtemp(join(this.#root, '.install-'))
    const extractDir = join(work, 'payload')
    try {
      try {
        await extractZip(archivePath, extractDir)
      } catch (error) {
        throw new ExtensionError('E-EXT-ARCHIVE', error instanceof Error ? error.message : 'The VSIX archive could not be extracted.')
      }
      const { manifest, packageDir } = await readManifest(extractDir)
      const id = `${manifest.publisher}.${manifest.name}`.toLowerCase()
      const existing = this.#repository.get(id)
      if (existing !== undefined && existing.version === manifest.version) {
        throw new ExtensionError('E-EXT-EXISTS', `${id} ${manifest.version} is already installed. Uninstall it first to reinstall.`)
      }
      const { activation, contributions, unsupported } = await buildActivation(packageDir, manifest, id)
      if (!hasActivatableContributions(contributions, manifest.tier === 1) &&
          activation.languages.length === 0 && activation.snippets.length === 0 &&
          activation.themes.length === 0 && activation.grammars.length === 0) {
        throw new ExtensionError(
          'E-EXT-UNSUPPORTED',
          unsupported.length === 0
            ? 'This package declares no contributions this build can activate.'
            : `This package only declares contributions this build cannot activate: ${unsupported.join(', ')}.`
        )
      }
      const destination = join(this.#root, `${id}-${manifest.version}`)
      if (existsSync(destination)) await rm(destination, { recursive: true, force: true })
      await rename(packageDir, destination)
      const compatibility: ExtensionCompatibility = unsupported.length === 0 ? 'compatible' : 'partial'
      const stored: StoredContributions = { activation, contributions, unsupported }
      this.#repository.upsert({
        id,
        version: manifest.version,
        source,
        enabled: true,
        approvedPermissionsJson: '[]',
        installedAt: this.#now(),
        displayName: manifest.displayName,
        description: manifest.description,
        path: destination,
        manifestJson: JSON.stringify(manifest),
        compatibility,
        contributionsJson: JSON.stringify(stored)
      })
      if (existing !== undefined && existing.path !== destination) {
        const previous = safeWithin(this.#root, existing.path)
        if (previous !== null) await rm(previous, { recursive: true, force: true })
      }
      const record = this.#repository.get(id)
      if (record === undefined) throw new ExtensionError('E-EXT-UNKNOWN', 'The extension could not be recorded.')
      return installedFrom(record)
    } finally {
      await rm(work, { recursive: true, force: true }).catch(() => undefined)
    }
  }

  /**
   * The text of one activated grammar (Milestone 40).
   *
   * The path stored at install is re-validated here: the record must be enabled, the
   * scope must be one this record contributes, and the resolved file (after `realpath`,
   * so a symlink cannot escape) must stay inside the extension's own directory.
   */
  async readGrammar(id: string, scopeName: string): Promise<ExtensionGrammarSource> {
    const record = this.#repository.get(id)
    if (record === undefined || !record.enabled) {
      throw new ExtensionError('E-EXT-UNKNOWN', 'No enabled extension has that id.')
    }
    const grammar = contributionsFor(record).activation.grammars.find((entry) => entry.scopeName === scopeName)
    if (grammar === undefined) {
      throw new ExtensionError('E-EXT-UNKNOWN', 'That extension does not contribute that grammar.')
    }
    const root = safeWithin(this.#root, record.path)
    const candidate = root === null ? null : safeWithin(root, grammar.path)
    if (root === null || candidate === null) {
      throw new ExtensionError('E-EXT-SOURCE', 'The grammar path is outside the extension directory.')
    }
    try {
      const realRoot = await realpath(root)
      const realFile = await realpath(candidate)
      if (!realFile.startsWith(`${realRoot}${sep}`)) {
        throw new ExtensionError('E-EXT-SOURCE', 'The grammar path resolves outside the extension directory.')
      }
      const info = await stat(realFile)
      if (!info.isFile() || info.size > MAX_GRAMMAR_BYTES) {
        throw new ExtensionError('E-EXT-SOURCE', 'The grammar file is missing or too large.')
      }
      return {
        id,
        language: grammar.language,
        scopeName: grammar.scopeName,
        content: await readFile(realFile, 'utf8')
      }
    } catch (error) {
      if (error instanceof ExtensionError) throw error
      throw new ExtensionError('E-EXT-SOURCE', 'The grammar file could not be read.')
    }
  }

  /**
   * Record the user's permission decision for a Tier 1 package (Milestone 41).
   *
   * Only permissions the package DECLARED can be approved; a request for anything else is
   * dropped rather than stored, so a later manifest change cannot silently widen a grant.
   */
  setPermissions(id: string, permissions: readonly ExtensionPermission[]): InstalledExtension {
    const record = this.#repository.get(id)
    if (record === undefined) throw new ExtensionError('E-EXT-UNKNOWN', 'No installed extension has that id.')
    const info = manifestInfo(record)
    if (info.tier !== 1) {
      throw new ExtensionError('E-EXT-UNSUPPORTED', 'This extension does not run in the Tier 1 host.')
    }
    const approved = [...new Set(permissions)].filter((permission) => info.permissions.includes(permission))
    if (!this.#repository.setApprovedPermissions(id, JSON.stringify(approved))) {
      throw new ExtensionError('E-EXT-UNKNOWN', 'The permission decision could not be recorded.')
    }
    const updated = this.#repository.get(id)
    if (updated === undefined) throw new ExtensionError('E-EXT-UNKNOWN', 'No installed extension has that id.')
    return installedFrom(updated)
  }

  /**
   * Everything the host needs to start a Tier 1 package: its source, a stable filename for
   * stack traces, ONLY the approved permissions, and its validated contribution registry.
   * Refuses when any declared permission is not approved, so starting code is always an
   * explicit decision.
   */
  async hostLaunchPlan(
    id: string,
    workspaceId: string | null = null
  ): Promise<{
    source: string
    filename: string
    permissions: ExtensionPermission[]
    contributions: ExtensionContributions
    configuration: ExtensionConfiguration
    /** Absolute, realpath-confined package directory (for webview resources only). */
    packageDir: string
  }> {
    const record = this.#repository.get(id)
    if (record === undefined || !record.enabled) {
      throw new ExtensionError('E-EXT-UNKNOWN', 'No enabled extension has that id.')
    }
    const info = manifestInfo(record)
    if (info.tier !== 1 || info.main === null) {
      throw new ExtensionError('E-EXT-UNSUPPORTED', 'This extension does not run in the Tier 1 host.')
    }
    const approved = approvedOf(record)
    const missing = info.permissions.filter((permission) => !approved.includes(permission))
    if (missing.length > 0) {
      throw new ExtensionError('E-EXT-PERMISSIONS', `Approve ${missing.join(', ')} before activating this extension.`)
    }
    const root = safeWithin(this.#root, record.path)
    const candidate = root === null ? null : safeWithin(root, info.main)
    if (root === null || candidate === null) {
      throw new ExtensionError('E-EXT-SOURCE', 'The entry path is outside the extension directory.')
    }
    try {
      const realRoot = await realpath(root)
      const realFile = await realpath(candidate)
      if (!realFile.startsWith(`${realRoot}${sep}`)) {
        throw new ExtensionError('E-EXT-SOURCE', 'The entry path resolves outside the extension directory.')
      }
      const entryInfo = await stat(realFile)
      if (!entryInfo.isFile() || entryInfo.size > MAX_TIER1_ENTRY_BYTES) {
        throw new ExtensionError('E-EXT-SOURCE', 'The entry file is missing or larger than 2 MB.')
      }
      return {
        source: await readFile(realFile, 'utf8'),
        filename: info.main,
        permissions: approved,
        contributions: contributionsFor(record).contributions,
        configuration: this.configuration(id, workspaceId),
        packageDir: realRoot
      }
    } catch (error) {
      if (error instanceof ExtensionError) throw error
      throw new ExtensionError('E-EXT-SOURCE', 'The entry file could not be read.')
    }
  }

  /** One package-relative icon as a data URL, with realpath confinement re-checked. */
  async readAsset(id: string, assetPath: string): Promise<{ id: string; path: string; mime: string; dataUrl: string }> {
    const record = this.#repository.get(id)
    if (record === undefined || !record.enabled) {
      throw new ExtensionError('E-EXT-UNKNOWN', 'No enabled extension has that id.')
    }
    const normalized = assetPath.replace(/\\/gu, '/').replace(/^\.\//u, '')
    if (normalized.length === 0 || normalized.length > 300 || normalized.startsWith('/') || /^[A-Za-z]:/u.test(normalized) || normalized.split('/').includes('..')) {
      throw new ExtensionError('E-EXT-SOURCE', 'The asset path must be package-relative.')
    }
    const dot = normalized.lastIndexOf('.')
    const mime = dot === -1 ? undefined : ({
      '.png': 'image/png',
      '.svg': 'image/svg+xml',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp'
    } as Readonly<Record<string, string>>)[normalized.slice(dot).toLowerCase()]
    if (mime === undefined) throw new ExtensionError('E-EXT-SOURCE', 'Only PNG, SVG, JPEG or WebP icons can be read.')
    const root = safeWithin(this.#root, record.path)
    const candidate = root === null ? null : safeWithin(root, normalized)
    if (root === null || candidate === null) {
      throw new ExtensionError('E-EXT-SOURCE', 'The asset path is outside the extension directory.')
    }
    try {
      const realRoot = await realpath(root)
      const realFile = await realpath(candidate)
      if (!realFile.startsWith(`${realRoot}${sep}`)) {
        throw new ExtensionError('E-EXT-SOURCE', 'The asset path resolves outside the extension directory.')
      }
      const info = await stat(realFile)
      if (!info.isFile() || info.size === 0 || info.size > 256 * 1024) {
        throw new ExtensionError('E-EXT-SOURCE', 'The icon is missing, empty or larger than 256 KB.')
      }
      const bytes = await readFile(realFile)
      return { id, path: normalized, mime, dataUrl: `data:${mime};base64,${bytes.toString('base64')}` }
    } catch (error) {
      if (error instanceof ExtensionError) throw error
      throw new ExtensionError('E-EXT-SOURCE', 'The icon could not be read.')
    }
  }

  #configurationProperty(record: ExtensionRecord, key: string): ExtensionConfigurationProperty | undefined {
    return contributionsFor(record).contributions.configuration.find((property) => property.key === key)
  }

  /**
   * Resolved configuration: declared defaults, then user overrides, then the current
   * workspace's overrides. Stored values are re-validated against the declared type on
   * every read, so a hand-edited database cannot feed the host a wrong-typed value.
   */
  configuration(id: string, workspaceId: string | null = null): ExtensionConfiguration {
    const record = this.#repository.get(id)
    if (record === undefined) throw new ExtensionError('E-EXT-UNKNOWN', 'No installed extension has that id.')
    const properties = contributionsFor(record).contributions.configuration
    const defaults: Record<string, string | number | boolean | null> = {}
    for (const property of properties) defaults[property.key] = property.default
    const user: Record<string, string | number | boolean | null> = {}
    const workspace: Record<string, string | number | boolean | null> = {}
    for (const row of this.#configuration.listForExtension(id)) {
      const property = properties.find((candidate) => candidate.key === row.key)
      if (property === undefined) continue
      let value: unknown
      try {
        value = JSON.parse(row.valueJson)
      } catch {
        continue
      }
      if (!this.#validConfigurationValue(property, value)) continue
      if (row.workspaceId === '') user[row.key] = value as string | number | boolean | null
      else if (workspaceId !== null && row.workspaceId === workspaceId) workspace[row.key] = value as string | number | boolean | null
    }
    return {
      id,
      values: { ...defaults, ...user, ...workspace },
      defaults,
      user,
      workspace
    }
  }

  #validConfigurationValue(property: ExtensionConfigurationProperty, value: unknown): boolean {
    if (property.type === 'boolean') return typeof value === 'boolean'
    if (property.type === 'string') return typeof value === 'string' && value.length <= 4_000
    if (property.type === 'enum') return typeof value === 'string' && property.enum.includes(value)
    if (typeof value !== 'number' || !Number.isFinite(value)) return false
    if (property.type === 'integer' && !Number.isInteger(value)) return false
    if (property.minimum !== null && value < property.minimum) return false
    if (property.maximum !== null && value > property.maximum) return false
    return true
  }

  setConfiguration(
    id: string,
    key: string,
    value: unknown,
    workspaceId: string | null = null
  ): ExtensionConfiguration {
    const record = this.#repository.get(id)
    if (record === undefined) throw new ExtensionError('E-EXT-UNKNOWN', 'No installed extension has that id.')
    const property = this.#configurationProperty(record, key)
    if (property === undefined) {
      throw new ExtensionError('E-EXT-CONFIG', 'That key is not declared by this extension.')
    }
    if (!this.#validConfigurationValue(property, value)) {
      throw new ExtensionError('E-EXT-CONFIG', `The value for "${key}" does not match the declared ${property.type} type.`)
    }
    this.#configuration.set(id, key, workspaceId ?? '', JSON.stringify(value), this.#now())
    return this.configuration(id, workspaceId)
  }

  resetConfiguration(id: string, key: string, workspaceId: string | null = null): ExtensionConfiguration {
    const record = this.#repository.get(id)
    if (record === undefined) throw new ExtensionError('E-EXT-UNKNOWN', 'No installed extension has that id.')
    if (this.#configurationProperty(record, key) === undefined) {
      throw new ExtensionError('E-EXT-CONFIG', 'That key is not declared by this extension.')
    }
    this.#configuration.remove(id, key, workspaceId ?? '')
    return this.configuration(id, workspaceId)
  }

  setEnabled(id: string, enabled: boolean): void {
    if (!this.#repository.setEnabled(id, enabled)) {
      throw new ExtensionError('E-EXT-UNKNOWN', 'No installed extension has that id.')
    }
  }

  async uninstall(id: string): Promise<void> {
    const record = this.#repository.get(id)
    if (record === undefined) throw new ExtensionError('E-EXT-UNKNOWN', 'No installed extension has that id.')
    // Remove extension-owned secrets/state first. If that fails, the package and
    // row remain so the operation can be retried instead of orphaning data.
    await this.#cleanupExtensionData?.(id)
    // Only ever delete inside the extensions root; the row is removed last so a
    // failed delete keeps the truth instead of orphaning files.
    const path = safeWithin(this.#root, record.path)
    if (path !== null) await rm(path, { recursive: true, force: true })
    this.#configuration.removeAll(id)
    this.#repository.remove(id)
  }

  /** §25.2 Update: the registry's latest version for one Open VSX extension. */
  async latestRegistryVersion(namespace: string, name: string): Promise<string | null> {
    const url = `${this.#registryBaseUrl}/api/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`
    let response: Response
    try {
      response = await this.#fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10_000) })
    } catch (error) {
      throw new ExtensionError('E-EXT-NETWORK', `Open VSX could not be reached: ${error instanceof Error ? error.message : String(error)}`)
    }
    if (!response.ok) {
      throw new ExtensionError('E-EXT-NETWORK', `Open VSX answered ${response.status}.`)
    }
    const body = (await response.json().catch(() => null)) as unknown
    return isRecord(body) ? versionPart(body['version']) : null
  }

  /**
   * §25.2 Update: compare every installed extension against its source. VSIX-sourced
   * packages honestly report "unknown" (there is no registry to ask); a network
   * failure is per-extension `unreachable`, never a thrown global error.
   */
  async checkUpdates(): Promise<ExtensionUpdateStatus[]> {
    const records = this.#repository.list()
    const statuses: ExtensionUpdateStatus[] = []
    for (const record of records) {
      if (record.source !== 'open-vsx') {
        statuses.push({
          id: record.id,
          currentVersion: record.version,
          latestVersion: null,
          updateAvailable: false,
          reason: 'source'
        })
        continue
      }
      let parsed: { publisher: string | null; name: string | null } = { publisher: null, name: null }
      try {
        const manifest = JSON.parse(record.manifestJson) as Record<string, unknown>
        parsed = {
          publisher: typeof manifest['publisher'] === 'string' ? manifest['publisher'] : null,
          name: typeof manifest['name'] === 'string' ? manifest['name'] : null
        }
      } catch {
        parsed = { publisher: null, name: null }
      }
      if (parsed.publisher === null || parsed.name === null) {
        statuses.push({ id: record.id, currentVersion: record.version, latestVersion: null, updateAvailable: false, reason: 'unreachable' })
        continue
      }
      try {
        const latest = await this.latestRegistryVersion(parsed.publisher, parsed.name)
        statuses.push({
          id: record.id,
          currentVersion: record.version,
          latestVersion: latest,
          updateAvailable: latest !== null && latest !== record.version,
          reason: 'registry'
        })
      } catch {
        statuses.push({ id: record.id, currentVersion: record.version, latestVersion: null, updateAvailable: false, reason: 'unreachable' })
      }
    }
    return statuses
  }

  /**
   * §25.2 Update is intentionally NOT a one-click install any more. The legacy
   * path is refused so no caller can bypass manifest/permission review, the
   * recoverable backup and explicit confirmation.
   */
  async update(id: string): Promise<InstalledExtension> {
    const record = this.#repository.get(id)
    if (record === undefined) throw new ExtensionError('E-EXT-UNKNOWN', 'No installed extension has that id.')
    throw new ExtensionError(
      'E-EXT-UPDATE-REVIEW',
      'Review the update before installing it: the new version, permissions and rollback must be checked first.'
    )
  }

  #registryUrl(value: string): string | null {
    if (value.length === 0 || value.length > 1_000) return null
    try {
      const parsed = new URL(value, `${this.#registryBaseUrl}/`)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
      if (parsed.username.length > 0 || parsed.password.length > 0) return null
      // Catalog assets and documentation are fetched only from the configured
      // registry origin; a record cannot redirect this fetch to another host.
      if (parsed.origin !== new URL(this.#registryBaseUrl).origin) return null
      return parsed.toString()
    } catch {
      return null
    }
  }

  #httpLink(value: unknown): string | null {
    if (typeof value !== 'string' || value.length > 1_000) return null
    try {
      const parsed = new URL(value)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
      if (parsed.username.length > 0 || parsed.password.length > 0) return null
      return value
    } catch {
      return null
    }
  }

  async #readCatalogFile(value: unknown, maxBytes: number): Promise<string | null> {
    if (typeof value !== 'string') return null
    const url = this.#registryUrl(value)
    if (url === null) return null
    try {
      const response = await this.#fetch(url, {
        headers: { accept: 'text/plain, text/markdown, */*' },
        signal: AbortSignal.timeout(10_000)
      })
      if (!response.ok) return null
      const length = Number(response.headers.get('content-length') ?? '0')
      if (Number.isFinite(length) && length > maxBytes) return null
      const text = await response.text()
      return text.length <= maxBytes ? text : null
    } catch {
      return null
    }
  }

  async search(input: ExtensionSearchInput): Promise<{
    results: OpenVsxExtension[]
    total: number
    offset: number
    limit: number
    hasMore: boolean
    source: 'open-vsx'
  }> {
    const { query, offset, limit, category, sortBy } = input
    // Open VSX uses downloadCount (not downloads); an empty query is valid for
    // catalog browsing. Preserve Popular instead of hiding a bad request as empty.
    const params = new URLSearchParams({
      size: String(Math.min(limit, 60)),
      offset: String(offset),
      sortBy: sortBy === 'downloads' ? 'downloadCount' : sortBy === 'updated' ? 'timestamp' : query.trim() ? 'relevance' : 'downloadCount',
      sortOrder: 'desc',
      includeAllVersions: 'false'
    })
    if (query.trim()) params.set('query', query.trim())
    if (category !== null) params.set('category', category)
    let response: Response
    try {
      response = await this.#fetch(`${this.#registryBaseUrl}/api/-/search?${params.toString()}`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(10_000)
      })
    } catch (error) {
      throw new ExtensionError('E-EXT-NETWORK', `Open VSX could not be reached: ${error instanceof Error ? error.message : String(error)}`)
    }
    if (!response.ok) {
      throw new ExtensionError('E-EXT-NETWORK', `Open VSX answered ${response.status}.`)
    }
    const body = (await response.json().catch(() => null)) as unknown
    const entries = isRecord(body) && Array.isArray(body['extensions']) ? body['extensions'] : []
    const results: OpenVsxExtension[] = []
    const seen = new Set<string>()
    for (const entry of entries.slice(0, limit)) {
      if (!isRecord(entry)) continue
      const namespace = idPart(entry['namespace'])
      const name = idPart(entry['name'])
      const version = versionPart(entry['version'])
      if (namespace === null || name === null || version === null) continue
      const key = `${namespace}.${name}`.toLowerCase()
      if (seen.has(key)) continue
      const icon = isRecord(entry['files']) && typeof entry['files']['icon'] === 'string' ? entry['files']['icon'] : null
      const categories = Array.isArray(entry['categories'])
        ? entry['categories'].filter((value): value is string => typeof value === 'string' && value.length > 0 && value.length <= 60).slice(0, 20)
        : []
      const timestamp = typeof entry['timestamp'] === 'string' ? stringOrNull(entry['timestamp'], 40) : null
      seen.add(key)
      results.push({
        namespace,
        name,
        version,
        displayName: stringOrNull(entry['displayName'], 120),
        description: stringOrNull(entry['description'], 500),
        downloadCount: typeof entry['downloadCount'] === 'number' && Number.isFinite(entry['downloadCount'])
          ? Math.max(0, Math.trunc(entry['downloadCount']))
          : 0,
        iconUrl: icon === null ? null : this.#registryUrl(icon),
        categories,
        lastUpdated: timestamp,
        source: 'open-vsx'
      })
    }
    const total = isRecord(body) && typeof body['totalSize'] === 'number' && Number.isFinite(body['totalSize'])
      ? Math.max(0, Math.trunc(body['totalSize']))
      : offset + results.length
    return { results, total, offset, limit, hasMore: offset + results.length < total, source: 'open-vsx' }
  }

  async catalogDetail(input: ExtensionCatalogDetailInput): Promise<ExtensionCatalogDetail> {
    const base = `${this.#registryBaseUrl}/api/${encodeURIComponent(input.namespace)}/${encodeURIComponent(input.name)}`
    const url = input.version === null ? base : `${base}/${encodeURIComponent(input.version)}`
    let response: Response
    try {
      response = await this.#fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10_000) })
    } catch (error) {
      throw new ExtensionError('E-EXT-NETWORK', `Open VSX could not be reached: ${error instanceof Error ? error.message : String(error)}`)
    }
    if (!response.ok) throw new ExtensionError('E-EXT-NETWORK', `Open VSX answered ${response.status} for ${input.namespace}.${input.name}.`)
    const body = (await response.json().catch(() => null)) as unknown
    if (!isRecord(body)) throw new ExtensionError('E-EXT-NETWORK', 'Open VSX returned an unreadable catalog record.')
    const namespace = idPart(body['namespace']) ?? input.namespace
    const name = idPart(body['name']) ?? input.name
    const version = versionPart(body['version'])
    if (version === null) throw new ExtensionError('E-EXT-NETWORK', 'The catalog record has no valid version.')
    const files = isRecord(body['files']) ? body['files'] : {}
    const versionsRaw: unknown[] = isRecord(body['allVersions'])
      ? Object.keys(body['allVersions'])
      : Array.isArray(body['versions']) ? body['versions'] : []
    const versions = versionsRaw
      .map((value) => versionPart(value))
      .filter((value): value is string => value !== null)
      .slice(0, 100)
    const [readme, changelog, licenseFile] = await Promise.all([
      this.#readCatalogFile(files['readme'], 200_000),
      this.#readCatalogFile(files['changelog'], 100_000),
      this.#readCatalogFile(files['license'], 100_000)
    ])
    const repository = isRecord(body['repository']) ? body['repository']['url'] : body['repository']
    return {
      namespace,
      name,
      version,
      displayName: stringOrNull(body['displayName'], 120),
      description: stringOrNull(body['description'], 2_000),
      iconUrl: typeof files['icon'] === 'string' ? this.#registryUrl(files['icon']) : null,
      downloadCount: typeof body['downloadCount'] === 'number' && Number.isFinite(body['downloadCount'])
        ? Math.max(0, Math.trunc(body['downloadCount']))
        : 0,
      averageRating: typeof body['averageRating'] === 'number' && Number.isFinite(body['averageRating']) ? Math.max(0, body['averageRating']) : null,
      reviewCount: typeof body['reviewCount'] === 'number' && Number.isFinite(body['reviewCount']) ? Math.max(0, Math.trunc(body['reviewCount'])) : null,
      lastUpdated: typeof body['timestamp'] === 'string' ? stringOrNull(body['timestamp'], 40) : null,
      categories: Array.isArray(body['categories'])
        ? body['categories'].filter((value): value is string => typeof value === 'string' && value.length > 0 && value.length <= 60).slice(0, 20)
        : [],
      versions: versions.length === 0 ? [version] : versions,
      readme,
      changelog,
      license: licenseFile ?? (typeof body['license'] === 'string' ? body['license'].slice(0, 100_000) : null),
      repositoryUrl: this.#httpLink(repository),
      homepageUrl: this.#httpLink(body['homepage']),
      source: 'open-vsx',
      publisherVerification: 'unavailable',
      archiveSha256: typeof files['sha256'] === 'string' && /^[0-9a-f]{64}$/iu.test(files['sha256']) ? files['sha256'].toLowerCase() : null
    }
  }

  async #downloadRegistryArchive(namespace: string, name: string, version: string): Promise<{ archive: Buffer; sha256: string | null }> {
    const metadataUrl = `${this.#registryBaseUrl}/api/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}/${encodeURIComponent(version)}`
    let metadataResponse: Response
    try {
      metadataResponse = await this.#fetch(metadataUrl, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(10_000)
      })
    } catch (error) {
      throw new ExtensionError('E-EXT-NETWORK', `Open VSX could not be reached: ${error instanceof Error ? error.message : String(error)}`)
    }
    if (!metadataResponse.ok) {
      throw new ExtensionError('E-EXT-NETWORK', `Open VSX answered ${metadataResponse.status} for ${namespace}.${name}@${version}.`)
    }
    let metadata = (await metadataResponse.json().catch(() => null)) as unknown
    const target = `${process.platform}-${process.arch}`
    // The unqualified Open VSX endpoint may return an arbitrary architecture
    // (Python currently returns alpine-arm64 on a Windows x64 machine).
    if (isRecord(metadata) && typeof metadata['targetPlatform'] === 'string' &&
        metadata['targetPlatform'] !== 'universal' && metadata['targetPlatform'] !== target) {
      let compatible: unknown = null
      for (const platform of [target, 'universal']) {
        const url = `${this.#registryBaseUrl}/api/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}/${platform}/${encodeURIComponent(version)}`
        try {
          const response = await this.#fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10_000) })
          if (response.status === 404) continue
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const candidate: unknown = await response.json()
          if (isRecord(candidate) && candidate['version'] === version &&
              (candidate['targetPlatform'] === platform || (platform === 'universal' && candidate['targetPlatform'] === undefined))) {
            compatible = candidate
            break
          }
        } catch (error) {
          throw new ExtensionError('E-EXT-NETWORK', `Unable to check ${platform} package: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
      if (compatible === null) throw new ExtensionError('E-EXT-UNSUPPORTED', `${namespace}.${name}@${version} has no package for ${target} or universal. Nothing was installed.`)
      metadata = compatible
    }
    const files = isRecord(metadata) && isRecord(metadata['files']) ? metadata['files'] : null
    const downloadUrl = files !== null && typeof files['download'] === 'string' ? files['download'] : null
    if (downloadUrl === null || !/^https?:\/\//u.test(downloadUrl)) {
      throw new ExtensionError('E-EXT-DOWNLOAD', 'Open VSX did not provide a downloadable package for that version.')
    }
    let expectedSha = files !== null && typeof files['sha256'] === 'string' && /^[a-f0-9]{64}$/iu.test(files['sha256'])
      ? files['sha256'].toLowerCase()
      : null
    if (expectedSha === null && files !== null && typeof files['sha256'] === 'string') {
      const checksum = await this.#readCatalogFile(files['sha256'], 512)
      const match = checksum?.trim().match(/^([a-f0-9]{64})(?:\s+\*?[^\r\n]+)?$/iu)
      if (match?.[1] === undefined) throw new ExtensionError('E-EXT-DOWNLOAD', 'The registry checksum could not be verified; nothing was installed.')
      expectedSha = match[1].toLowerCase()
    }
    let archive: Buffer
    try {
      const response = await this.#fetch(downloadUrl, { signal: AbortSignal.timeout(60_000) })
      if (!response.ok) throw new ExtensionError('E-EXT-DOWNLOAD', `The package download answered ${response.status}.`)
      const length = Number(response.headers.get('content-length') ?? '0')
      if (Number.isFinite(length) && length > MAX_ARTIFACT_BYTES) {
        throw new ExtensionError('E-EXT-LIMIT', 'The package is larger than the 100 MB installation limit.')
      }
      archive = Buffer.from(await response.arrayBuffer())
    } catch (error) {
      if (error instanceof ExtensionError) throw error
      throw new ExtensionError('E-EXT-DOWNLOAD', `The package could not be downloaded: ${error instanceof Error ? error.message : String(error)}`)
    }
    if (archive.length > MAX_ARTIFACT_BYTES) {
      throw new ExtensionError('E-EXT-LIMIT', 'The package is larger than the 100 MB installation limit.')
    }
    if (expectedSha !== null) {
      const actual = createHash('sha256').update(archive).digest('hex')
      if (actual !== expectedSha) {
        throw new ExtensionError('E-EXT-DOWNLOAD', 'The package checksum does not match the registry metadata; nothing was installed.')
      }
    }
    return { archive, sha256: expectedSha }
  }

  /**
   * Download and inspect a registry package WITHOUT installing it. The archive is
   * staged under the managed extensions root for a short, single-use review window;
   * only `installReviewed(token)` writes a package record.
   */
  async reviewRegistryInstall(namespace: string, name: string, version: string, allowRuntime = false): Promise<ExtensionInstallReview> {
    const downloaded = await this.#downloadRegistryArchive(namespace, name, version)
    await mkdir(this.#root, { recursive: true })
    if (this.#reviews.size >= MAX_REVIEWS) {
      const oldest = [...this.#reviews.entries()].sort((a, b) => a[1].expiresAt - b[1].expiresAt)[0]
      if (oldest !== undefined) {
        this.#reviews.delete(oldest[0])
        void rm(oldest[1].directory, { recursive: true, force: true }).catch(() => undefined)
      }
    }
    const directory = await mkdtemp(join(this.#root, '.review-'))
    const archivePath = join(directory, 'package.vsix')
    const extractDir = join(directory, 'payload')
    try {
      await writeFile(archivePath, downloaded.archive)
      try {
        await extractZip(archivePath, extractDir)
      } catch (error) {
        throw new ExtensionError('E-EXT-ARCHIVE', error instanceof Error ? error.message : 'The VSIX archive could not be extracted.')
      }
      const { manifest, packageDir, runtime } = await readManifest(extractDir, allowRuntime)
      if (manifest.publisher.toLowerCase() !== namespace.toLowerCase() || manifest.name.toLowerCase() !== name.toLowerCase() || manifest.version !== version) {
        throw new ExtensionError('E-EXT-MANIFEST', 'The package identity differs from the selected registry release.')
      }
      const id = `${manifest.publisher}.${manifest.name}`.toLowerCase()
      const { activation, contributions, unsupported } = await buildActivation(packageDir, manifest, id)
      if (!runtime && !hasActivatableContributions(contributions, manifest.tier === 1) &&
          activation.languages.length === 0 && activation.snippets.length === 0 &&
          activation.themes.length === 0 && activation.grammars.length === 0) {
        throw new ExtensionError(
          'E-EXT-UNSUPPORTED',
          unsupported.length === 0
            ? 'This package declares no contributions this build can activate.'
            : `This package only declares contributions this build cannot activate: ${unsupported.join(', ')}.`
        )
      }
      const token = randomUUID()
      const expiresAt = this.#now() + REVIEW_TTL_MS
      this.#reviews.set(token, { directory, archivePath, expiresAt, runtime })
      const timer = setTimeout(() => {
        const current = this.#reviews.get(token)
        if (current === undefined) return
        this.#reviews.delete(token)
        void rm(current.directory, { recursive: true, force: true }).catch(() => undefined)
      }, REVIEW_TTL_MS)
      timer.unref?.()
      return {
        token,
        namespace: manifest.publisher,
        name: manifest.name,
        version: manifest.version,
        displayName: manifest.displayName,
        description: manifest.description,
        source: 'open-vsx',
        sha256: downloaded.sha256,
        permissions: [...manifest.permissions],
        tier: runtime ? 'runtime' : manifest.tier,
        compatibility: !runtime && unsupported.length === 0 ? 'compatible' : 'partial',
        contributions,
        unsupported: [...unsupported]
      }
    } catch (error) {
      await rm(directory, { recursive: true, force: true }).catch(() => undefined)
      throw error
    }
  }

  /**
   * Stage an UPDATE with the same manifest review as an install, plus a
   * recoverable copy of the currently installed version and the permission
   * delta. Nothing is written over the installed package until Confirm.
   */
  async reviewRegistryUpdate(id: string): Promise<ExtensionInstallReview> {
    const record = this.#repository.get(id)
    if (record === undefined) throw new ExtensionError('E-EXT-UNKNOWN', 'No installed extension has that id.')
    if (record.source !== 'open-vsx') {
      throw new ExtensionError('E-EXT-SOURCE', 'Only extensions installed from Open VSX can be updated from the registry.')
    }
    let manifest: Record<string, unknown> = {}
    try {
      manifest = JSON.parse(record.manifestJson) as Record<string, unknown>
    } catch {
      throw new ExtensionError('E-EXT-MANIFEST', 'The stored extension manifest is unreadable.')
    }
    const publisher = typeof manifest['publisher'] === 'string' ? manifest['publisher'] : null
    const name = typeof manifest['name'] === 'string' ? manifest['name'] : null
    if (publisher === null || name === null) {
      throw new ExtensionError('E-EXT-MANIFEST', 'The stored extension manifest is missing its identity.')
    }
    const latest = await this.latestRegistryVersion(publisher, name)
    if (latest === null) throw new ExtensionError('E-EXT-NO-UPDATE', 'The registry did not report a newer version.')
    if (latest === record.version) throw new ExtensionError('E-EXT-NO-UPDATE', 'This extension is already at the latest registry version.')

    const review = await this.reviewRegistryInstall(publisher, name, latest)
    const staged = this.#reviews.get(review.token)
    if (staged === undefined) throw new ExtensionError('E-EXT-REVIEW', 'The update review could not be staged.')
    let rollback: StagedRollback
    try {
      rollback = await this.#stageRollback(record)
    } catch (error) {
      this.#reviews.delete(review.token)
      await rm(staged.directory, { recursive: true, force: true }).catch(() => undefined)
      if (error instanceof ExtensionError) throw error
      throw new ExtensionError('E-EXT-ROLLBACK', 'A recoverable copy of the installed extension could not be created.')
    }
    staged.rollback = rollback
    this.#rollbacks.set(record.id, rollback)
    await this.#pruneRollbacks(record.id, rollback.backupDirectory)
    const previousPermissions = manifestInfo(record).permissions
    const nextPermissions = review.permissions
    return {
      ...review,
      operation: 'update',
      previousVersion: record.version,
      addedPermissions: nextPermissions.filter((permission) => !previousPermissions.includes(permission)),
      removedPermissions: previousPermissions.filter((permission) => !nextPermissions.includes(permission)),
      rollbackAvailable: true
    }
  }

  /**
   * Restore the staged previous version. The new package directory is removed
   * only after the backup has been verified as a real directory inside the
   * managed extensions root, and the previous database row is restored last.
   */
  async rollbackUpdate(id: string): Promise<InstalledExtension> {
    const rollback = await this.#loadRollback(id)
    if (rollback === null) throw new ExtensionError('E-EXT-ROLLBACK', 'No recoverable previous version is available for this extension.')
    return await this.#restoreRollback(rollback)
  }

  async #stageRollback(record: ExtensionRecord): Promise<StagedRollback> {
    const source = safeWithin(this.#root, record.path)
    if (source === null) throw new ExtensionError('E-EXT-ROLLBACK', 'The installed extension path is outside the managed root.')
    const rootInfo = await stat(source).catch(() => null)
    if (rootInfo === null || !rootInfo.isDirectory()) {
      throw new ExtensionError('E-EXT-ROLLBACK', 'The installed extension files are missing.')
    }
    const rollbackRoot = join(this.#root, '.rollback')
    await mkdir(rollbackRoot, { recursive: true })
    const backupDirectory = await mkdtemp(join(rollbackRoot, `${record.id.replace(/[^a-z0-9._-]/giu, '_')}-`))
    const packageDirectory = join(backupDirectory, 'package')
    try {
      await cp(source, packageDirectory, { recursive: true, force: true })
      await writeFile(join(backupDirectory, 'record.json'), JSON.stringify(record), { encoding: 'utf8', mode: 0o600 })
    } catch (error) {
      await rm(backupDirectory, { recursive: true, force: true }).catch(() => undefined)
      if (error instanceof ExtensionError) throw error
      throw new ExtensionError('E-EXT-ROLLBACK', 'The previous extension files could not be copied for rollback.')
    }
    return { extensionId: record.id, backupDirectory, packageDirectory, previous: record }
  }

  async #loadRollback(id: string): Promise<StagedRollback | null> {
    const inMemory = this.#rollbacks.get(id)
    if (inMemory !== undefined) return inMemory
    const rollbackRoot = join(this.#root, '.rollback')
    const entries = await readdir(rollbackRoot, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (!entry.isDirectory() || !entry.name.startsWith(`${id.replace(/[^a-z0-9._-]/giu, '_')}-`)) continue
      const backupDirectory = join(rollbackRoot, entry.name)
      try {
        const raw = await readFile(join(backupDirectory, 'record.json'), 'utf8')
        const previous = JSON.parse(raw) as ExtensionRecord
        if (previous.id !== id || typeof previous.path !== 'string' || typeof previous.version !== 'string') continue
        const packageInfo = await stat(join(backupDirectory, 'package')).catch(() => null)
        if (packageInfo === null || !packageInfo.isDirectory()) continue
        const rollback: StagedRollback = {
          extensionId: id,
          backupDirectory,
          packageDirectory: join(backupDirectory, 'package'),
          previous
        }
        this.#rollbacks.set(id, rollback)
        return rollback
      } catch {
        continue
      }
    }
    return null
  }

  async #restoreRollback(rollback: StagedRollback): Promise<InstalledExtension> {
    const target = safeWithin(this.#root, rollback.previous.path)
    if (target === null) throw new ExtensionError('E-EXT-ROLLBACK', 'The previous extension path is outside the managed root.')
    const backupInfo = await stat(rollback.packageDirectory).catch(() => null)
    if (backupInfo === null || !backupInfo.isDirectory()) {
      throw new ExtensionError('E-EXT-ROLLBACK', 'The recoverable package copy is missing.')
    }
    const current = this.#repository.get(rollback.extensionId)
    // Remove the failed/updated package only when it is a different managed path.
    if (current !== undefined && current.path !== rollback.previous.path) {
      const currentPath = safeWithin(this.#root, current.path)
      if (currentPath !== null) await rm(currentPath, { recursive: true, force: true }).catch(() => undefined)
    }
    await rm(target, { recursive: true, force: true }).catch(() => undefined)
    try {
      await cp(rollback.packageDirectory, target, { recursive: true, force: true })
      this.#repository.upsert({
        id: rollback.previous.id,
        version: rollback.previous.version,
        source: rollback.previous.source,
        enabled: rollback.previous.enabled,
        approvedPermissionsJson: rollback.previous.approvedPermissionsJson,
        installedAt: rollback.previous.installedAt,
        displayName: rollback.previous.displayName,
        description: rollback.previous.description,
        path: rollback.previous.path,
        manifestJson: rollback.previous.manifestJson,
        compatibility: rollback.previous.compatibility,
        contributionsJson: rollback.previous.contributionsJson
      })
    } catch (error) {
      if (error instanceof ExtensionError) throw error
      throw new ExtensionError('E-EXT-ROLLBACK', 'The previous extension version could not be restored.')
    }
    this.#rollbacks.delete(rollback.extensionId)
    await rm(rollback.backupDirectory, { recursive: true, force: true }).catch(() => undefined)
    const restored = this.#repository.get(rollback.extensionId)
    if (restored === undefined) throw new ExtensionError('E-EXT-ROLLBACK', 'The restored extension record is missing.')
    return installedFrom(restored)
  }

  async #pruneRollbacks(id: string, keep: string): Promise<void> {
    const rollbackRoot = join(this.#root, '.rollback')
    const prefix = `${id.replace(/[^a-z0-9._-]/giu, '_')}-`
    const entries = await readdir(rollbackRoot, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (!entry.isDirectory() || !entry.name.startsWith(prefix)) continue
      const candidate = join(rollbackRoot, entry.name)
      if (candidate !== keep) await rm(candidate, { recursive: true, force: true }).catch(() => undefined)
    }
  }

  /** Install exactly the staged archive the user reviewed; the token is single-use. */
  async installReviewed(token: string): Promise<InstalledExtension>
  async installReviewed(token: string, installRuntime: (archive: string) => Promise<void>): Promise<InstalledExtension | null>
  async installReviewed(token: string, installRuntime?: (archive: string) => Promise<void>): Promise<InstalledExtension | null> {
    const review = this.#reviews.get(token)
    if (review === undefined || review.expiresAt < this.#now()) {
      this.#reviews.delete(token)
      if (review !== undefined) await rm(review.directory, { recursive: true, force: true }).catch(() => undefined)
      throw new ExtensionError('E-EXT-REVIEW', 'That installation review expired. Download and review the package again.')
    }
    this.#reviews.delete(token)
    try {
      if (review.runtime) {
        if (!installRuntime) throw new ExtensionError('E-EXT-REVIEW', 'Workspace runtime installation requires a trusted coding project.')
        await installRuntime(review.archivePath)
        return null
      }
      const installed = await this.installFromVsixArchive(review.archivePath, 'open-vsx')
      if (review.rollback !== undefined) this.#rollbacks.set(review.rollback.extensionId, review.rollback)
      return installed
    } catch (error) {
      // An update failure must leave the previously working version in place.
      if (review.rollback !== undefined) {
        try {
          await this.#restoreRollback(review.rollback)
        } catch {
          // The original failure is the useful one; the caller still sees it.
        }
      }
      throw error
    } finally {
      await rm(review.directory, { recursive: true, force: true }).catch(() => undefined)
    }
  }

  /**
   * A search hit is never an install authorization. Registry packages must go
   * through `reviewRegistryInstall` + `installReviewed`, so the renderer cannot
   * bypass manifest/permission review even with a stale IPC caller.
   */
  async installFromRegistry(_namespace: string, _name: string, _version: string): Promise<InstalledExtension> {
    throw new ExtensionError(
      'E-EXT-REVIEW-REQUIRED',
      'Registry packages require manifest and permission review before installation; nothing was downloaded or installed.'
    )
  }



}
