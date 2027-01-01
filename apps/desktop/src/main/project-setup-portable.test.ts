import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LanguageId } from '@openassist/shared-contracts'
import { spawnTool } from './android-process'
import { flutterInvocation } from './flutter-launch'
import { initializeFlutterTools, preloadFlutterPackages } from './provisioning-service'
import { PORTABLE_TOOL_MANIFEST, portableChecksum, portableToolManifestEntrySchema } from './project-setup-manifest'
import { ProvisioningService, projectToolDestination, prepareWinLibsManifest, probePortableTool, verifyPortableArtifact, publishAndroidCommandLineTools, type ProjectToolInstallation } from './provisioning-service'
import { ProjectSetupService, type ProjectSetupScope } from './project-setup-service'
import type { ProjectSetupPlan } from '../../../../packages/shared-contracts/src/project-setup'

vi.mock('./android-process', async (original) => ({ ...await original<typeof import('./android-process')>(), spawnTool: vi.fn() }))
const run = vi.mocked(spawnTool)
const roots: string[] = []

describe.runIf(process.platform === 'win32')('Windows SDK install paths', () => {
  it('keeps the application manifest as one linker argument in a profile with spaces', async () => {
    const home = await mkdtemp(join(tmpdir(), 'WinLibs with spaces '))
    roots.push(home)
    const target = 'x86_64-w64-mingw32'
    const specs = join(home, 'lib', 'gcc', target, '16.2.0', 'specs')
    await mkdir(dirname(specs), { recursive: true })
    await mkdir(join(home, target, 'lib'), { recursive: true })
    await writeFile(join(home, target, 'lib', 'default-manifest.o'), 'object')
    const original = '*endfile:\r\n%{!shared:%:if-exists(default-manifest.o%s)} crtend.o%s\r\n\r\n*link:\r\nrest'
    run.mockResolvedValue({ exitCode: 0, stdout: original, stderr: '' })
    await prepareWinLibsManifest(home, home, new AbortController().signal)
    expect(await readFile(specs, 'utf8')).toBe('*endfile:\n%{!shared:default-manifest.o%s} crtend.o%s\n\n')
    await expect(prepareWinLibsManifest(home, home, new AbortController().signal)).rejects.toMatchObject({ code: 'EEXIST' })
  })

  it('keeps compiler subprocesses within the Windows path budget and separates scopes and manifests', async () => {
    const store = await mkdtemp(join(tmpdir(), 'sxclaw-sdk-paths-'))
    roots.push(store)
    const id = 'cpp-winlibs-gcc-16.2.0-r3-win-x64'
    const destination = projectToolDestination(store, 'one', id)
    expect(destination).not.toBe(projectToolDestination(store, 'two', id))
    expect(destination).not.toBe(projectToolDestination(store, 'one', 'cmake-4.4.5-win-x64'))
    const subprocess = join(destination, 'mingw64/libexec/gcc/x86_64-w64-mingw32/16.2.0/cc1plus.exe')
    expect(subprocess.length - store.length).toBeLessThan(120)
    const legacy = join(store, 'projects', createHash('sha256').update('one').digest('hex'), 'tools', id)
    await mkdir(legacy, { recursive: true })
    expect(projectToolDestination(store, 'one', id)).toBe(legacy)
    await mkdir(destination, { recursive: true })
    expect(projectToolDestination(store, 'one', id)).toBe(destination)
  })
})
const signal = () => new AbortController().signal
beforeEach(() => { run.mockReset() })
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })
async function root(): Promise<string> { const value = await mkdtemp(join(tmpdir(), 'sxclaw-portable-test-')); roots.push(value); return value }
async function file(path: string, content = 'fixture, never executed'): Promise<void> { await mkdir(dirname(path), { recursive: true }); await writeFile(path, content) }
const success = (stdout: string) => ({ stdout, stderr: '', exitCode: 0 })
const nativeName = (name: string) => `${name}${process.platform === 'win32' ? '.exe' : ''}`
const manifest = (tool: 'node' | 'dotnet' | 'cmake') => PORTABLE_TOOL_MANIFEST.find((row) => row.tool === tool)!

