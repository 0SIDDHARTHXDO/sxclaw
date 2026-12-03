import type { CodeTaskRun, DevelopmentPreferences, NativeReadiness, NativeReadinessRequest } from '@openassist/shared-contracts'
import { cmakeTargetArtifact, readCmakeFileModel } from './cmake-file-api'
import { readCmakePresets, selectedConfigurePreset } from './cmake-presets'
import { nativeCapabilityLevel } from './native-capability-level'
import { inspectNativeTools, normalizeProjectDirectory } from './native-debug'
import { probeNativeAdapter, type NativeAdapterProbe } from './native-adapter-probe'
import { inspectNativeDebugTarget, validateNativeDebugTarget } from './native-debug-validation'

export interface NativeReadinessContext {
  readonly workspaceRoot: string
  readonly preferences: DevelopmentPreferences
  readonly environment: Record<string, string>
  readonly trusted: boolean
  readonly latestBuild?: CodeTaskRun | null
  readonly probe?: typeof probeNativeAdapter
}
export async function nativeReadiness(input: NativeReadinessRequest, context: NativeReadinessContext): Promise<NativeReadiness> {
  const resolveTool = inspectNativeTools({ workspaceRoot: context.workspaceRoot, env: context.environment })
  const selectedId = input.adapterId ?? (resolveTool('lldb-dap') !== null ? 'lldb-dap' : resolveTool('gdb') !== null ? 'gdb' : null)
  const path = selectedId === null ? null : resolveTool(selectedId)
  const base: NativeReadiness = {
    level: 'not-installed', reason: 'No compatible native debugger is installed/selected. Choose an existing approved LLDB-DAP or GDB 14+ DAP build in Environment.', code: 'E-NATIVE-ADAPTER-MISSING',
    adapterId: selectedId, adapterPath: path, version: null, architecture: 'unknown', transport: null, transportVerified: false,
    configuration: context.preferences.configuration, target: input.target ?? (context.preferences.target || null), executable: input.executable ?? null,
    symbols: 'unknown', symbolsMatch: null, canLaunch: false, runtimeVerified: false, notes: []
  }
  let targetError: { code: string; message: string } | null = null
  try {
    let executable = input.executable
    if (executable === undefined) {
      const project = normalizeProjectDirectory(input.project)
      if (project === null) throw Object.assign(new Error('Choose a workspace-relative CMake project.'), { code: 'E-NATIVE-PROJECT' })
      const model = readCmakeFileModel(context.workspaceRoot, project, context.preferences, presetBuildDirectory(context.workspaceRoot, project, context.preferences))
      const compiler = context.environment.CXX ?? context.environment.CC
      if (model.compiler !== null && compiler !== undefined && model.compiler.replaceAll('\\', '/').toLowerCase() !== compiler.replaceAll('\\', '/').toLowerCase()) throw Object.assign(new Error('The selected compiler differs from this build directory. Configure a separate directory with the intended kit.'), { code: 'E-CMAKE-KIT-CHANGED' })
      const target = model.targets.find((entry) => entry.name === base.target)
      if (target !== undefined && target.type !== 'EXECUTABLE') throw Object.assign(new Error('The selected target is not an executable.'), { code: 'E-NATIVE-TARGET-NOT-EXECUTABLE' })
      const artifact = cmakeTargetArtifact(context.workspaceRoot, model, base.target ?? '')
      executable = artifact.executable
      base.target = target?.name ?? model.targets.find((entry) => entry.artifact !== null && entry.type === 'EXECUTABLE')?.name ?? base.target
    }
    const inspected = inspectNativeDebugTarget(context.workspaceRoot, executable)
    base.executable = inspected.executable
    base.architecture = inspected.architecture
    base.symbols = inspected.symbolFormat
    base.symbolsMatch = inspected.symbolsMatch
    base.notes.push(...inspected.notes)
    if (input.executable === undefined && context.preferences.configuration !== 'Debug') targetError = { code: 'E-NATIVE-DEBUG-CONFIGURATION', message: 'Select and build the Debug configuration before native debugger acceptance.' }
  } catch (error) {
    targetError = { code: errorCode(error, 'E-NATIVE-TARGET'), message: error instanceof Error ? error.message : 'The native target could not be validated.' }
  }
  if (context.latestBuild !== undefined && context.latestBuild !== null && context.latestBuild.state !== 'passed') targetError = { code: context.latestBuild.state === 'running' || context.latestBuild.state === 'queued' ? 'E-NATIVE-BUILD-ACTIVE' : 'E-NATIVE-BUILD', message: `The latest build for this configuration is ${context.latestBuild.state}. A successful rebuild is required; old output will not be debugged.` }
  if (targetError !== null) base.notes.push(targetError.message)
  if (path === null || selectedId === null) return base
  if (!context.trusted) return { ...base, level: 'detected', reason: 'Trust this workspace before validating or starting the native adapter.', code: 'IDE_WORKSPACE_UNTRUSTED' }
  const adapter: NativeAdapterProbe = await (context.probe ?? probeNativeAdapter)(selectedId, path, context.environment)
  base.adapterPath = adapter.path
  base.version = adapter.version
  base.transport = adapter.transportVerified ? 'stdio' : 'unsupported'
  base.transportVerified = adapter.transportVerified
  base.notes.push(adapter.note)
  if (!adapter.identityValid || !adapter.transportVerified) return { ...base, level: 'unsupported', reason: adapter.note, code: adapter.code ?? 'E-NATIVE-TRANSPORT-UNSUPPORTED' }
  if (targetError !== null) return { ...base, level: 'configured', reason: targetError.message, code: targetError.code }
  try {
    const validated = validateNativeDebugTarget(context.workspaceRoot, base.executable!, { adapterId: selectedId, adapterPath: path })
    base.notes = [...new Set([...base.notes, ...validated.notes])].slice(0, 30)
    base.symbols = validated.symbolFormat
    base.symbolsMatch = validated.symbolsMatch
    base.architecture = validated.architecture
  } catch (error) {
    return { ...base, level: 'unsupported', reason: error instanceof Error ? error.message : 'The native target is incompatible with the selected adapter.', code: errorCode(error, 'E-NATIVE-INCOMPATIBLE') }
  }
  return {
    ...base,
    level: nativeCapabilityLevel({ installed: true, identityValid: true, selected: true, transportVerified: true, targetCompatible: true, runtimeEvidence: false }),
    reason: 'Statically compatible; a native launch may be attempted. Breakpoints, locals and stepping have not been runtime verified.',
    code: null, canLaunch: true,
    notes: [...base.notes, 'A matching PDB identifies the executable/symbol pair; it does not prove this adapter can interpret the symbols.'].slice(0, 32)
  }
}
function errorCode(error: unknown, fallback: string): string {
  return error !== null && typeof error === 'object' && 'code' in error && typeof error.code === 'string' ? error.code : fallback
}
function presetBuildDirectory(root: string, project: string, preferences: DevelopmentPreferences): string | undefined {
  if (preferences.configurePreset === '' && preferences.buildPreset === '' && preferences.testPreset === '') return undefined
  const catalog = readCmakePresets(root, project)
  const configure = selectedConfigurePreset(root, catalog, preferences)
  if (configure === null) throw new Error('The selected build/test preset does not resolve to a configure preset.')
  return configure.buildDirectoryRel
}
