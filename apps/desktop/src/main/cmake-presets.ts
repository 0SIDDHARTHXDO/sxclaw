/**
 * Bounded CMake preset metadata and verified execution planning.
 *
 * SXCLAW does not reimplement CMake's preset inheritance, condition or macro
 * evaluator for execution. Configure/build/test are delegated to the installed
 * CMake CLI (`cmake --preset`, `cmake --build --preset`, `ctest --preset`).
 * This module reads a conservative subset only to (a) list declared presets,
 * (b) associate a verified build directory with metadata, and (c) refuse a
 * toolchain/configuration contradiction before anything runs.
 *
 * Unsupported schema versions, unknown behavior fields, environment-dependent
 * paths and unresolvable inheritance are reported and are not selectable.
 * Reading never executes CMake, build scripts, package restore or a shell.
 */

import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type {
  CmakePresetCatalog,
  CmakePresetSummary,
  DevelopmentPreferences
} from '@openassist/shared-contracts'
import { cmakeConfinedPath } from './cmake-file-api'

export const CMAKE_PRESET_SCHEMA_MAX = 10
export const CMAKE_PRESET_LIMITS = Object.freeze({
  files: 32,
  fileBytes: 512 * 1024,
  presetsPerKind: 100,
  name: 120,
  text: 1_000,
  inherits: 16,
  depth: 32,
  cacheVariables: 256,
  environmentKeys: 1_024,
  targets: 64
})

export class CmakePresetError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = 'CmakePresetError' }
}
export type CmakePresetKind = 'configure' | 'build' | 'test'
type PresetFile = string

/** Internal definition: cache values are never sent to the renderer. */
export interface CmakePresetDefinition extends CmakePresetSummary {
  readonly cache: Readonly<Record<string, string>>
  readonly unresolvedCompiler: boolean
}
export interface CmakePresetCatalogModel {
  readonly project: string
  /** Canonical absolute source directory; never crosses IPC directly. */
  readonly sourcePath: string
  readonly sourceDirectory: string
  readonly files: readonly string[]
  readonly versions: readonly number[]
  readonly visibleFiles?: ReadonlyMap<string,ReadonlySet<string>>
  readonly supported: boolean
  readonly configure: readonly CmakePresetDefinition[]
  readonly build: readonly CmakePresetDefinition[]
  readonly test: readonly CmakePresetDefinition[]
  readonly notes: readonly string[]
}
export interface ResolvedCmakePreset {
  readonly kind: CmakePresetKind
  readonly name: string
  readonly displayName: string
  readonly generator: string | null
  /** Canonical absolute directory (workspace-confined). */
  readonly buildDirectory: string
  /** POSIX workspace-relative directory for IPC/model display. */
  readonly buildDirectoryRel: string
  readonly configuration: 'Debug' | 'Release' | null
  readonly configurations: readonly string[]
  readonly configurePreset: string | null
  readonly targets: readonly string[]
  readonly compilerC: string | null
  readonly compilerCxx: string | null
  readonly toolchainFile: string | null
  readonly environmentKeys: number
  readonly hasCondition: boolean
  readonly notes: readonly string[]
}
export interface CmakePresetExecutionPlan {
  readonly configure: ResolvedCmakePreset
  readonly build: ResolvedCmakePreset | null
  readonly test: ResolvedCmakePreset | null
}

const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const validName = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= CMAKE_PRESET_LIMITS.name && /^[A-Za-z0-9_.+-]+$/u.test(value)
const boundedText = (value: unknown, max: number = CMAKE_PRESET_LIMITS.text): string | null =>
  typeof value === 'string' && value.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(value) ? value : null
const fail = (code: string, message: string): never => { throw new CmakePresetError(code, message) }
const posix = (value: string): string => value.split(sep).join('/')
const pathKey = (value: string): string => process.platform === 'win32' ? value.toLowerCase() : value
const inside = (root: string, path: string): boolean => {
  const value = relative(root, path)
  return !isAbsolute(value) && value !== '..' && !value.startsWith(`..${sep}`)
}
const safeWorkspaceRelative = (path: string): string => path === '' ? '' : posix(path)

const CONFIGURE_FIELDS = new Set(['name', 'hidden', 'displayName', 'description', 'generator', 'binaryDir', 'cacheVariables', 'environment', 'inherits', 'vendor', 'architecture', 'toolset', 'toolchainFile', 'installDir', 'condition', 'warnings', 'errors', '$comment'])
const BUILD_FIELDS = new Set(['name', 'hidden', 'displayName', 'description', 'inherits', 'configurePreset', 'environment', 'configuration', 'targets', 'jobs', 'condition', 'nativeToolOptions', 'verbose', 'warnings', 'errors', '$comment'])
const TEST_FIELDS = new Set(['name', 'hidden', 'displayName', 'description', 'inherits', 'configurePreset', 'environment', 'configuration', 'condition', 'output', 'execution', 'filter', 'warnings', 'errors', '$comment'])
const FILE_FIELDS = new Set(['version', 'cmakeMinimumRequired', 'include', 'vendor', 'configurePresets', 'buildPresets', 'testPresets', 'workflowPresets', 'packagePresets', '$schema', '$comment'])

