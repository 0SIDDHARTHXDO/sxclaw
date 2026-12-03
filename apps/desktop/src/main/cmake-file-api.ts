import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import type { DevelopmentModel, DevelopmentPreferences } from '@openassist/shared-contracts'

export class CmakeModelError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = 'CmakeModelError' }
}
const MAX_JSON_BYTES = 4 * 1024 * 1024
const within = (root: string, path: string): boolean => {
  const rel = relative(root, path)
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('../') && !rel.startsWith('..\\')
}
export function cmakeConfinedPath(root: string, path: string, allowMissing = false): string {
  const base = realpathSync(root); const absolute = resolve(base, path)
  if (!within(base, absolute)) throw new CmakeModelError('E-CMAKE-PATH', 'The CMake path is outside the owning workspace.')
  let existing = absolute
  while (!existsSync(existing)) {
    if (!allowMissing || dirname(existing) === existing) throw new CmakeModelError('E-CMAKE-PATH', 'The CMake path does not exist.')
    existing = dirname(existing)
  }
  if (!within(base, realpathSync(existing))) throw new CmakeModelError('E-CMAKE-PATH', 'A CMake path resolves outside the workspace through a link.')
  return existsSync(absolute) ? realpathSync(absolute) : absolute
}
const posix = (path: string): string => path.replace(/\\/gu, '/')
const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
function readJson(root: string, path: string): Record<string, unknown> {
  const file = cmakeConfinedPath(root, path)
  if (!statSync(file).isFile() || statSync(file).size > MAX_JSON_BYTES) throw new CmakeModelError('E-CMAKE-METADATA', 'CMake metadata is not a bounded JSON file.')
  const value: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!record(value)) throw new CmakeModelError('E-CMAKE-METADATA', 'CMake metadata is not a JSON object.')
  return value
}
function replyFile(root: string, directory: string, name: unknown): Record<string, unknown> {
  if (typeof name !== 'string' || name.length > 200 || basename(name) !== name || !/^[A-Za-z0-9_.-]+\.json$/u.test(name)) throw new CmakeModelError('E-CMAKE-METADATA', 'CMake reply contains an unsafe JSON file reference.')
  return readJson(root, join(directory, name))
}
export function cmakeBuildDirectory(project: string, preferences: Pick<DevelopmentPreferences, 'generator' | 'configuration'>): string {
  // Preserve R's build directory for auto mode; explicit generators get separate
  // configuration directories, so changing Ninja/VS or Debug/Release is non-destructive.
  if (preferences.generator === 'auto') return posix(join(project, 'build'))
  const generator = preferences.generator === 'Ninja' ? 'ninja' : preferences.generator === 'Ninja Multi-Config' ? 'ninja-multi' : 'vs2022'
  return posix(join(project, 'build', `sxclaw-${generator}-${preferences.configuration.toLowerCase()}`))
}
export interface CmakeFileModel {
  readonly source: string
  readonly buildDirectory: string
  readonly generator: string | null
  readonly configurations: readonly string[]
  readonly configured: boolean
  readonly compiler: string | null
  readonly targets: NonNullable<DevelopmentModel['targetDetails']>
  readonly compileCommands: string | null
  readonly notes: readonly string[]
}
export function readCmakeFileModel(root: string, project: string, preferences: Pick<DevelopmentPreferences, 'generator' | 'configuration'>, buildDirectoryOverride?: string): CmakeFileModel {
  const source = cmakeConfinedPath(root, project || '.')
  const buildDirectory = buildDirectoryOverride ?? cmakeBuildDirectory(project, preferences)
  const build = cmakeConfinedPath(root, buildDirectory, true)
  const cacheFile = join(build, 'CMakeCache.txt')
  let cache = ''
  if (existsSync(cacheFile)) {
    const safe = cmakeConfinedPath(root, cacheFile)
    if (statSync(safe).size > MAX_JSON_BYTES) throw new CmakeModelError('E-CMAKE-METADATA', 'CMakeCache is too large.')
    cache = readFileSync(safe, 'utf8')
  }
  const generator = /^CMAKE_GENERATOR:INTERNAL=(.+)$/mu.exec(cache)?.[1]?.trim() ?? null
  const home = /^CMAKE_HOME_DIRECTORY:INTERNAL=(.+)$/mu.exec(cache)?.[1]?.trim()
  if (home !== undefined && realpathSync(home).toLowerCase() !== source.toLowerCase()) throw new CmakeModelError('E-CMAKE-SOURCE', 'The selected build directory belongs to a different CMake source directory.')
  const configTypes = /^CMAKE_CONFIGURATION_TYPES:STRING=(.+)$/mu.exec(cache)?.[1]?.trim()
  const buildType = /^CMAKE_BUILD_TYPE:STRING=(.*)$/mu.exec(cache)?.[1]?.trim()
  const configurations = configTypes ? configTypes.split(';') : buildType ? [buildType] : []
  const compiler = /^CMAKE_CXX_COMPILER:(?:FILEPATH|STRING)=(.+)$/mu.exec(cache)?.[1]?.trim() ?? /^CMAKE_C_COMPILER:(?:FILEPATH|STRING)=(.+)$/mu.exec(cache)?.[1]?.trim() ?? null
  const targets: NonNullable<DevelopmentModel['targetDetails']> = []; const notes: string[] = []
  const reply = join(build, '.cmake', 'api', 'v1', 'reply')
  if (existsSync(reply)) {
    const dir = cmakeConfinedPath(root, reply)
    const indexes = readdirSync(dir).filter((n) => /^index-[A-Za-z0-9_.-]+\.json$/u.test(n)).sort().reverse()
    if (indexes.length > 0) {
      const index = replyFile(root, dir, indexes[0])
      const objects = Array.isArray(index.objects) ? index.objects.filter(record) : []
      const code = objects.find((o) => o.kind === 'codemodel' && record(o.version) && o.version.major === 2)
      if (code !== undefined) {
        const model = replyFile(root, dir, code.jsonFile)
        const paths = record(model.paths) ? model.paths : {}
        if (typeof paths.source !== 'string' || typeof paths.build !== 'string' || realpathSync(paths.source).toLowerCase() !== source.toLowerCase() || realpathSync(paths.build).toLowerCase() !== build.toLowerCase()) throw new CmakeModelError('E-CMAKE-SOURCE', 'CMake reply source/build identity does not match this project.')
        const configs = Array.isArray(model.configurations) ? model.configurations.filter(record).slice(0, 16) : []
        for (const config of configs) {
          if (config.name !== preferences.configuration && config.name !== '') continue
          const refs = Array.isArray(config.targets) ? config.targets.filter(record).slice(0, 100) : []
          for (const ref of refs) {
            if (targets.length >= 100) break
            const target = replyFile(root, dir, ref.jsonFile)
            if (typeof target.name !== 'string' || target.name.length > 120 || typeof target.id !== 'string' || target.id.length > 200 || typeof target.type !== 'string') continue
            const artifacts = Array.isArray(target.artifacts) ? target.artifacts.filter(record) : []
            const raw = artifacts.find((a) => typeof a.path === 'string')?.path
            let artifact: string | null = null
            if (typeof raw === 'string') {
              const absolute = cmakeConfinedPath(root, isAbsolute(raw) ? raw : join(build, raw), true)
              if (!within(build, absolute)) throw new CmakeModelError('E-CMAKE-ARTIFACT', 'CMake target artifact leaves the selected build directory.')
              artifact = posix(relative(root, absolute))
            }
            const sources: string[] = []
            for (const item of (Array.isArray(target.sources) ? target.sources.filter(record) : []).slice(0, 200)) {
              if (typeof item.path !== 'string') continue
              try { const file = cmakeConfinedPath(root, isAbsolute(item.path) ? item.path : join(source, item.path)); sources.push(posix(relative(root, file))) } catch { notes.push('A generated or external source is not exposed in the workspace tree.') }
            }
            targets.push({ id: target.id, name: target.name, type: target.type.slice(0, 100), configuration: typeof config.name === 'string' ? config.name : '', artifact, sources, dependencies: (Array.isArray(target.dependencies) ? target.dependencies.filter(record) : []).flatMap((d) => typeof d.id === 'string' && d.id.length <= 200 ? [d.id] : []).slice(0, 100), built: artifact !== null && existsSync(join(root, artifact)) && statSync(join(root, artifact)).isFile() })
          }
        }
      }
    }
  }
  if (cache && targets.length === 0) notes.push('No codemodel-v2 reply for this configuration. Configure to request actual target metadata.')
  const compileCommandsPath = join(build, 'compile_commands.json')
  const compileCommands = existsSync(compileCommandsPath) ? posix(relative(root, cmakeConfinedPath(root, compileCommandsPath))) : null
  return { source, buildDirectory, generator, configurations, configured: cache.length > 0, compiler, targets, compileCommands, notes: [...new Set(notes)].slice(0, 12) }
}
export function prepareCmakeQuery(root: string, project: string, preferences: Pick<DevelopmentPreferences, 'generator' | 'configuration'>, buildDirectoryOverride?: string): void {
  const directory = cmakeConfinedPath(root, join(buildDirectoryOverride ?? cmakeBuildDirectory(project, preferences), '.cmake/api/v1/query'), true)
  mkdirSync(directory, { recursive: true })
  cmakeConfinedPath(root, directory)
  for (const name of ['codemodel-v2', 'cache-v2']) {
    const path = join(directory, name)
    if (!existsSync(path)) writeFileSync(path, '', { flag: 'wx' })
  }
}
export function cmakeTargetArtifact(root: string, model: CmakeFileModel, name: string): { executable: string; sources: string[] } {
  const candidates = model.targets.filter((t) => t.type === 'EXECUTABLE' && (name === '' || t.name === name))
  if (candidates.length !== 1) throw new CmakeModelError('E-CMAKE-TARGET', candidates.length === 0 ? 'No runnable target is present in this configuration.' : 'Select one executable target; multiple targets are available.')
  const target = candidates[0]!
  if (target.artifact === null || !target.built) throw new CmakeModelError('E-CMAKE-NO-BUILD', 'The selected target has not produced an executable. Build it first.')
  const executable = cmakeConfinedPath(root, target.artifact)
  const mtime = statSync(executable).mtimeMs
  for (const source of target.sources) if (statSync(cmakeConfinedPath(root, source)).mtimeMs > mtime) throw new CmakeModelError('E-CMAKE-STALE', 'A target source changed after its last build. Rebuild before running or debugging.')
  return { executable, sources: target.sources }
}