// These are publisher metadata observations, not hashes calculated from downloaded binaries.
describe('vetted portable manifest', () => {
  it('matches the bundled Node identity and official checksum source', async () => {
    const bundled = JSON.parse(await readFile(new URL('../../../../build/bundled/bundled-runtimes.json', import.meta.url), 'utf8')).runtimes[0]
    expect(manifest('node')).toMatchObject({ version: bundled.version, sha256: bundled.sourceSha256, url: bundled.sourceUrl, sizeBytes: bundled.sizeBytes, checksumSource: 'https://nodejs.org/dist/v24.22.1/SHASUMS256.txt' })
  })
  it('pins Microsoft SHA-512 without mislabelling it SHA-256', () => {
    expect(manifest('dotnet')).toMatchObject({ version: '8.0.427', sha512: 'a4dd6eb2bf2a2f6fb10997d3e044a229b23ad96a5c86d20494687e34ee73b537d7bd14488ce14cded6917f6778da4d66360e2734020b7ef487d0f29ab144489d', checksumSource: 'https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/8.0/releases.json' })
    expect(manifest('dotnet').sha256).toBeUndefined()
    expect(portableChecksum(manifest('dotnet'))).toMatch(/^sha512:[a-f0-9]{128}$/u)
    expect(portableChecksum(manifest('node'))).toMatch(/^[a-f0-9]{64}$/u)
    expect(portableToolManifestEntrySchema.safeParse({ ...manifest('node'), sha512: '1'.repeat(128) }).success).toBe(false)
    expect(portableToolManifestEntrySchema.safeParse({ ...manifest('node'), sha256: undefined }).success).toBe(false)
  })
  it('pins Kitware and working JDK release sidecars, not the empty Adoptium version API', () => {
    expect(manifest('cmake')).toMatchObject({ version: '4.4.5', sha256: '326c826486d46a23cf9d5a1c9ee3a567d427bdd02c4a34071937a2a675cff004', sizeBytes: 54412232 })
    for (const entry of PORTABLE_TOOL_MANIFEST.filter((row) => row.tool === 'jdk')) expect(entry.checksumSource).toBe(`${entry.url}.sha256.txt`)
    expect(PORTABLE_TOOL_MANIFEST.find(row => row.tool === 'python')).toMatchObject({ format: 'python-windows-installer', platform: 'win32-x64' })
    expect(new Set(PORTABLE_TOOL_MANIFEST.filter(row => row.tool === 'node').map(row => row.platform))).toEqual(new Set(['win32-x64', 'win32-arm64', 'linux-x64', 'linux-arm64', 'darwin-x64', 'darwin-arm64']))
  })
})

describe('Android bootstrap publication preserves installed SDK packages', () => {
  it.runIf(process.platform === 'win32')('runs the sdkmanager Java check with System32 and the selected JDK only', async () => {
    const stage = await root()
    const scratch = await root()
    const javaHome = join(stage, 'selected JDK')
    const executable = join(stage, 'sdk', 'cmdline-tools', 'latest', 'bin', 'sdkmanager.bat')
    const entry = PORTABLE_TOOL_MANIFEST.find(row => row.tool === 'android-cmdline')!
    const env = { JAVA_HOME: javaHome, PATH: 'workspace', SKIP_JDK_VERSION_CHECK: '1' }
    await file(executable, [
      '@echo off',
      'if not "%~1"=="--version" exit /b 1',
      'if defined SKIP_JDK_VERSION_CHECK exit /b 1',
      'echo java 21 | findstr /C:"java 21" >nul',
      'if errorlevel 1 (echo Java version 17 or higher is required. & exit /b 0)',
      'echo 20.0',
      'exit /b 0'
    ].join('\r\n'))
    const actual = await vi.importActual<typeof import('./android-process')>('./android-process')
    run.mockImplementation(actual.spawnTool)
    await expect(probePortableTool(entry, stage, env, scratch, signal())).resolves.toMatchObject({ executable, version: entry.version })
    expect(run.mock.calls[0]?.[3]?.PATH).toBe([join(process.env.SystemRoot!, 'System32'), join(javaHome, 'bin')].join(';'))
    run.mockResolvedValueOnce(success('Java version 17 or higher is required.'))
    await expect(probePortableTool(entry, stage, env, scratch, signal())).rejects.toThrow(/did not pass its version probe/u)
  })

  for (const rollback of [false, true]) it(`replaces only command-line tools, rollback=${rollback}`, async () => {
    const directory = await root()
    const destination = join(directory, 'installed')
    const stage = join(directory, 'stage')
    const archive = join(directory, 'artifact.zip')
    const executable = 'sdk/cmdline-tools/latest/bin/sdkmanager.bat'
    await file(join(destination, executable), 'old sdkmanager')
    await file(join(stage, executable), 'new sdkmanager')
    await file(archive, 'fixture archive')
    const preserved = ['sdk/platform-tools/adb.exe', 'sdk/platforms/android-35/android.jar', 'sdk/licenses/android-sdk-license', 'sdk/system-images/android-35/image.bin', 'sdk/cmdline-tools/older/keep.txt']
    for (const path of preserved) await file(join(destination, path), `keep:${path}`)
    let checks = 0
    const run = publishAndroidCommandLineTools({ stage, destination, archive,
      entry: PORTABLE_TOOL_MANIFEST.find(entry => entry.tool === 'android-cmdline')!,
      installation: { tool: 'android-cmdline', home: join(stage, 'sdk'), executable: join(stage, executable), version: '15859902' },
      assertApproved: async () => { if (++checks === 2 && rollback) throw new Error('approval revoked') }, signal: signal() })
    if (rollback) await expect(run).rejects.toThrow('approval revoked')
    else expect(await run).toMatchObject({ home: join(destination, 'sdk'), executable: join(destination, executable) })
    expect(await readFile(join(destination, executable), 'utf8')).toBe(rollback ? 'old sdkmanager' : 'new sdkmanager')
    for (const path of preserved) expect(await readFile(join(destination, path), 'utf8')).toBe(`keep:${path}`)
  })
})