function parseCmakeList(values: unknown, label: string): string[] {
  const entries = typeof values === 'string' ? [values] : values
  if (!Array.isArray(entries)) return []
  const result: string[] = []
  for (const value of entries) {
    if (!validName(value)) fail('E-CMAKE-PRESET-INVALID', `${label} contains an invalid preset name.`)
    if (!result.includes(value)) result.push(value)
  }
  return result.slice(0, CMAKE_PRESET_LIMITS.inherits)
}
function parseCache(value: unknown, notes: string[]): { cache: Record<string, string>; names: string[]; supported: boolean } {
  if (value === undefined) return { cache: {}, names: [], supported: true }
  if (!record(value)) return { cache: {}, names: [], supported: false }
  const cache: Record<string, string> = {}
  const names: string[] = []
  let supported = true
  for (const key of Object.keys(value).slice(0, CMAKE_PRESET_LIMITS.cacheVariables)) {
    if (key.length === 0 || key.length > 200 || /[\u0000-\u001f]/u.test(key)) { supported = false; continue }
    names.push(key)
    const raw = value[key]
    if (raw === null) continue
    if (typeof raw === 'boolean') { cache[key] = raw ? 'TRUE' : 'FALSE'; continue }
    if (typeof raw !== 'string' || raw.length > CMAKE_PRESET_LIMITS.text) { supported = false; continue }
    cache[key] = raw
  }
  if (Object.keys(value).length > CMAKE_PRESET_LIMITS.cacheVariables) {
    notes.push(`Cache variables are capped at ${CMAKE_PRESET_LIMITS.cacheVariables}; this preset is not selectable.`)
    supported = false
  }
  return { cache, names, supported }
}
function parsePreset(kind: CmakePresetKind, value: unknown, sourceFile: PresetFile, version: number, index: number): CmakePresetDefinition {
  const label = `${sourceFile} ${kind} preset ${index + 1}`
  if (!record(value)) throw new CmakePresetError('E-CMAKE-PRESET-INVALID', `${label} must be an object.`)
  if (!validName(value.name)) throw new CmakePresetError('E-CMAKE-PRESET-INVALID', `${label} has no valid name.`)
  const notes: string[] = []
  const allowed = kind === 'configure' ? CONFIGURE_FIELDS : kind === 'build' ? BUILD_FIELDS : TEST_FIELDS
  for (const key of Object.keys(value)) {
    if (allowed.has(key)) continue
    notes.push(`Unsupported field "${key.slice(0, 80)}" in this verified preset subset; the preset is not selectable.`)
  }
  const supportedByVersion = version <= CMAKE_PRESET_SCHEMA_MAX
  if (!supportedByVersion) notes.push(`Preset schema version ${version} is newer than the verified maximum ${CMAKE_PRESET_SCHEMA_MAX}; the preset is not selectable.`)
  const hidden = value.hidden === true
  const inherits = parseCmakeList(value.inherits, `${label} inheritance`)
  const displayName = boundedText(value.displayName, 200) ?? value.name
  const description = boundedText(value.description) ?? ''
  const generator = value.generator === undefined ? null : boundedText(value.generator, 120)
  const binaryDir = value.binaryDir === undefined ? null : boundedText(value.binaryDir, CMAKE_PRESET_LIMITS.text)
  const toolchainFile = value.toolchainFile === undefined ? null : boundedText(value.toolchainFile, CMAKE_PRESET_LIMITS.text)
  const configurationText = value.configuration === undefined ? null : boundedText(value.configuration, 120)
  const configurePreset = value.configurePreset === undefined ? null : validName(value.configurePreset) ? value.configurePreset : null
  const targets = parseCmakeList(value.targets, `${label} targets`)
  const cacheResult = parseCache(value.cacheVariables, notes)
  const environment = value.environment
  let environmentKeys = 0
  if (environment !== undefined) {
    if (!record(environment)) notes.push('The environment field is not an object; the preset is not selectable.')
    else environmentKeys = Math.min(Object.keys(environment).length, CMAKE_PRESET_LIMITS.environmentKeys)
  }
  const condition = value.condition
  const hasCondition = condition !== undefined
  if (hasCondition && !record(condition) && typeof condition !== 'boolean') notes.push('The condition field is not an object/boolean; the preset is not selectable.')
  if (value.generator !== undefined && generator === null) notes.push('The generator field is not valid bounded text.')
  if (value.binaryDir !== undefined && binaryDir === null) notes.push('The binaryDir field is not valid bounded text.')
  if (value.configurePreset !== undefined && configurePreset === null) notes.push('The configurePreset reference is invalid.')
  if (configurationText !== null && configurationText !== 'Debug' && configurationText !== 'Release') notes.push(`Configuration "${configurationText.slice(0, 80)}" is outside the verified Debug/Release subset.`)
  const invalidChoice = Object.keys(value).some((key) => !allowed.has(key)) ||
    environment !== undefined && !record(environment) ||
    hasCondition && !record(condition) && typeof condition !== 'boolean' ||
    value.generator !== undefined && generator === null ||
    value.binaryDir !== undefined && binaryDir === null ||
    value.configurePreset !== undefined && configurePreset === null ||
    !cacheResult.supported
  const cacheC = cacheResult.cache.CMAKE_C_COMPILER ?? null
  const cacheCxx = cacheResult.cache.CMAKE_CXX_COMPILER ?? null
  const unresolvedCompiler = [cacheC, cacheCxx].some((entry) => entry !== null && /\$(?:env|penv|\{)/u.test(entry))
  const cacheConfiguration = cacheResult.cache.CMAKE_BUILD_TYPE
  const cacheConfigurations = (cacheResult.cache.CMAKE_CONFIGURATION_TYPES ?? '').split(';').filter((entry) => entry.length > 0).slice(0, 16)
  return {
    name: value.name,
    displayName,
    description,
    hidden,
    supported: supportedByVersion && !invalidChoice,
    sourceFile,
    fileVersion: version,
    inherits,
    generator,
    buildDirectory: binaryDir,
    configuration: configurationText === 'Debug' || configurationText === 'Release'
      ? configurationText
      : cacheConfiguration === 'Debug' || cacheConfiguration === 'Release' ? cacheConfiguration : null,
    configurations: cacheConfigurations,
    configurePreset,
    targets,
    compilerC: cacheC,
    compilerCxx: cacheCxx,
    toolchainFile,
    cacheVariableNames: cacheResult.names.slice(0, 256),
    environmentKeys,
    hasCondition,
    notes: notes.slice(0, 24),
    cache: cacheResult.cache,
    unresolvedCompiler
  }
}

interface ParsedFile { includes:string[]; file: PresetFile; version: number; configure: CmakePresetDefinition[]; build: CmakePresetDefinition[]; test: CmakePresetDefinition[]; notes: string[] }
function readPresetFile(root: string, sourceDirectory: string, file: PresetFile): ParsedFile | null {
  const requested = join(sourceDirectory, file)
  if (!existsSync(requested)) return null
  let safe: string
  try { safe = cmakeConfinedPath(root, requested) } catch { return fail('E-CMAKE-PRESET-PATH', `${file} resolves outside the owning workspace.`) }
  let info
  try { info = statSync(safe) } catch { return fail('E-CMAKE-PRESET-INVALID', `${file} is not readable.`) }
  if (!info.isFile() || info.size > CMAKE_PRESET_LIMITS.fileBytes) return fail('E-CMAKE-PRESET-LIMIT', `${file} is not a bounded regular file (max ${CMAKE_PRESET_LIMITS.fileBytes} bytes).`)
  let value: unknown
  try { value = JSON.parse(readFileSync(safe, 'utf8')) } catch { return fail('E-CMAKE-PRESET-INVALID', `${file} is not valid JSON.`) }
  if (!record(value)) return fail('E-CMAKE-PRESET-INVALID', `${file} must contain a JSON object.`)
  const version = value.version
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1 || version > 1_000) throw new CmakePresetError('E-CMAKE-PRESET-INVALID', `${file} has no valid integer schema version.`)
  const notes: string[] = []
  for (const key of Object.keys(value)) {
    if (!FILE_FIELDS.has(key)) notes.push(`${file}: unsupported top-level field "${key.slice(0, 80)}" is not evaluated by this subset.`)
  }
  const includes:string[]=[]
  if (value.include !== undefined) {
    if (version < 4 || !Array.isArray(value.include) || value.include.length>CMAKE_PRESET_LIMITS.files)
      return fail('E-CMAKE-PRESET-INCLUDE','Use a preset schema of at least 4 and at most 32 included files.')
    for(const item of value.include) {
      if(typeof item!=='string' || item.length>512 || !/\.json$/iu.test(item) || /^[/\\]|[:$\x00-\x1f]/u.test(item))
        return fail('E-CMAKE-PRESET-INCLUDE','Use literal relative paths to JSON files inside this workspace.')
      includes.push(item)
    }
  }
  if (version > CMAKE_PRESET_SCHEMA_MAX) notes.push(`${file}: schema version ${version} exceeds the verified maximum ${CMAKE_PRESET_SCHEMA_MAX}.`)
  const parseKind = (kind: CmakePresetKind, key: string): CmakePresetDefinition[] => {
    const list: unknown = value[key]
    if (list === undefined) return []
    if (!Array.isArray(list)) throw new CmakePresetError('E-CMAKE-PRESET-INVALID', `${file}: ${key} must be an array.`)
    if (list.length > CMAKE_PRESET_LIMITS.presetsPerKind) throw new CmakePresetError('E-CMAKE-PRESET-LIMIT', `${file}: ${key} exceeds ${CMAKE_PRESET_LIMITS.presetsPerKind} entries.`)
    return list.map((entry: unknown, index: number) => parsePreset(kind, entry, file, version, index))
  }
  return { includes, file, version, configure: parseKind('configure', 'configurePresets'), build: parseKind('build', 'buildPresets'), test: parseKind('test', 'testPresets'), notes }
}

