import { createHash } from 'node:crypto'
import { realpathSync, statSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CppIntelligence, DevelopmentPreferences } from '@openassist/shared-contracts'
import { resolveExecutable } from '@openassist/computer-use'
import { chooseCppCompilationDatabase, compilerDbForCmake, type CppCompilationDatabaseChoice } from './compilation-database'
import { readCmakePresets, selectedConfigurePreset, CmakePresetError } from './cmake-presets'
import { validateInstallation } from './toolchain-selections'

export class CppConfigurationError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = 'CppConfigurationError' }
}
export interface LspLaunchConfiguration {
  readonly fingerprint: string
  readonly args: readonly string[]
  readonly rootPath: string
  readonly project: string | null
  readonly watchFiles: readonly string[]
  readonly dispose?: () => void
  readonly current?: () => boolean
}
export interface CppConfigurationInput {
  readonly workspaceRoot: string
  readonly sourcePath: string
  readonly executable: string
  readonly environment: Readonly<Record<string, string>>
  readonly projectPreferences: (project: string) => DevelopmentPreferences
}
const identityCache = new Map<string, { at: number; promise: Promise<void> }>()
async function validateClangd(executable: string, environment: Readonly<Record<string, string>>): Promise<void> {
  const path = realpathSync(executable)
  const info = statSync(path)
  const key = createHash('sha256').update(JSON.stringify([path, info.size, info.mtimeMs, info.ctimeMs, Object.entries(environment).sort(([a], [b]) => a.localeCompare(b))])).digest('hex')
  const previous = identityCache.get(key)
  if (previous !== undefined && Date.now() - previous.at < 60_000) return await previous.promise
  const promise = validateInstallation('clangd', path, environment).then(() => undefined)
  identityCache.set(key, { at: Date.now(), promise })
  while (identityCache.size > 32) identityCache.delete(identityCache.keys().next().value!)
  try { await promise } catch (error) { identityCache.delete(key); throw error }
}
export function clangdConfiguration(input: CppConfigurationInput, choice: CppCompilationDatabaseChoice): LspLaunchConfiguration {
  if (choice.status !== 'ready' || choice.database === null || choice.fingerprint === null || choice.project === null) {
    throw new CppConfigurationError(`E-CPP-${choice.status.toUpperCase()}`, choice.notes.join(' ').slice(0, 1600) || 'A valid compilation database for this source and configuration is required.')
  }
  const executable = realpathSync(input.executable)
  const info = statSync(executable)
  const environment = Object.entries(input.environment).sort(([a], [b]) => a.localeCompare(b))
  const fingerprint = createHash('sha256').update(JSON.stringify([choice.fingerprint, executable, info.size, info.mtimeMs, environment])).digest('hex')
  return {
    fingerprint,
    args: ['--background-index', '--enable-config=false', `--compile-commands-dir=${choice.database.directory}`],
    rootPath: join(input.workspaceRoot, choice.project),
    project: choice.project,
    watchFiles: [join(input.workspaceRoot, choice.database.path), join(input.workspaceRoot, choice.project, 'CMakeLists.txt'), join(choice.database.directory, 'CMakeCache.txt')]
  }
}
export async function prepareClangdConfiguration(input: CppConfigurationInput): Promise<LspLaunchConfiguration> {
  const choice = chooseCppCompilationDatabase(input.workspaceRoot, input.sourcePath, { projectPreferences: input.projectPreferences })
  const configuration = clangdConfiguration(input, choice)
  await validateClangd(input.executable, input.environment)
  // A version probe is asynchronous; do not consume a database changed while it ran.
  const current = chooseCppCompilationDatabase(input.workspaceRoot, input.sourcePath, { projectPreferences: input.projectPreferences })
  const validated = clangdConfiguration(input, current)
  if (validated.fingerprint !== configuration.fingerprint) throw new CppConfigurationError('E-CPP-STALE', 'The compiler, environment or compilation database changed during validation. Retry after configuring finishes.')
  return snapshotClangdConfiguration(input, current)
}
export function snapshotClangdConfiguration(input: CppConfigurationInput, choice: CppCompilationDatabaseChoice): LspLaunchConfiguration {
  const validated = clangdConfiguration(input, choice)
  const database = choice.database!
  const path = realpathSync(join(input.workspaceRoot, database.path))
  const after = statSync(path)
  const bytes = JSON.stringify(database.entries.map((entry) => ({
    directory: entry.directory, file: join(input.workspaceRoot, entry.file),
    ...(entry.arguments === null ? {} : { arguments: entry.arguments }),
    ...(entry.command === null ? {} : { command: entry.command }),
    ...(entry.output === null ? {} : { output: entry.output })
  })))
  // clangd watches databases itself. Its snapshot contains the already validated
  // entries; command strings and argv stay verbatim, with no second unsafe read.
  const snapshot = mkdtempSync(join(tmpdir(), 'sxclaw-clangd-db-'))
  try { writeFileSync(join(snapshot, 'compile_commands.json'), bytes, { flag: 'wx', mode: 0o600 }) }
  catch (error) { rmSync(snapshot, { recursive: true, force: true }); throw error }
  let disposed = false
  return { ...validated, args: ['--background-index', '--enable-config=false', `--compile-commands-dir=${snapshot}`],
    current: () => {
      try { const now = statSync(path); return realpathSync(path) === path && now.size === after.size && now.mtimeMs === after.mtimeMs && now.ctimeMs === after.ctimeMs } catch { return false }
    },
    dispose: () => { if (disposed) return; disposed = true; rmSync(snapshot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) }
  }
}
export function cppIntelligenceStatus(input: {
  readonly workspaceRoot: string
  readonly project: string
  readonly file?: string
  readonly preferences: DevelopmentPreferences
  readonly environment: Record<string, string>
  readonly sessions: CppIntelligence['sessions']
}): CppIntelligence {
  let preferences: DevelopmentPreferences & { buildDirectory?: string } = input.preferences
  let presetNotes: string[] = []
  if (input.preferences.configurePreset !== '' || input.preferences.buildPreset !== '' || input.preferences.testPreset !== '') {
    try {
      const catalog = readCmakePresets(input.workspaceRoot, input.project)
      const configure = selectedConfigurePreset(input.workspaceRoot, catalog, input.preferences)
      if (configure === null) throw new CmakePresetError('E-CMAKE-PRESET-CONFIGURATION', 'The selected preset has no configure preset.')
      preferences = { ...preferences, buildDirectory: configure.buildDirectoryRel }
      presetNotes = [`Compilation database ownership follows configure preset "${configure.name}".`]
    } catch (error) {
      presetNotes = [`The selected CMake preset cannot be resolved: ${error instanceof Error ? error.message : String(error)}`]
    }
  }
  const choice = compilerDbForCmake(input.workspaceRoot, input.project, preferences, input.file)
  const clangdPath = resolveExecutable('clangd', { workspaceRoot: input.workspaceRoot, env: input.environment })
  const sessions = input.sessions.slice(0, 64)
  return {
    project: choice.project ?? input.project,
    configuration: choice.configuration ?? preferences.configuration,
    generator: choice.generator,
    databaseStatus: choice.status,
    databasePath: choice.database?.path ?? null,
    databaseFingerprint: choice.fingerprint,
    entries: choice.database?.entries.length ?? 0,
    clangdPath,
    state: clangdPath === null ? 'not-installed' : choice.status !== 'ready' ? 'unsupported' : sessions.some((session) => session.state === 'ready') ? 'connected' : 'configured',
    runtimeVerified: false,
    sessions,
    notes: [...choice.notes, ...presetNotes, ...(clangdPath === null ? ['clangd is not installed/selected. Choose an existing approved clangd executable in Environment; nothing is downloaded.'] : ['Executable identity is checked before activation. A connection does not prove correct MSVC semantic analysis.']), 'Recorded MSVC arguments and include paths are not rewritten. Workspace clangd configuration and compiler query-driver execution are disabled.', 'Real completion, definition and diagnostic acceptance requires an installed language server and a functional project test.'].slice(0, 32)
  }
}