describe('portable checksum enforcement', () => {
  it.each(['sha256', 'sha512'] as const)('verifies %s over fixture bytes and rejects corruption or wrong size', async (algorithm) => {
    const payload = Buffer.from('publisher fixture archive')
    const path = join(await root(), 'archive.zip'); await writeFile(path, payload)
    const entry = { [algorithm]: createHash(algorithm).update(payload).digest('hex'), maxBytes: 1000, sizeBytes: payload.length }
    expect(await verifyPortableArtifact(path, entry, signal())).toEqual({ verified: true })
    expect(await verifyPortableArtifact(path, { ...entry, sizeBytes: 1 }, signal())).toEqual({ verified: false })
    await writeFile(path, Buffer.from('publisher fixture archivX'))
    expect(await verifyPortableArtifact(path, entry, signal())).toEqual({ verified: false })
    expect(run).not.toHaveBeenCalled()
  })
  it('refuses ambiguous hashes, oversize input and cancellation', async () => {
    const path = join(await root(), 'archive.zip'); await file(path, 'fixture')
    await expect(verifyPortableArtifact(path, { sha256: '0'.repeat(64), sha512: '0'.repeat(128), maxBytes: 100, sizeBytes: null }, signal())).rejects.toThrow(/Exactly one/u)
    expect(await verifyPortableArtifact(path, { sha256: '0'.repeat(64), maxBytes: 1, sizeBytes: null }, signal())).toEqual({ verified: false })
    const controller = new AbortController(); controller.abort()
    await expect(verifyPortableArtifact(path, { sha256: '0'.repeat(64), maxBytes: 100, sizeBytes: null }, controller.signal)).rejects.toThrow()
  })
})