/** Passive read. Never spawns a process or writes a file. */
export function readCmakePresets(root: string, project: string): CmakePresetCatalogModel {
  const sourceDirectory: string = (() => {
    try { return cmakeConfinedPath(root, project || '.') } catch { return fail('E-CMAKE-PRESET-PROJECT', 'The CMake project directory is not confined to this workspace.') }
  })()
  const parsed:ParsedFile[]=[]
  const visiting=new Set<string>()
  const visibleFiles=new Map<string,Set<string>>()
  function visit(requested:string):Set<string>{
    let path:string
    try { path=cmakeConfinedPath(root,requested) }
    catch { return fail('E-CMAKE-PRESET-PATH','A preset include is missing or resolves outside the workspace.') }
    const file=relative(sourceDirectory,path).split(sep).join('/')
    if(file.length>512) return fail('E-CMAKE-PRESET-LIMIT','Preset include path is too long.')
    if(visiting.has(file)) return fail('E-CMAKE-PRESET-CYCLE','Circular preset file include at '+file)
    const prior=visibleFiles.get(file)
    if(prior)return prior
    if(parsed.length>=CMAKE_PRESET_LIMITS.files) return fail('E-CMAKE-PRESET-LIMIT','Preset graph exceeds 32 files.')
    const data=readPresetFile(root,sourceDirectory,file)
    if(!data)return fail('E-CMAKE-PRESET-INCLUDE','Included file disappeared. Refresh presets.')
    visiting.add(file)
    parsed.push(data)
    const visible=new Set([file])
    // User presets implicitly include project presets, never the reverse.
    if(file==='CMakeUserPresets.json' && existsSync(join(sourceDirectory,'CMakePresets.json')))
      for(const item of visit(join(sourceDirectory,'CMakePresets.json')))visible.add(item)
    for(const child of data.includes){
      const nested=resolve(dirname(path),child)
      for(const item of visit(nested))visible.add(item)
    }
    visiting.delete(file)
    visibleFiles.set(file,visible)
    return visible
  }
  for(const name of ['CMakePresets.json','CMakeUserPresets.json']){
    const path=join(sourceDirectory,name)
    if(existsSync(path))visit(path)
  }
  const notes = parsed.flatMap((entry) => entry.notes)
  const files = parsed.map((entry) => entry.file)
  const versions = parsed.map((entry) => entry.version)
  const versionsSupported = versions.every((version) => version <= CMAKE_PRESET_SCHEMA_MAX)
  if (parsed.length === 0) notes.push('No CMakePresets.json or CMakeUserPresets.json was found at the project root; the explicit configure/build workflow remains active.')
  const unions: Record<CmakePresetKind, CmakePresetDefinition[]> = { configure: [], build: [], test: [] }
  for (const entry of parsed) {
    unions.configure.push(...entry.configure)
    unions.build.push(...entry.build)
    unions.test.push(...entry.test)
  }
  for (const kind of ['configure', 'build', 'test'] as const) {
    if(unions[kind].length>CMAKE_PRESET_LIMITS.presetsPerKind) fail('E-CMAKE-PRESET-LIMIT','Combined preset list exceeds 100 entries per kind.')
    const counts = new Map<string, number>()
    for (const preset of unions[kind]) counts.set(preset.name, (counts.get(preset.name) ?? 0) + 1)
    unions[kind] = unions[kind].map((preset) => counts.get(preset.name)! > 1 ? {
      ...preset,
      supported: false,
      notes: [...preset.notes, 'The same preset name is declared more than once across preset files. Nothing is overwritten and this name is not selectable.'].slice(0, 24)
    } : preset)
    if ([...counts.values()].some((count) => count > 1)) notes.push(`Duplicate ${kind} preset names exist across CMakePresets.json/CMakeUserPresets.json; the ambiguous names are disabled and no file is modified.`)
  }
  return {
    project: safeWorkspaceRelative(relative(root, sourceDirectory)),
    sourcePath: sourceDirectory,
    sourceDirectory: safeWorkspaceRelative(relative(root, sourceDirectory)),
    files,
    versions,
    visibleFiles,
    supported: versionsSupported,
    configure: unions.configure.slice(0, CMAKE_PRESET_LIMITS.presetsPerKind),
    build: unions.build.slice(0, CMAKE_PRESET_LIMITS.presetsPerKind),
    test: unions.test.slice(0, CMAKE_PRESET_LIMITS.presetsPerKind),
    notes: [...new Set(notes)].slice(0, 32)
  }
}

