import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path'
import {
  TOOLCHAIN_PREFERENCES_KEY, toolchainPreferencesSchema, toolchainRoleSchema, toolchainExecutableKey,
  type ToolchainPreferences, type ToolchainRole, type ToolchainScope, type ToolchainSelectionRecord,
  type ToolchainSelectionState
} from '@openassist/shared-contracts'
import { sanitiseEnv } from './process-utils'
import { binaryArchitecture, nativeExecutableArchitecture, probeNativeAdapter, runBoundedToolProbe as probe } from './native-adapter-probe'
export { binaryArchitecture } from './native-adapter-probe'
import type { EnvironmentSettingsStore } from './environment-service'

export class ToolchainSelectionError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = 'ToolchainSelectionError' }
}
const invalid = (message: string): never => { throw new ToolchainSelectionError('E-TOOLCHAIN-PATH', message) }
const failStale = (role: string): never => { throw new ToolchainSelectionError('E-TOOLCHAIN-STALE', `The selected ${role} installation changed or disappeared. Revalidate it or reset to automatic detection; no alternative was selected.`) }
const file = (path: string): boolean => { try { return statSync(path).isFile() } catch { return false } }
const folder = (path: string): boolean => { try { return statSync(path).isDirectory() } catch { return false } }
const versionOrder = (a: string, b: string): number => b.localeCompare(a, undefined, { numeric: true })
const children = (path: string): string[] => { try { return readdirSync(path, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.isSymbolicLink()).map((e) => e.name).sort(versionOrder) } catch { return [] } }
const executableName = (name: string): string => process.platform === 'win32' ? `${name}.exe` : name
const COMMANDS: Partial<Record<ToolchainRole, string>> = {
  dotnet: 'dotnet', cmake: 'cmake', ninja: 'ninja', clang: 'clang', clangd: 'clangd', gcc: 'gcc', netcoredbg: 'netcoredbg', 'lldb-dap': 'lldb-dap', gdb: 'gdb'
}
export const SDK_ROLES = new Set<ToolchainRole>(['msvc', 'jdk', 'android-sdk', 'flutter'])
function fingerprint(paths: readonly string[]): string {
  const h = createHash('sha256')
  for (const path of [...paths].sort()) {
    const s = statSync(path)
    if (!s.isFile()) return invalid('The selected installation no longer contains a regular executable file.')
    h.update(JSON.stringify([realpathSync(path), s.dev, s.ino, s.size, s.mtimeMs, s.ctimeMs, s.mode]))
  }
  return h.digest('hex')
}
function selectExecutable(path: string, command: string): string {
  const expected = executableName(command)
  if (file(path)) {
    if (path.split(/[\\/]/u).at(-1)?.toLowerCase() !== expected.toLowerCase()) invalid(`Select ${expected}, not another executable.`)
    return realpathSync(path)
  }
  for (const candidate of [join(path, expected), join(path, 'bin', expected)]) if (file(candidate)) return realpathSync(candidate)
  return invalid(`${expected} was not found in the selected installation.`)
}
export function msvcInstallation(root: string, base: Record<string, string>): { executables: Record<string, string>; variables: Record<string, string>; version: string } {
  const toolset = children(join(root, 'VC', 'Tools', 'MSVC')).find((v) => file(join(root, 'VC', 'Tools', 'MSVC', v, 'bin', 'Hostx64', 'x64', 'cl.exe')))
  if (toolset === undefined) return invalid('The selected Visual Studio installation has no x64 MSVC tools.')
  const vc = join(root, 'VC', 'Tools', 'MSVC', toolset)
  const sdk = join(base['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Windows Kits', '10')
  const sdkVersion = children(join(sdk, 'Include')).find((v) => file(join(sdk, 'Include', v, 'um', 'Windows.h')) && file(join(sdk, 'Lib', v, 'um', 'x64', 'kernel32.lib')) && file(join(sdk, 'Lib', v, 'ucrt', 'x64', 'ucrt.lib')))
  if (sdkVersion === undefined) return invalid('MSVC was found, but compatible Windows SDK x64 headers and libraries are missing.')
  const executables: Record<string, string> = {
    cl: join(vc, 'bin', 'Hostx64', 'x64', 'cl.exe'), link: join(vc, 'bin', 'Hostx64', 'x64', 'link.exe'), lib: join(vc, 'bin', 'Hostx64', 'x64', 'lib.exe')
  }
  for (const [name, rel] of Object.entries({ cmake: 'Common7/IDE/CommonExtensions/Microsoft/CMake/CMake/bin/cmake.exe', ctest: 'Common7/IDE/CommonExtensions/Microsoft/CMake/CMake/bin/ctest.exe', ninja: 'Common7/IDE/CommonExtensions/Microsoft/CMake/Ninja/ninja.exe', MSBuild: 'MSBuild/Current/Bin/MSBuild.exe' })) {
    if (file(join(root, rel))) executables[name] = join(root, rel)
  }
  for (const name of ['rc', 'mt']) if (file(join(sdk, 'bin', sdkVersion, 'x64', `${name}.exe`))) executables[name] = join(sdk, 'bin', sdkVersion, 'x64', `${name}.exe`)
  return { executables, version: toolset, variables: {
    INCLUDE: [join(vc, 'include'), ...['ucrt', 'shared', 'um', 'winrt'].map((n) => join(sdk, 'Include', sdkVersion, n))].join(';'),
    LIB: [join(vc, 'lib', 'x64'), join(sdk, 'Lib', sdkVersion, 'ucrt', 'x64'), join(sdk, 'Lib', sdkVersion, 'um', 'x64')].join(';'),
    LIBPATH: join(vc, 'lib', 'x64'), VCToolsInstallDir: vc, WindowsSdkDir: sdk, WindowsSDKVersion: `${sdkVersion}\\`,
    VSCMD_ARG_HOST_ARCH: 'x64', VSCMD_ARG_TGT_ARCH: 'x64', CC: executables.cl!, CXX: executables.cl!
  } }
}
export async function validateInstallation(role: ToolchainRole, inputPath: string, baseEnv: NodeJS.ProcessEnv = process.env): Promise<ToolchainSelectionRecord> {
  if (!isAbsolute(inputPath) || inputPath.length > 4096 || /[\0\r\n]/u.test(inputPath)) return invalid('Select an absolute installation path without control characters.')
  let path: string
  try { path = realpathSync(inputPath) } catch { return invalid('The selected installation does not exist or cannot be read.') }
  const env = sanitiseEnv(baseEnv)
  let executables: Record<string, string> = {}; let variables: Record<string, string> = {}; let version: string | null = null
  let state: ToolchainSelectionRecord['state'] = 'validated'; const details: string[] = []
  let architecture: ToolchainSelectionRecord['architecture'] = 'unknown'
  const command = COMMANDS[role]
  if (command !== undefined) {
    const target = selectExecutable(path, command); executables[command] = target
    architecture = binaryArchitecture(target)
    if (process.arch === 'x64' && architecture === 'arm64') return invalid('An ARM64 executable cannot run on this x64 host.')
    if (role === 'lldb-dap' || role === 'gdb') {
      const adapter = await probeNativeAdapter(role, target, env, true)
      if (!adapter.identityValid || !adapter.transportVerified || adapter.code !== null) return invalid(adapter.note)
      version = adapter.version; architecture = adapter.architecture
      details.push(adapter.note)
    } else {
      if (role === 'clangd' && nativeExecutableArchitecture(target) === null) return invalid('Select a regular clangd native executable compatible with this host, not a script, library or foreign architecture.')
      const response = await probe(target, ['--version'], env)
      const signature: Record<string, RegExp> = { dotnet: /\d+\.\d+\.\d+|No .NET SDKs were found/u, cmake: /cmake version/iu, ninja: /\d+\.\d+/u, clang: /clang version/iu, clangd: /^\s*(?:Apple\s+)?clangd version\s+\d+\.\d+/imu, gcc: /gcc|Free Software Foundation/iu, netcoredbg: /netcoredbg/iu }
      if (!response.cleanupVerified || !signature[role]?.test(response.text) || (response.code !== 0 && role !== 'dotnet')) return invalid(`The selected ${role} executable did not return a compatible version response.`)
      const banner = role === 'clangd' ? /^\s*(?:Apple\s+)?clangd version[^\r\n]*/imu.exec(response.text)?.[0] ?? '' : response.text
      version = /\d+\.\d+(?:\.\d+)?/u.exec(banner)?.[0] ?? null
      if (role === 'clangd') details.push('clangd executable and version identity validated. LSP initialize, diagnostics and compile-command acceptance remain unverified.')
    }
    if (role === 'cmake') {
      const ctest = join(dirname(target), executableName('ctest'))
      if (file(ctest)) executables.ctest = ctest
    }
    if (role === 'dotnet') {
      variables.DOTNET_ROOT = dirname(target)
      const sdks = await probe(target, ['--list-sdks'], env)
      if (sdks.code !== 0 || !/^\d+\.\d+\.\d+/mu.test(sdks.text)) { state = 'partial'; details.push('Runtime only: no .NET SDK is installed; compilation is blocked.') }
    }
    if (role === 'clang' || role === 'gcc') {
      const cpp = selectExecutable(dirname(target), role === 'clang' ? 'clang++' : 'g++')
      executables[role === 'clang' ? 'clang++' : 'g++'] = cpp
      variables.CC = target; variables.CXX = cpp
    }
  } else if (role === 'msvc') {
    if (process.platform !== 'win32' || process.arch !== 'x64') return invalid('This MSVC selection currently supports x64 Windows hosts and x64 targets only.')
    const result = msvcInstallation(path, env); executables = result.executables; variables = result.variables
    const response = await probe(executables.cl!, [], env)
    if (!/Microsoft.*C\/C\+\+/u.test(response.text)) return invalid('The MSVC compiler did not identify itself.')
    version = /Version\s+(\S+)/u.exec(response.text)?.[1] ?? result.version; architecture = binaryArchitecture(executables.cl!)
    details.push('Scoped MSVC x64 environment; Windows SDK headers/libraries included. No system PATH changes.')
  } else if (role === 'jdk') {
    const java = selectExecutable(path, 'java'); const javac = selectExecutable(path, 'javac')
    const response = await probe(java, ['-version'], env); const compiler = await probe(javac, ['-version'], env)
    if (response.code !== 0 || compiler.code !== 0 || !/version\s+"/u.test(response.text) || !/javac\s+\d/u.test(compiler.text)) return invalid('A working JDK with java and javac is required, not a JRE.')
    executables = { java, javac }; variables.JAVA_HOME = dirname(dirname(java)); architecture = binaryArchitecture(java)
    version = /version\s+"([^"]+)"/u.exec(response.text)?.[1] ?? null
  } else if (role === 'android-sdk') {
    if (!folder(path)) return invalid('Select an Android SDK directory.')
    const adb = join(path, 'platform-tools', executableName('adb'))
    if (!file(adb)) return invalid('The selected Android SDK lacks platform-tools/adb.')
    const response = await probe(adb, ['version'], env)
    if (response.code !== 0 || !/Android Debug Bridge version/u.test(response.text)) return invalid('The SDK adb executable did not validate.')
    executables.adb = adb; variables.ANDROID_HOME = path; variables.ANDROID_SDK_ROOT = path
    const emulator = join(path, 'emulator', executableName('emulator')); if (file(emulator)) executables.emulator = emulator
    const cli = children(join(path, 'cmdline-tools')).find((v) => file(join(path, 'cmdline-tools', v, 'bin', process.platform === 'win32' ? 'sdkmanager.bat' : 'sdkmanager')))
    if (cli !== undefined) for (const n of ['sdkmanager', 'avdmanager']) executables[n] = join(path, 'cmdline-tools', cli, 'bin', process.platform === 'win32' ? `${n}.bat` : n)
    version = /Version\s+([^\s]+)/u.exec(response.text)?.[1] ?? null
    if (cli === undefined || !file(emulator) || children(join(path, 'platforms')).length === 0 || children(join(path, 'system-images')).length === 0) { state = 'partial'; details.push('SDK core validated; platform/build tools, command-line tools, emulator and system image must be checked before build or boot.') }
  } else if (role === 'flutter') {
    const launcher = join(path, 'bin', process.platform === 'win32' ? 'flutter.bat' : 'flutter')
    const dart = join(path, 'bin', 'cache', 'dart-sdk', 'bin', executableName('dart'))
    if (!file(launcher) || !file(dart) || !file(join(path, 'bin', 'cache', 'flutter_tools.snapshot'))) return invalid('Select an initialized Flutter SDK with its Dart SDK and cached flutter_tools.snapshot. Bootstrap downloads are not authorized.')
    const response = await probe(dart, ['--version'], env)
    if (response.code !== 0 || !/Dart SDK version/u.test(response.text)) return invalid('The Flutter SDK Dart executable failed validation.')
    executables = { flutter: launcher, dart }; variables.FLUTTER_ROOT = path; architecture = binaryArchitecture(dart)
    const versionFile = join(path, 'bin', 'cache', 'flutter.version.json')
    if (file(versionFile)) { try { const v = JSON.parse(readFileSync(versionFile, 'utf8')); version = typeof v.frameworkVersion === 'string' ? v.frameworkVersion : null } catch { /* unknown version is not readiness */ } }
    state = 'partial'; details.push('Dart executable validated without bootstrapping Flutter. Device, doctor and real run/debug acceptance remain separate checks.')
  }
  const paths = Object.values(executables)
  if (paths.length === 0) return invalid('The selected installation contains no supported executable.')
  if (details.length === 0) details.push('Executable/version validated. Build, debug and device capabilities require their own acceptance.')
  return { role, path, validatedAt: Date.now(), version, architecture, fingerprint: fingerprint(paths), state, details, executables, variables }
}
export class ToolchainSelections {
  constructor(readonly settings: EnvironmentSettingsStore, readonly baseEnv: NodeJS.ProcessEnv = process.env) {}
  #read(): ToolchainPreferences {
    try { return this.settings.get(TOOLCHAIN_PREFERENCES_KEY, toolchainPreferencesSchema) ?? { user: [], workspaces: {} } }
    catch { throw new ToolchainSelectionError('E-TOOLCHAIN-SETTINGS', 'Saved toolchain selections could not be validated. Repair the settings before launching tools.') }
  }
  #key(root: string): string { const key = existsSync(root) ? realpathSync(root) : resolve(root); return process.platform === 'win32' ? key.toLowerCase() : key }
  state(root: string | null): ToolchainSelectionState {
    const prefs = this.#read(); const local = root === null ? [] : prefs.workspaces[this.#key(root)] ?? []
    return { workspace: root, entries: toolchainRoleSchema.options.map((role) => {
      const workspace = local.find((e) => e.role === role); const user = prefs.user.find((e) => e.role === role)
      const selection = workspace ?? user ?? null
      let current = selection
      if (selection !== null) {
        try { if (selection.fingerprint !== fingerprint(Object.values(selection.executables))) current = { ...selection, state: 'invalid', details: ['The selected installation changed. Revalidate or reset before execution.'] } }
        catch { current = { ...selection, state: 'invalid', details: ['The selected installation is missing or unreadable. No automatic fallback will be used.'] } }
      }
      return { role, source: workspace !== undefined ? 'workspace' as const : user !== undefined ? 'user' as const : 'auto' as const, selection: current }
    }) }
  }
  async select(role: ToolchainRole, scope: ToolchainScope, root: string | null, path: string, stillOwned: () => boolean = () => true): Promise<void> {
    if (scope === 'workspace' && root === null) invalid('Open a workspace before saving a workspace selection.')
    const selection = await validateInstallation(role, path, this.baseEnv)
    if (!stillOwned()) throw new ToolchainSelectionError('E-TOOLCHAIN-WORKSPACE', 'The workspace changed during validation. Nothing was saved.')
    const prefs = this.#read()
    if (scope === 'user') prefs.user = [...prefs.user.filter((e) => e.role !== role), selection]
    else { const key = this.#key(root!); prefs.workspaces[key] = [...(prefs.workspaces[key] ?? []).filter((e) => e.role !== role), selection] }
    this.settings.set(TOOLCHAIN_PREFERENCES_KEY, prefs)
  }
  reset(role: ToolchainRole, scope: ToolchainScope, root: string | null): void {
    if (scope === 'workspace' && root === null) invalid('Open a workspace before resetting its selection.')
    const prefs = this.#read()
    if (scope === 'user') prefs.user = prefs.user.filter((e) => e.role !== role)
    else { const key = this.#key(root!); prefs.workspaces[key] = (prefs.workspaces[key] ?? []).filter((e) => e.role !== role) }
    this.settings.set(TOOLCHAIN_PREFERENCES_KEY, prefs)
  }
  async revalidate(role: ToolchainRole, root: string | null): Promise<void> {
    const row = this.state(root).entries.find((e) => e.role === role)
    if (row?.selection === null || row === undefined) return
    await this.select(role, row.source === 'workspace' ? 'workspace' : 'user', root, row.selection.path)
  }
  compose(root: string | null, base: Record<string, string>, allowedRoles?: ReadonlySet<ToolchainRole>): Record<string, string> {
    const env = { ...base }; const dirs: string[] = []
    // Broad compiler kits are overlaid first; dedicated role selections win. A
    // caller may pass allowedRoles to keep USER-scope defaults out of workspaces
    // that never asked for that role (per-project tool isolation).
    const rows = [...this.state(root).entries]
      .filter(({ role }) => allowedRoles === undefined || allowedRoles.has(role))
      .sort((a, b) => (a.role === 'msvc' ? -1 : b.role === 'msvc' ? 1 : 0))
    for (const { role, selection } of rows) {
      if (selection === null) continue
      try { if (selection.fingerprint !== fingerprint(Object.values(selection.executables))) failStale(role) } catch { failStale(role) }
      Object.assign(env, selection.variables)
      for (const [command, executable] of Object.entries(selection.executables)) {
        env[toolchainExecutableKey(command)] = executable
        const dir = dirname(executable); if (!dirs.includes(dir)) dirs.unshift(dir)
      }
    }
    const pathKey = Object.keys(env).find((key) => key.toLowerCase() === 'path')
    const inherited = pathKey === undefined ? '' : env[pathKey] ?? ''
    for (const key of Object.keys(env)) if (key.toLowerCase() === 'path') delete env[key]
    env.PATH = [...dirs, inherited].filter(Boolean).join(delimiter)
    return sanitiseEnv(env)
  }
}