describe('approved native portable probes (no real SDKs)', () => {
  it('checks exact Node plus the bundled npm CLI without shell or inherited hooks', async () => {
    const stage = await root(); const scratch = await root(); const home = join(stage, 'node-v24.22.1-win-x64')
    const node = join(home, ...(process.platform === 'win32' ? [] : ['bin']), nativeName('node'))
    await file(node)
    const npm = join(home, ...(process.platform === 'win32' ? [] : ['lib']), 'node_modules/npm/bin/npm-cli.js'); await file(npm)
    run.mockResolvedValueOnce(success('v24.22.1\n')).mockResolvedValueOnce(success('11.6.2\n'))
    expect(await probePortableTool(manifest('node'), stage, { NODE_OPTIONS: '--require evil', PATH: 'workspace' }, scratch, signal())).toMatchObject({ tool: 'node', home, executable: node, version: '24.22.1' })
    expect(run.mock.calls.map((call) => call[1])).toEqual([['--version'], [npm, '--version']])
    for (const call of run.mock.calls) { expect(call[3]?.NODE_OPTIONS).toBeUndefined(); expect(call[5]).toBe(scratch); expect(call[3]?.PATH).toBe(dirname(node)) }
  })
  it('does not mark Node ready when npm is missing or version only contains the expected substring', async () => {
    const stage = await root(); const scratch = await root()
    // Preserve the archive root during single-directory unwrapping.
    await file(join(stage, 'node-distribution', process.platform === 'win32' ? '' : 'bin', nativeName('node')))
    run.mockResolvedValueOnce(success('v24.22.1'))
    await expect(probePortableTool(manifest('node'), stage, {}, scratch, signal())).rejects.toThrow(/npm-cli\.js/u)
    run.mockResolvedValueOnce(success('not actually v24.22.1'))
    await expect(probePortableTool(manifest('node'), stage, {}, scratch, signal())).rejects.toThrow(/unexpected native version/u)
  })
  it('verifies a real .NET SDK layout and list, isolated from global.json, telemetry and workloads', async () => {
    const stage = await root(); const scratch = await root(); const version = manifest('dotnet').version
    await file(join(stage, nativeName('dotnet'))); await file(join(stage, 'sdk', version, 'dotnet.dll'))
    run.mockResolvedValueOnce(success(version)).mockResolvedValueOnce(success(`${version} [${join(stage, 'sdk')}]`))
    expect(await probePortableTool(manifest('dotnet'), stage, { DOTNET_STARTUP_HOOKS: 'evil', PATH: 'workspace' }, scratch, signal())).toMatchObject({ tool: 'dotnet', home: stage, version })
    expect(run.mock.calls.map((call) => call[1])).toEqual([['--version'], ['--list-sdks']])
    expect(run.mock.calls.map(call => call[2])).toEqual([180_000, 60_000])
    expect(run.mock.calls[0]?.[3]).toMatchObject({ DOTNET_ROOT: stage, DOTNET_MULTILEVEL_LOOKUP: '0', DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE: 'true', DOTNET_GENERATE_ASPNET_CERTIFICATE: 'false' })
    expect(run.mock.calls[0]?.[3]?.DOTNET_STARTUP_HOOKS).toBeUndefined()
    expect(run.mock.calls[0]?.[5]).toBe(scratch)
  })
  it('distinguishes an unresponsive cold .NET host from a version mismatch', async () => {
    const stage = await root(); const scratch = await root()
    await file(join(stage, nativeName('dotnet')))
    run.mockResolvedValueOnce({ ...success(''), exitCode: null })
    await expect(probePortableTool(manifest('dotnet'), stage, {}, scratch, signal())).rejects.toThrow(/180 seconds.*retry Project setup/u)
  })
  it('rejects runtime-only .NET or an SDK listed outside the approved tree', async () => {
    const stage = await root(); const scratch = await root(); const version = manifest('dotnet').version
    await file(join(stage, nativeName('dotnet')))
    run.mockResolvedValueOnce(success(version))
    await expect(probePortableTool(manifest('dotnet'), stage, {}, scratch, signal())).rejects.toThrow()
    await file(join(stage, 'sdk', version, 'dotnet.dll'))
    run.mockResolvedValueOnce(success(version)).mockResolvedValueOnce(success(`${version} [${join(scratch, 'sdk')}]`))
    await expect(probePortableTool(manifest('dotnet'), stage, {}, scratch, signal())).rejects.toThrow(/own approved installation/u)
  })
  it('verifies CMake capabilities without configuring project code or pretending to install a compiler', async () => {
    const stage = await root(); const scratch = await root(); const home = join(stage, 'cmake-4.4.5-windows-x86_64')
    await file(join(home, 'bin', nativeName('cmake')))
    run.mockResolvedValueOnce(success('cmake version 4.4.5\n\nCMake suite maintained by Kitware.')).mockResolvedValueOnce(success(JSON.stringify({ version: { string: '4.4.5' }, generators: [] })))
    expect(await probePortableTool(manifest('cmake'), stage, {}, scratch, signal())).toMatchObject({ tool: 'cmake', home, version: '4.4.5' })
    expect(run.mock.calls.map((call) => call[1])).toEqual([['--version'], ['-E', 'capabilities']])
  })
  it('rejects mismatched CMake capability output and refuses Python portable readiness', async () => {
    const stage = await root(); const scratch = await root(); const home = join(stage, 'cmake-fixture')
    await file(join(home, 'bin', nativeName('cmake')))
    run.mockResolvedValueOnce(success('cmake version 4.4.5')).mockResolvedValueOnce(success('{"version":{"string":"0.0.0"}}'))
    await expect(probePortableTool(manifest('cmake'), stage, {}, scratch, signal())).rejects.toThrow(/capabilities/u)
    run.mockClear()
    await expect(probePortableTool({ tool: 'python', version: '3.14' }, stage, {}, scratch, signal())).rejects.toThrow(/No reviewed native probe/u)
    expect(run).not.toHaveBeenCalled()
  })

  it('pins the new language rows with publisher checksums from their official sources', () => {
    const row = (id: string) => PORTABLE_TOOL_MANIFEST.find((entry) => entry.id === id)
    expect(row('rust-1.99.1-win32-x64')).toMatchObject({ tool: 'rust', platform: 'win32-x64', checksumSource: 'https://static.rust-lang.org/dist/channel-rust-stable.toml', sha256: '538241bf547d40c072b859672ba7d70717365b25a111f680aeba3bbcfb6c8ee6' })
    expect(row('rust-1.99.1-win32-arm64')).toMatchObject({ tool: 'rust', platform: 'win32-arm64' })
    expect(row('flutter-3.47.9-win-x64')).toMatchObject({ tool: 'flutter', sha256: 'd8e2b5977e09082c6440f89dc1aa887b94c8fbcc3b39222797046295a3f68a9e', checksumSource: 'https://storage.googleapis.com/flutter_infra_release/releases/releases_windows.json' })
    expect(row('php-8.4.27-win-x64')).toMatchObject({ tool: 'php', checksumSource: 'https://windows.php.net/downloads/releases/sha256sum.txt' })
    expect(row('cpp-winlibs-gcc-16.2.0-r3-win-x64')).toMatchObject({ tool: 'cpp', checksumSource: 'https://github.com/brechtsanders/winlibs_mingw/releases/download/16.2.0posix-23.1.3-14.0.0-ucrt-r3/winlibs-x86_64-posix-seh-gcc-16.2.0-mingw-w64ucrt-14.0.0-r3.zip.sha256' })
    expect(row('temurin-21-win-arm64')).toMatchObject({ tool: 'jdk', platform: 'win32-arm64', version: '21.0.12.1' })
    for (const id of ['rust-1.99.1-win32-x64', 'flutter-3.47.9-win-x64', 'php-8.4.27-win-x64', 'cpp-winlibs-gcc-16.2.0-r3-win-x64', 'temurin-21-win-arm64']) {
      expect(row(id)!.sha256, id).toMatch(/^[a-f0-9]{64}$/u)
      expect(row(id)!.trustedHosts, id).toContain(new URL(row(id)!.url).hostname)
      expect(row(id)!.sizeBytes, id).not.toBeNull()
    }
  })

  it('probes a staged PHP tree through the real php.exe', async () => {
    const stage = await root(); const scratch = await root()
    await file(join(stage, nativeName('php'))); await file(join(stage, 'ext', 'placeholder')); await file(join(stage, 'dev', 'placeholder'))
    run.mockResolvedValueOnce(success('8.4.27'))
    expect(await probePortableTool(manifestRow('php'), stage, {}, scratch, signal())).toMatchObject({ tool: 'php', version: '8.4.27' })
    expect(run.mock.calls[0]?.[1]).toEqual(['-n', '-r', 'echo PHP_VERSION;'])
    run.mockResolvedValueOnce(success('8.3.0'))
    await expect(probePortableTool(manifestRow('php'), stage, {}, scratch, signal())).rejects.toThrow(/expected runtime version/u)
    run.mockResolvedValueOnce({ ...success(''), exitCode: -1073741515 })
    await expect(probePortableTool(manifestRow('php'), stage, {}, scratch, signal())).rejects.toThrow(/Visual C\+\+ Redistributable/u)
  })

  it('a C++ row is only ready once a real program compiles, links and runs', async () => {
    const stage = await root(); const scratch = await root()
    const home = join(stage, 'mingw64'); await file(join(home, 'bin', nativeName('g++')))
    run.mockResolvedValueOnce(success(`g++ (GCC) 16.2.0\n`))
      .mockResolvedValueOnce(success('')) // compile
      .mockResolvedValueOnce(success('probe-ok')) // run
    expect(await probePortableTool(manifestRow('cpp'), stage, {}, scratch, signal())).toMatchObject({ tool: 'cpp', version: '16.2.0', home })
    const [version, compile, executed] = run.mock.calls
    expect(version?.[1]).toEqual(['--version'])
    expect(compile?.[1]?.[0]).toBe('-std=c++17')
    expect(executed?.[1]).toEqual([])
    // A compiler that banners fine but fails to link is not ready.
    run.mockReset()
    run.mockResolvedValueOnce(success('g++ (GCC) 16.2.0\n')).mockResolvedValueOnce({ stdout: '', stderr: 'undefined reference', exitCode: 1 })
    await expect(probePortableTool(manifestRow('cpp'), stage, {}, scratch, signal())).rejects.toThrow(/compile\/link.*exit 1.*undefined reference/u)
    run.mockReset()
    await file(join(stage, 'empty', 'placeholder'))
    await expect(probePortableTool(manifestRow('cpp'), stage, {}, scratch, signal())).rejects.toThrow(/missing its native g/u)
  })

  it('probes the merged Rust prefix and refuses an archive without the standard library', async () => {
    const stage = await root(); const scratch = await root()
    await file(join(stage, 'bin', nativeName('rustc'))); await file(join(stage, 'bin', nativeName('cargo'))); await file(join(stage, 'lib', 'rustlib', 'x86_64-pc-windows-msvc', 'lib', 'libstd.rlib'))
    run.mockResolvedValueOnce(success('rustc 1.99.1 (58cf8f9c3 2026-10-13)\n')).mockResolvedValueOnce(success('cargo 0.100.0 (5f94df478 2026-08-27)\n'))
    run.mockResolvedValueOnce(success('')).mockResolvedValueOnce(success('sxclaw-rust-ok\n'))
    expect(await probePortableTool(manifestRow('rust'), stage, {}, scratch, signal())).toMatchObject({ tool: 'rust', version: '1.99.1' })
    expect(run.mock.calls.map((call) => call[0])).toEqual([join(stage, 'bin', nativeName('rustc')), join(stage, 'bin', nativeName('cargo')), join(stage, 'bin', nativeName('rustc')), join(scratch, 'check.exe')])
    run.mockResolvedValueOnce(success('rustc 1.99.1')).mockResolvedValueOnce(success('cargo 1.99.1'))
      .mockResolvedValueOnce({ ...success(''), exitCode: 1, stderr: 'link.exe not found' })
    await expect(probePortableTool(manifestRow('rust'), stage, {}, scratch, signal())).rejects.toThrow(/Windows SDK.*link.exe/u)
    // std missing: the component merge did not happen or was incomplete.
    const withoutStd = await root(); await file(join(withoutStd, 'bin', nativeName('rustc'))); await file(join(withoutStd, 'bin', nativeName('cargo')))
    await expect(probePortableTool(manifestRow('rust'), withoutStd, {}, scratch, signal())).rejects.toThrow(/standard library/u)
  })

  it('retries only a cold Rust startup and keeps cancellation and real compiler errors terminal', async () => {
    const stage = await root(); const scratch = await root()
    await file(join(stage, 'bin', nativeName('rustc'))); await file(join(stage, 'lib', 'rustlib', 'std'))
    run.mockResolvedValueOnce({ stdout: '', stderr: '', exitCode: null })
      .mockResolvedValueOnce(success('rustc 1.99.1')).mockResolvedValueOnce(success('cargo 1.99.1'))
      .mockResolvedValueOnce(success('')).mockResolvedValueOnce(success('sxclaw-rust-ok'))
    await probePortableTool(manifestRow('rust'), stage, {}, scratch, signal())
    expect(run.mock.calls.slice(0, 2).map(c => c[2])).toEqual([90000, 180000])
    run.mockReset()
    run.mockResolvedValueOnce({ stdout: '', stderr: 'Missing runtime', exitCode: 4 })
    await expect(probePortableTool(manifestRow('rust'), stage, {}, scratch, signal())).rejects.toThrow(/exit.*4.*Missing runtime/)
    expect(run).toHaveBeenCalledTimes(1)
    const controller = new AbortController()
    run.mockImplementationOnce(async () => { controller.abort(); return { stdout: '', stderr: '', exitCode: null } })
    await expect(probePortableTool(manifestRow('rust'), stage, {}, scratch, controller.signal)).rejects.toThrow()
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('prepares the SDK internal package config offline at its final path, without launching workspace code', async () => {
    const home = await root()
    const scratch = await root()
    const cwd = join(home, 'packages', 'flutter_tools')
    const dart = join(home, 'bin', 'cache', 'dart-sdk', 'bin', 'dart.exe')
    await file(dart)
    await file(join(cwd, 'pubspec.yaml'))
    await mkdir(join(home, '.sxclaw-pub', 'hosted', 'pub.dev'), { recursive: true })
    run.mockResolvedValueOnce(success('OK'))
    await expect(initializeFlutterTools(home, scratch, signal())).rejects.toThrow(/offline tool dependencies/)
    run.mockImplementationOnce(async () => {
      await file(join(cwd, '.dart_tool', 'package_config.json'))
      return success('OK')
    })
    await initializeFlutterTools(home, scratch, signal())
    expect(run).toHaveBeenLastCalledWith(dart, ['pub', '--suppress-analytics', 'get', '--offline', '--no-example'],
      300_000, expect.objectContaining({ FLUTTER_ROOT: home, PUB_CACHE: join(home, '.sxclaw-pub') }), expect.anything(), cwd)
    const controller = new AbortController()
    controller.abort()
    await expect(initializeFlutterTools(home, scratch, controller.signal)).rejects.toThrow()
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('preloads Flutter archives by relative name in bounded batches and uses the scoped snapshot', async () => {
    const home = await root(); const scratch = await root()
    const source = join(home, '.pub-preload-cache')
    for (let i = 0; i < 110; ++i) await file(join(source, 'library-' + i + '.tar.gz'))
    run.mockImplementation(async () => {
      await mkdir(join(home, '.sxclaw-pub', 'hosted', 'pub.dev'), { recursive: true })
      return success('OK')
    })
    await preloadFlutterPackages(home, scratch, signal())
    expect(existsSync(source)).toBe(false)
    expect(run.mock.calls.map(c => c[1].length - 3)).toEqual([48, 48, 14])
    for (const call of run.mock.calls) {
      expect(call[5]).toBe(source)
      expect(call[1].slice(3).every(name => basename(name) === name)).toBe(true)
    }
    const env = { FLUTTER_ROOT: home, PATH: join(home, 'bin'), PUB_CACHE: join(home, '.sxclaw-pub') }
    const args = ['pub', 'get', '--offline']
    if (process.platform === 'win32') {
      expect(flutterInvocation('flutter', args, env).args).toEqual([join(home, 'bin/cache/flutter_tools.snapshot'), '--no-version-check', '--suppress-analytics', ...args])
    }
    for (const command of [args, ['analyze', '--no-pub'], ['test','--no-pub','test/sample_test.dart']]) {
      expect(flutterInvocation('flutter', command, {})).toEqual({
        file: 'flutter', args:['--no-version-check', '--suppress-analytics', ...command]
      })
    }
    expect(flutterInvocation('flutter', ['pub','get'], {}).args).toEqual(['pub','get'])
    expect(flutterInvocation('user-sdk/flutter.bat', args, env).file).toBe('user-sdk/flutter.bat')
  })

  it('preserves archives after a failed Flutter cache import', async () => {
    const home = await root(); const scratch = await root()
    const input = join(home, '.pub-preload-cache', 'foo-1.0.tar.gz')
    await file(input)
    run.mockResolvedValueOnce({ stdout: '', stderr: 'invalid data', exitCode: 1 })
    await expect(preloadFlutterPackages(home, scratch, signal())).rejects.toThrow(/invalid data/)
    expect(existsSync(input)).toBe(true)
  })

  it('probes Flutter offline through the bundled Dart SDK cache and refuses an empty cache', async () => {
    const stage = await root(); const scratch = await root()
    const home = join(stage, 'flutter')
    await file(join(home, 'bin', process.platform === 'win32' ? 'flutter.bat' : 'flutter')); await file(join(home, 'bin', 'cache', 'dart-sdk', 'bin', nativeName('dart')))
    await file(join(home, 'bin', 'mingit', 'cmd', 'git.exe'))
    await file(join(home, '.git', 'HEAD'))
    await file(join(home, 'bin', 'cache', 'flutter_tools.snapshot'))
    const metadata = join(home, 'bin', 'cache', 'flutter.version.json')
    await file(metadata, JSON.stringify({ frameworkVersion: '3.47.9' }))
    run.mockResolvedValueOnce(success('Dart SDK version: 3.10.0\n'))
    run.mockResolvedValueOnce(success('git version 2.55.0.windows.1\n'))
    expect(await probePortableTool(manifestRow('flutter'), stage, {}, scratch, signal())).toMatchObject({ tool: 'flutter', version: '3.47.9', home })
    expect(run.mock.calls.at(-1)?.[0]).toBe(join(home, 'bin', 'mingit', 'cmd', 'git.exe'))
    await writeFile(metadata, JSON.stringify({ frameworkVersion: '3.0.0' }))
    run.mockResolvedValueOnce(success('Dart SDK version: 3.10.0\n'))
    await expect(probePortableTool(manifestRow('flutter'), stage, {}, scratch, signal())).rejects.toThrow(/framework version/)
    const withoutCache = await root(); await file(join(withoutCache, 'flutter', 'bin', process.platform === 'win32' ? 'flutter.bat' : 'flutter'))
    await expect(probePortableTool(manifestRow('flutter'), withoutCache, {}, scratch, signal())).rejects.toThrow(/Dart SDK cache/u)
  })
})

const manifestRow = (tool: 'php' | 'cpp' | 'rust' | 'flutter') => PORTABLE_TOOL_MANIFEST.find((row) => row.tool === tool)!

async function setup(languages: LanguageId[]) {
  const workspace = await root()
  let scope: ProjectSetupScope = { workspacePath: workspace, userId: 'fixture-user', ownerId: 'fixture-window', trusted: true }
  const install = vi.fn(async (input: { manifestId: string; assertApproved(): Promise<void> }): Promise<ProjectToolInstallation> => {
    await input.assertApproved()
    const entry = PORTABLE_TOOL_MANIFEST.find((row) => row.id === input.manifestId)!
    const home = join(workspace, 'store', entry.id); const executable = join(home, entry.tool === 'cmake' ? 'bin' : '', nativeName(entry.tool))
    await file(executable)
    if (entry.tool === 'node') await file(join(home, ...(process.platform === 'win32' ? [] : ['lib']), 'node_modules/npm/bin/npm-cli.js'))
    return { tool: entry.tool, home, executable, version: entry.version }
  })
  const decision = vi.fn(async () => 'fixture-ledger-decision')
  const options = { storeRoot: join(workspace, 'store'), provisioning: { installProjectTool: install }, currentScope: () => scope, recordDecision: decision, detect: () => languages, discoverExisting: () => null, platform: 'win32-x64' }
  return { workspace, install, decision, options, service: new ProjectSetupService(options), scope: () => scope, changeOwner: () => { scope = { ...scope, ownerId: 'other-window' } } }
}
const approve = (plan: ProjectSetupPlan, ids = plan.entries.filter((entry) => entry.action !== 'manual').map((entry) => entry.id)) => ({ planId: plan.id, approved: true, entryIds: ids, acceptedLicenseIds: [] })
async function settled(service: ProjectSetupService, scope: ProjectSetupScope, plan: ProjectSetupPlan): Promise<ProjectSetupPlan> {
  let result = plan
  await vi.waitFor(async () => { result = await service.status(scope, { planId: plan.id }); expect(result.state).not.toBe('running') }, { timeout: 10_000 })
  return result
}
describe('bounded project-specific runtime coverage', () => {
  it.each(['node', 'dotnet', 'cmake'] as const)('offers only missing %s with exact consent, then reuses healthy tools in the same session', async (language) => {
    const f = await setup([language]); const scope = f.scope()
    const plan = await f.service.plan(scope, { workspacePath: f.workspace })
    expect(plan.entries.map((row) => row.tool)).toEqual([language]); expect(f.install).not.toHaveBeenCalled()
    expect(f.service.environmentSnapshot(scope)).toEqual({})
    await f.service.approve(scope, approve(plan))
    expect((await settled(f.service, scope, plan)).entries[0]?.state).toBe('ready')
    const review = await f.service.plan(scope, { workspacePath: f.workspace })
    expect(review.entries[0]?.state).toBe('ready'); expect(review.approvedEntryIds).toEqual([])
    await f.service.approve(scope, approve(review)); await settled(f.service, scope, review)
    expect(f.install).toHaveBeenCalledTimes(1)
    expect(f.service.environmentSnapshot(scope).PATH).toContain(join(f.workspace, 'store'))
    if (language === 'dotnet') { expect(f.service.environmentSnapshot(scope).DOTNET_ROOT).toContain(manifest(language).id); expect(f.service.toolchainsSnapshot(scope)[0]?.tool).toBe('dotnet') }
    if (language === 'cmake') expect(f.service.toolchainsSnapshot(scope)).toEqual([]) // no invented c-compiler row
    f.changeOwner()
    expect(f.service.environmentSnapshot(f.scope())).toEqual({})
    expect((await f.service.plan(f.scope(), { workspacePath: f.workspace })).entries[0]?.state).toBe('planned')
    expect(new ProjectSetupService(f.options).environmentSnapshot(f.scope())).toEqual({})
  })
  it('offers reviewed downloads where pinned (cpp/cmake/python) and never expands an empty selection', async () => {
    const f = await setup(['cpp', 'cmake', 'python'])
    const plan = await f.service.plan(f.scope(), { workspacePath: f.workspace })
    expect(plan.entries.map((row) => [row.language, row.state])).toEqual([['cpp', 'planned'], ['cmake', 'planned'], ['python', 'planned']])
    expect(plan.entries.find((row) => row.language === 'cpp')?.source).toContain('winlibs_mingw')
    expect(plan.entries[2]?.message).toMatch(/pip and real venv/u)
    await expect(f.service.approve(f.scope(), approve(plan, []))).rejects.toMatchObject({ code: 'E-SETUP-EMPTY' })
    await expect(f.service.approve(f.scope(), approve(plan, ['manual-python']))).rejects.toMatchObject({ code: 'E-SETUP-TOOLS' })
    expect(f.install).not.toHaveBeenCalled()
    const empty = await setup([]); const emptyPlan = await empty.service.plan(empty.scope(), { workspacePath: empty.workspace })
    expect(emptyPlan.entries).toEqual([]); expect(emptyPlan.state).toBe('review')
    await expect(empty.service.approve(empty.scope(), approve(emptyPlan))).rejects.toMatchObject({ code: 'E-SETUP-EMPTY' })
  })
  it('fails closed on a wrong installation identity and does not publish aliases', async () => {
    const f = await setup(['node'])
    f.install.mockResolvedValueOnce({ tool: 'jdk', version: '21.0.13', home: resolve(f.workspace), executable: join(f.workspace, 'java.exe') })
    const plan = await f.service.plan(f.scope(), { workspacePath: f.workspace }); await f.service.approve(f.scope(), approve(plan))
    expect((await settled(f.service, f.scope(), plan)).state).toBe('failed'); expect(f.service.environmentSnapshot(f.scope())).toEqual({})
  })
})

describe('no-extraction reuse after a restart', () => {
  // The REAL php row and the REAL downloaded publisher zip (hash-verified) stand in
  // for any tool: the reuse path must be entry-agnostic.
  const phpRow = () => PORTABLE_TOOL_MANIFEST.find((row) => row.id === 'php-8.4.27-win-x64')!
  const artifact = () => new URL('../../../../docs/implementation/manual-engineering/official-artifacts/php-8.4.27-1-nts-Win32-vs17-x64.zip', import.meta.url)
  const installInput = (signal: AbortSignal, progress: (state: string) => void) => ({
    manifestId: phpRow().id, scopeKey: 'reuse-fixture', signal, environment: {},
    assertApproved: async () => undefined,
    progress: (patch: { state?: string }) => { if (patch.state !== undefined) progress(patch.state) }
  })
  const service = (storeRoot: string): { installProjectTool(input: unknown): Promise<ProjectToolInstallation> } => {
    const provisioning = new ProvisioningService({
      // installProjectTool never touches the env-catalog repository; the constructor
      // only needs the interrupted-job reconciliation to see an empty list.
      environment: { listInstallJobs: () => [] } as never, activeCatalog: () => null,
      requestConsent: async () => false, storeRoot
    })
    return provisioning
  }

  it.skipIf(!existsSync(new URL('../../../../docs/implementation/manual-engineering/official-artifacts/php-8.4.27-1-nts-Win32-vs17-x64.zip', import.meta.url)))(
    'a published tree with its verified archive becomes ready via probe alone — no download, no extract',
    async () => {
      const store = await root()
      const destination = projectToolDestination(store, 'reuse-fixture', phpRow().id)
      // A previously published tree: extracted php layout plus the retained archive.
      await file(join(destination, 'php.exe')); await file(join(destination, 'ext', 'x')); await file(join(destination, 'dev', 'x'))
      const { copyFile } = await import('node:fs/promises')
      await copyFile(artifact(), join(destination, basename(new URL(phpRow().url).pathname)))
      const states: string[] = []
      run.mockResolvedValueOnce(success('8.4.27'))
      const result = await service(store).installProjectTool(installInput(signal(), (state) => states.push(state)))
      expect(result).toMatchObject({ tool: 'php', version: '8.4.27' })
      expect(states).toEqual(['verifying', 'probing', 'ready'])
      expect(states).not.toContain('downloading')
      expect(states).not.toContain('extracting')
    }, 120_000)

  it.skipIf(!existsSync(new URL('../../../../docs/implementation/manual-engineering/official-artifacts/php-8.4.27-1-nts-Win32-vs17-x64.zip', import.meta.url)))(
    'a published tree that fails its fresh probe is rebuilt from the verified retained archive — no download',
    async () => {
      const store = await root()
      const destination = projectToolDestination(store, 'reuse-fixture', phpRow().id)
      // Retained archive verifies, but the tree is broken (no php.exe).
      await file(join(destination, 'ext', 'x')); await file(join(destination, 'dev', 'x'))
      const { copyFile } = await import('node:fs/promises')
      await copyFile(artifact(), join(destination, basename(new URL(phpRow().url).pathname)))
      const states: string[] = []
      // The rebuild's stage probe is the only spawn in this test.
      run.mockResolvedValueOnce(success('8.4.27'))
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('fixture network refused'))
      try {
        const result = await service(store).installProjectTool(installInput(signal(), (state) => states.push(state)))
        expect(result).toMatchObject({ tool: 'php', version: '8.4.27' })
        // The broken tree was probed first, then rebuilt from the verified archive.
        expect(states).toContain('probing')
        expect(states).toContain('extracting')
        expect(states).toContain('ready')
        expect(states).not.toContain('downloading')
        expect(fetchSpy).not.toHaveBeenCalled()
      } finally { fetchSpy.mockRestore() }
    }, 120_000)
})