export function publicCmakePresetCatalog(model: CmakePresetCatalogModel): CmakePresetCatalog {
  const clean = (preset: CmakePresetDefinition): CmakePresetSummary => ({
    name: preset.name, displayName: preset.displayName, description: preset.description, hidden: preset.hidden,
    supported: preset.supported, sourceFile: preset.sourceFile, fileVersion: preset.fileVersion,
    inherits: [...preset.inherits], generator: preset.generator, buildDirectory: preset.buildDirectory,
    configuration: preset.configuration, configurations: [...preset.configurations], configurePreset: preset.configurePreset,
    targets: [...preset.targets], compilerC: preset.compilerC, compilerCxx: preset.compilerCxx,
    toolchainFile: preset.toolchainFile, cacheVariableNames: [...preset.cacheVariableNames],
    environmentKeys: preset.environmentKeys, hasCondition: preset.hasCondition, notes: [...preset.notes]
  })
  return {
    project: model.project, sourceDirectory: model.sourceDirectory, files: [...model.files], versions: [...model.versions],
    supported: model.supported, configure: model.configure.map(clean), build: model.build.map(clean), test: model.test.map(clean),
    notes: [...model.notes], available: { configure: null, build: null, test: null }, refreshError: null
  }
}

interface MacroContext { sourceDirectory: string; presetName: string; generator: string | null }
function expandMacros(value: string, context: MacroContext): { value: string; unresolved: string[] } {
  const unresolved: string[] = []
  let result = value
  const values: Record<string, string | null> = {
    sourceDir: context.sourceDirectory,
    sourceParentDir: dirname(context.sourceDirectory),
    sourceDirName: basename(context.sourceDirectory),
    presetName: context.presetName,
    generator: context.generator,
    dollar: '$',
    pathListSep: process.platform === 'win32' ? ';' : ':'
  }
  result = result.replace(/\$\{([A-Za-z]+)\}/gu, (match, key: string) => {
    const replacement = key in values ? values[key] : undefined
    if (replacement === null || replacement === undefined) { unresolved.push(match.slice(0, 80)); return match }
    return replacement
  })
  if (/\$(?:env|penv)\{[^}]*\}/u.test(result)) unresolved.push('environment macro')
  if (/\$\{/u.test(result) || /\$</u.test(result)) unresolved.push('unsupported macro')
  return { value: result, unresolved: [...new Set(unresolved)] }
}

interface MergedDefinition {
  readonly leaf: CmakePresetDefinition
  readonly generator: string | null
  readonly binaryDirRaw: string | null
  readonly configuration: 'Debug' | 'Release' | null
  readonly configurations: string[]
  readonly configurePreset: string | null
  readonly targets: string[]
  readonly toolchainFile: string | null
  readonly cache: Record<string, string>
  readonly environmentKeys: number
  readonly hasCondition: boolean
  readonly notes: string[]
}
function chainFor(model: CmakePresetCatalogModel, kind: CmakePresetKind, name: string, stack: readonly string[], budget={remaining:1024}): CmakePresetDefinition[] {
  if(--budget.remaining<0) fail('E-CMAKE-PRESET-LIMIT','Preset inheritance expands to too many entries.')
  if (stack.length > CMAKE_PRESET_LIMITS.depth) fail('E-CMAKE-PRESET-DEPTH', 'Preset inheritance exceeds the verified depth limit.')
  if (stack.includes(name)) fail('E-CMAKE-PRESET-CYCLE', `Preset inheritance is cyclic at "${name.slice(0, 120)}".`)
  const matches = model[kind].filter((preset) => preset.name === name)
  if (matches.length === 0) fail('E-CMAKE-PRESET-PARENT', `Preset parent "${name.slice(0, 120)}" is missing from the loaded preset files.`)
  if (matches.length > 1) fail('E-CMAKE-PRESET-DUPLICATE', `Preset "${name.slice(0, 120)}" is declared more than once; no file is overwritten and the ambiguous name cannot run.`)
  const preset = matches[0]!
  if (!preset.supported) fail('E-CMAKE-PRESET-UNSUPPORTED', `Preset "${name.slice(0, 120)}" uses an unsupported schema version/field or is hidden. ${preset.notes.join(' ').slice(0, 1_000)}`)
  // CMake gives earlier parents priority. The merge below applies the
  // last value, so traverse parents right-to-left without mutating the catalog.
  const chains = [...preset.inherits].reverse().map(parent=>{
    const chain=chainFor(model,kind,parent,[...stack,name],budget)
    const visible=model.visibleFiles?.get(preset.sourceFile)
    if(visible && !visible.has(chain[chain.length-1]!.sourceFile))
      fail('E-CMAKE-PRESET-PARENT','The parent preset is defined in a file that this preset does not include.')
    return chain
  })
  return [...chains.flat(), preset]
}
function mergeChain(chain: readonly CmakePresetDefinition[]): MergedDefinition {
  let generator: string | null = null
  let binaryDirRaw: string | null = null
  let configuration: 'Debug' | 'Release' | null = null
  let configurations: string[] = []
  let configurePreset: string | null = null
  let targets: string[] = []
  let toolchainFile: string | null = null
  let environmentKeys = 0
  let hasCondition = false
  const cache: Record<string, string> = {}
  const notes: string[] = []
  for (const preset of chain) {
    if (preset.generator !== null) generator = preset.generator
    if (preset.buildDirectory !== null) binaryDirRaw = preset.buildDirectory
    if (preset.configuration !== null) configuration = preset.configuration
    if (preset.configurations.length > 0) configurations = [...preset.configurations]
    if (preset.configurePreset !== null) configurePreset = preset.configurePreset
    if (preset.targets.length > 0) targets = [...preset.targets]
    if (preset.toolchainFile !== null) toolchainFile = preset.toolchainFile
    environmentKeys += preset.environmentKeys
    hasCondition ||= preset.hasCondition
    Object.assign(cache, preset.cache)
    notes.push(...preset.notes)
  }
  const buildType = cache.CMAKE_BUILD_TYPE
  if (buildType === 'Debug' || buildType === 'Release') configuration = buildType
  const types = cache.CMAKE_CONFIGURATION_TYPES
  if (types !== undefined && types.trim().length > 0) configurations = types.split(';').filter((entry) => entry.length > 0).slice(0, 16)
  return { leaf: chain[chain.length - 1]!, generator, binaryDirRaw, configuration, configurations, configurePreset, targets, toolchainFile, cache, environmentKeys, hasCondition, notes: [...new Set(notes)].slice(0, 24) }
}

function resolveDefinition(root: string, model: CmakePresetCatalogModel, kind: CmakePresetKind, name: string): ResolvedCmakePreset {
  const chain = chainFor(model, kind, name, [])
  const leaf = chain[chain.length - 1]!
  if (leaf.hidden) fail('E-CMAKE-PRESET-HIDDEN', `Preset "${name.slice(0, 120)}" is hidden and cannot be selected directly.`)
  const merged = mergeChain(chain)
  const macro = (value: string): string => {
    const expanded = expandMacros(value, { sourceDirectory: model.sourcePath, presetName: leaf.name, generator: merged.generator })
    if (expanded.unresolved.length > 0) fail('E-CMAKE-PRESET-MACRO', `Preset "${name.slice(0, 120)}" uses an unsupported or environment-dependent macro in a build-affecting field: ${expanded.unresolved.join(', ')}.`)
    return expanded.value
  }
  const generator = merged.generator
  if (kind !== 'configure') {
    const configureName = merged.configurePreset
    if (configureName === null) return fail('E-CMAKE-PRESET-CONFIGURATION', `${kind} preset "${name.slice(0, 120)}" does not declare or inherit a configurePreset.`)
    const configure = resolveDefinition(root, model, 'configure', configureName)
    const visible = model.visibleFiles?.get(leaf.sourceFile)
    if (visible && !model.configure.some(c=>c.name===configureName && visible.has(c.sourceFile)))
      fail('E-CMAKE-PRESET-CONFIGURATION','The configure preset is not visible from this preset file.')
    return {
      ...configure,
      kind,
      name: leaf.name,
      displayName: leaf.displayName,
      configuration: merged.configuration ?? configure.configuration,
      configurePreset: configure.name,
      targets: merged.targets.slice(0, CMAKE_PRESET_LIMITS.targets),
      notes: [...new Set([...configure.notes, ...merged.notes])].slice(0, 24)
    }
  }
  if (merged.binaryDirRaw === null) fail('E-CMAKE-PRESET-BINARY-DIR', `Preset "${name.slice(0, 120)}" does not declare a binaryDir. SXCLAW's verified subset needs that directory to associate project metadata and artifacts; CMake's implicit directory is not guessed.`)
  const binaryDir = macro(merged.binaryDirRaw as string)
  const absolute = isAbsolute(binaryDir) ? resolve(binaryDir) : resolve(model.sourcePath, binaryDir)
  const confined: string = (() => {
    try { return cmakeConfinedPath(root, absolute, true) } catch { return fail('E-CMAKE-PRESET-PATH', `Preset "${name.slice(0, 120)}" build directory is outside the owning workspace or resolves through an unsafe link.`) }
  })()
  if (!inside(realpathSync(root), confined)) fail('E-CMAKE-PRESET-PATH', `Preset "${name.slice(0, 120)}" build directory is outside the owning workspace.`)
  const compilerValue = (key: string): string | null => {
    const raw = merged.cache[key]
    if (raw === undefined) return null
    const expanded = expandMacros(raw, { sourceDirectory: model.sourcePath, presetName: leaf.name, generator })
    return expanded.unresolved.length === 0 ? expanded.value : null
  }
  const compilerC = compilerValue('CMAKE_C_COMPILER')
  const compilerCxx = compilerValue('CMAKE_CXX_COMPILER')
  const unresolvedCompiler = (merged.cache.CMAKE_C_COMPILER !== undefined && compilerC === null) || (merged.cache.CMAKE_CXX_COMPILER !== undefined && compilerCxx === null)
  const configuration = merged.configuration
  const notes = [...merged.notes]
  if (merged.hasCondition) notes.push('This preset declares a condition; CMake evaluates it during the explicit command.')
  return {
    kind, name: leaf.name, displayName: leaf.displayName, generator,
    buildDirectory: confined,
    buildDirectoryRel: safeWorkspaceRelative(relative(realpathSync(root), confined)),
    configuration, configurations: merged.configurations, configurePreset: merged.configurePreset,
    targets: merged.targets.slice(0, CMAKE_PRESET_LIMITS.targets),
    compilerC, compilerCxx,
    toolchainFile: merged.toolchainFile === null ? null : expandMacros(merged.toolchainFile, { sourceDirectory: model.sourcePath, presetName: leaf.name, generator }).value,
    environmentKeys: merged.environmentKeys, hasCondition: merged.hasCondition, notes: [...new Set(notes)].slice(0, 24)
  }
}

export function resolveCmakePreset(root: string, model: CmakePresetCatalogModel, kind: CmakePresetKind, name: string): ResolvedCmakePreset {
  return resolveDefinition(root, model, kind, name)
}

/** The selected configure preset, even when only a build/test preset is named. */
export function selectedConfigurePreset(root: string, model: CmakePresetCatalogModel, preferences: DevelopmentPreferences): ResolvedCmakePreset | null {
  let name = preferences.configurePreset
  if (name === '') {
    if (preferences.buildPreset !== '') name = resolveDefinition(root, model, 'build', preferences.buildPreset).configurePreset ?? ''
    else if (preferences.testPreset !== '') name = resolveDefinition(root, model, 'test', preferences.testPreset).configurePreset ?? ''
  }
  if (name === '') return null
  return resolveDefinition(root, model, 'configure', name)
}

export function selectedBuildPreset(root: string, model: CmakePresetCatalogModel, preferences: DevelopmentPreferences): ResolvedCmakePreset | null {
  return preferences.buildPreset === '' ? null : resolveDefinition(root, model, 'build', preferences.buildPreset)
}
export function selectedTestPreset(root: string, model: CmakePresetCatalogModel, preferences: DevelopmentPreferences): ResolvedCmakePreset | null {
  return preferences.testPreset === '' ? null : resolveDefinition(root, model, 'test', preferences.testPreset)
}

function normalizedCompiler(value: string, sourceDirectory: string): string {
  let absolute = isAbsolute(value) ? resolve(value) : resolve(sourceDirectory, value)
  try { absolute = realpathSync.native(absolute) } catch { /* a declared-but-missing compiler still compares lexically */ }
  return pathKey(absolute)
}
/** Refuse a selected kit that contradicts a preset compiler/toolchain file. */
export function cmakePresetKitConflict(
  preset: ResolvedCmakePreset,
  preferences: DevelopmentPreferences,
  environment: Readonly<Record<string, string>>,
  sourceDirectory: string
): string | null {
  if (preferences.kit === 'auto') return null
  if (preset.toolchainFile !== null) return `Preset "${preset.name}" declares a toolchain file, so the selected ${preferences.kit} kit cannot be verified. Choose the automatic kit or a preset without a toolchain file; no compiler is substituted.`
  const expectedC = environment.CC
  const expectedCxx = environment.CXX
  if (expectedC === undefined && expectedCxx === undefined) return `The selected ${preferences.kit} kit has no validated C/C++ compiler in the composed environment. Revalidate it in Environment.`
  if (preset.compilerCxx !== null && expectedCxx !== undefined && normalizedCompiler(preset.compilerCxx, sourceDirectory) !== normalizedCompiler(expectedCxx, sourceDirectory)) return `Preset "${preset.name}" pins CMAKE_CXX_COMPILER to a different compiler than the selected ${preferences.kit} kit. Keep the preset and choose a matching kit, or clear the kit; the compiler is not substituted.`
  if (preset.compilerC !== null && expectedC !== undefined && normalizedCompiler(preset.compilerC, sourceDirectory) !== normalizedCompiler(expectedC, sourceDirectory)) return `Preset "${preset.name}" pins CMAKE_C_COMPILER to a different compiler than the selected ${preferences.kit} kit. Keep the preset and choose a matching kit, or clear the kit; the compiler is not substituted.`
  if ((preset.compilerC !== null && expectedC === undefined) || (preset.compilerCxx !== null && expectedCxx === undefined)) return `Preset "${preset.name}" pins a compiler, but the selected ${preferences.kit} kit has no corresponding validated compiler. Revalidate the kit or use the automatic selection.`
  return null
}

export function planCmakePresetExecution(
  root: string,
  model: CmakePresetCatalogModel,
  preferences: DevelopmentPreferences,
  environment: Readonly<Record<string, string>>,
  action: 'configure' | 'build' | 'test' | 'run' | 'clean' | 'rebuild'
): CmakePresetExecutionPlan | null {
  const configure = selectedConfigurePreset(root, model, preferences)
  if (configure === null) return null
  const build = action === 'build' || action === 'rebuild' ? selectedBuildPreset(root, model, preferences) : null
  const test = action === 'test' ? selectedTestPreset(root, model, preferences) : null
  if (build !== null && build.configurePreset !== configure.name) fail('E-CMAKE-PRESET-CONFLICT', `Build preset "${build.name}" belongs to configure preset "${build.configurePreset ?? '(none)'}", not the selected "${configure.name}".`)
  if (test !== null && test.configurePreset !== configure.name) fail('E-CMAKE-PRESET-CONFLICT', `Test preset "${test.name}" belongs to configure preset "${test.configurePreset ?? '(none)'}", not the selected "${configure.name}".`)
  const kitConflict = cmakePresetKitConflict(configure, preferences, environment, model.sourcePath)
  if (kitConflict !== null) fail('E-CMAKE-PRESET-KIT', kitConflict)
  if (configure.configuration !== null && configure.configuration !== preferences.configuration) fail('E-CMAKE-PRESET-CONFIGURATION', `Preset "${configure.name}" configures ${configure.configuration}, but the saved project configuration is ${preferences.configuration}. Select the matching configuration; a different build is not substituted.`)
  if (build !== null && build.configuration !== null && build.configuration !== preferences.configuration) fail('E-CMAKE-PRESET-CONFIGURATION', `Build preset "${build.name}" builds ${build.configuration}, not ${preferences.configuration}.`)
  if (test !== null && test.configuration !== null && test.configuration !== preferences.configuration) fail('E-CMAKE-PRESET-CONFIGURATION', `Test preset "${test.name}" tests ${test.configuration}, not ${preferences.configuration}.`)
  return { configure, build, test }
}

export interface PresetCommand { readonly label: string; readonly argv: string[]; readonly buildDirectory: string }
export function presetConfigureCommand(preset: ResolvedCmakePreset, projectName: string): PresetCommand {
  return { label: `Configure ${projectName} (${preset.displayName})`, argv: ['cmake', '--preset', preset.name], buildDirectory: preset.buildDirectoryRel }
}
export function presetBuildCommand(preset: ResolvedCmakePreset, projectName: string, rebuild: boolean): PresetCommand {
  return {
    label: `${rebuild ? 'Rebuild' : 'Build'} ${projectName} (${preset.displayName})`,
    argv: ['cmake', '--build', '--preset', preset.name, ...(rebuild ? ['--clean-first'] : [])],
    buildDirectory: preset.buildDirectoryRel
  }
}
export function presetTestCommand(preset: ResolvedCmakePreset, projectName: string): PresetCommand {
  return { label: `Test ${projectName} (${preset.displayName})`, argv: ['ctest', '--preset', preset.name, '--no-tests=error'], buildDirectory: preset.buildDirectoryRel }
}

interface CacheFacts { home: string | null; generator: string | null; buildType: string | null; configurations: string[]; compilerC: string | null; compilerCxx: string | null }
function readCacheFacts(buildDirectory: string): CacheFacts {
  const file = join(buildDirectory, 'CMakeCache.txt')
  if (!existsSync(file)) fail('E-CMAKE-PRESET-NOT-CONFIGURED', 'The preset build directory has no CMakeCache.txt yet. Run Configure first.')
  let text: string
  try {
    if (!statSync(file).isFile() || statSync(file).size > 4 * 1024 * 1024) fail('E-CMAKE-PRESET-INVALID', 'CMakeCache.txt is not a bounded file.')
    text = readFileSync(file, 'utf8')
  } catch (error) { if (error instanceof CmakePresetError) throw error; return fail('E-CMAKE-PRESET-INVALID', 'CMakeCache.txt could not be read.') }
  const field = (name: string): string | null => new RegExp(`^${name}:(?:INTERNAL|FILEPATH|STRING|BOOL)=(.+)$`, 'mu').exec(text)?.[1]?.trim() ?? null
  const types = field('CMAKE_CONFIGURATION_TYPES')
  return {
    home: field('CMAKE_HOME_DIRECTORY'), generator: field('CMAKE_GENERATOR'),
    buildType: field('CMAKE_BUILD_TYPE'), configurations: types === null ? [] : types.split(';').filter((entry) => entry.length > 0).slice(0, 16),
    compilerC: field('CMAKE_C_COMPILER'), compilerCxx: field('CMAKE_CXX_COMPILER')
  }
}

/** Verify the real cache after Configure before trusting its File API metadata. */
export function verifyConfiguredPreset(
  root: string,
  preset: ResolvedCmakePreset,
  preferences: DevelopmentPreferences,
  environment: Readonly<Record<string, string>>,
  sourceDirectory: string
): string[] {
  const facts = readCacheFacts(preset.buildDirectory)
  if (facts.home === null) fail('E-CMAKE-PRESET-STALE', 'CMakeCache.txt does not record its source directory; the build directory is not trusted.')
  const home: string = (() => {
    try { return realpathSync(facts.home as string) } catch { return fail('E-CMAKE-PRESET-STALE', 'The configured source directory no longer exists.') }
  })()
  const source: string = (() => {
    try { return realpathSync(sourceDirectory) } catch { return fail('E-CMAKE-PRESET-STALE', 'The project source directory no longer exists.') }
  })()
  if (pathKey(home) !== pathKey(source)) fail('E-CMAKE-PRESET-STALE', 'The preset build directory was configured for a different source directory.')
  if (preset.generator !== null && facts.generator !== preset.generator) fail('E-CMAKE-PRESET-GENERATOR', `Preset "${preset.name}" declares generator "${preset.generator}", but the cache records "${facts.generator ?? '(none)'}".`)
  const kitConflict = cmakePresetKitConflict(preset, preferences, environment, sourceDirectory)
  if (kitConflict !== null) fail('E-CMAKE-PRESET-KIT', kitConflict)
  if (preferences.kit !== 'auto' && environment.CXX !== undefined) {
    if (facts.compilerCxx === null || normalizedCompiler(facts.compilerCxx, sourceDirectory) !== normalizedCompiler(environment.CXX, sourceDirectory)) fail('E-CMAKE-PRESET-KIT', 'The configured C++ compiler differs from the selected compiler kit. No stale metadata or artifact is accepted.')
  }
  if (facts.configurations.length > 0) {
    if (!facts.configurations.includes(preferences.configuration)) fail('E-CMAKE-PRESET-CONFIGURATION', `The configured multi-config build does not contain ${preferences.configuration}.`)
  } else if (facts.buildType === null || facts.buildType === '') {
    fail('E-CMAKE-PRESET-CONFIGURATION', 'This single-config preset did not set CMAKE_BUILD_TYPE. Add the intended Debug/Release value to the preset; SXCLAW does not reconstruct preset arguments.')
  } else if (facts.buildType !== preferences.configuration) {
    fail('E-CMAKE-PRESET-CONFIGURATION', `The configured build type is ${facts.buildType}, not ${preferences.configuration}.`)
  }
  const notes: string[] = []
  if (preset.hasCondition) notes.push('The preset condition was evaluated by CMake.')
  if (preset.environmentKeys > 0) notes.push('The preset environment was applied by CMake; values are not exposed to the renderer.')
  return notes
}

/** Explicit refresh only: CMake is the authority for selectable preset names.
 * CMake 3.31 does not accept `--format=json` for --list-presets, so the
 * supported plain listing is the baseline; JSON is still accepted for callers
 * on versions that provide it. */
export function parseCmakeListPresets(kind: CmakePresetKind, text: string): string[] {
  const names: string[] = []
  const push = (value: unknown): void => {
    if (!validName(value)) throw new CmakePresetError('E-CMAKE-PRESET-INVALID', `CMake --list-presets=${kind} returned an invalid preset name.`)
    if (!names.includes(value)) names.push(value)
  }
  const trimmed = text.trim()
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    let value: unknown
    try { value = JSON.parse(trimmed) } catch { throw new CmakePresetError('E-CMAKE-PRESET-INVALID', `CMake --list-presets=${kind} did not return valid JSON.`) }
    const key = `${kind}Presets`
    const list: unknown = record(value) ? value[key] : value
    if (!Array.isArray(list)) throw new CmakePresetError('E-CMAKE-PRESET-INVALID', `CMake --list-presets=${kind} JSON has no ${key} array.`)
    for (const entry of list) push(entry)
    return names.slice(0, 100)
  }
  for (const line of text.split(/\r?\n/u)) {
    const match = /^\s*"?(?<name>[A-Za-z0-9_.+-]+)"?\s*$/u.exec(line)
    if (match?.groups?.name !== undefined) push(match.groups.name)
  }
  return names.slice(0, 100)
}
