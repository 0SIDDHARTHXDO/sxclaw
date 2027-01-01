import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { dotnetRuntimeTarget, hasDotnetRuntime, hasDotnetSdk, ProjectSetupService, type ProjectSetupScope } from './project-setup-service'
import type { ProjectSetupPlan } from '../../../../packages/shared-contracts/src/project-setup'
import { portableToolManifestEntrySchema, PORTABLE_TOOL_MANIFEST } from './project-setup-manifest'
import { applyAndroidWrapperRepair, planAndroidWrapperRepair, validateAndroidGradleWrapper } from './android-gradle'
import { LanguageToolchainService } from './language-toolchains'
import { openDatabase, type OpenAssistDatabase } from '@openassist/database'

const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })
const jdkBinary = (name: 'java' | 'javac') => join('jdk', 'bin', process.platform === 'win32' ? name + '.exe' : name)
async function fixture(languages: ('java' | 'node' | 'python' | 'ruby' | 'rust')[] = ['java']) {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-setup-test-')); roots.push(root)
  let scope: ProjectSetupScope = { workspacePath: root, ownerId: 'window-a', userId: 'user-a', trusted: true }
  const recordDecision = vi.fn(async () => 'decision-1')
  const installProjectTool = vi.fn(async (input: Parameters<import('./provisioning-service').ProvisioningService['installProjectTool']>[0]) => {
    await input.assertApproved()
    await mkdir(join(root, 'jdk/bin'), { recursive: true })
    await writeFile(join(root, jdkBinary('java')), 'fixture java, never executed')
    await writeFile(join(root, jdkBinary('javac')), 'fixture javac, never executed')
    await writeFile(join(root, 'jdk/release'), 'JAVA_VERSION="21.0.13"')
    return { tool: 'jdk' as const, home: join(root, 'jdk'), executable: join(root, jdkBinary('java')), version: '21.0.13' }
  })
  const options = { storeRoot: join(root, 'store'), currentScope: () => scope, recordDecision, provisioning: { installProjectTool }, detect: () => languages, discoverExisting: () => null, platform: 'win32-x64' }
  const service = new ProjectSetupService(options)
  return { root, service, options, installProjectTool, recordDecision, scope: () => scope, setScope: (value: ProjectSetupScope) => { scope = value } }
}
async function settle(service: ProjectSetupService, scope: ProjectSetupScope, plan: ProjectSetupPlan, timeoutMs = 2000): Promise<ProjectSetupPlan> {
  let result = plan
  const deadline = Date.now() + timeoutMs
  do {
    result = await service.status(scope, { planId: plan.id })
    if (result.state !== 'running') return result
    await new Promise((resolve) => setTimeout(resolve, 20))
  } while (Date.now() < deadline)
  throw new Error(`Setup did not settle within ${timeoutMs} ms (${result.entries.map(e => e.language + '=' + e.state).join(', ')})`)
}
const approval = (plan: ProjectSetupPlan, entryIds = plan.entries.filter((entry) => entry.action !== 'manual').map((entry) => entry.id)) => ({ planId: plan.id, approved: true, entryIds, acceptedLicenseIds: [] })

describe.runIf(process.platform === 'win32')('native compiler reuse', () => {
  it('offers a new approved probe of managed per-user Python in the next project without reinstalling', async () => {
    const f = await fixture(['python'])
    const storeRoot = join(f.root, 'managed')
    const service = new ProjectSetupService({ ...f.options, storeRoot })
    const first = join(f.root, 'first')
    const second = join(f.root, 'second')
    await Promise.all([mkdir(first), mkdir(second)])
    f.setScope({ ...f.scope(), workspacePath: first })
    const initial = await service.plan(f.scope(), { workspacePath: first })
    const row = initial.entries.find(e => e.language === 'python')!
    expect(row.action).toBe('download')
    const home = row.destination!
    await mkdir(home, { recursive: true })
    const executable = join(home, 'python.exe')
    await writeFile(executable, 'test fixture, never executed')
    f.setScope({ ...f.scope(), workspacePath: second })
    const next = () => service.plan(f.scope(), { workspacePath: second })
    expect((await next()).entries[0]).toMatchObject({ action: 'download', destination: home })
    await writeFile(join(home, 'python' + row.version!.split('.').slice(0, 2).join('') + '.dll'), 'runtime')
    expect((await next()).entries[0]).toMatchObject({ action: 'probe', destination: executable, state: 'planned' })
    expect(f.recordDecision).not.toHaveBeenCalled()
    expect(f.installProjectTool).not.toHaveBeenCalled()
    f.setScope({ ...f.scope(), workspacePath: f.root })
    expect((await service.plan(f.scope(), { workspacePath: f.root })).entries[0]?.action).not.toBe('probe')
  })

  it('requires the reviewed Ruby extractor and explains the Rust linker prerequisite', async () => {
    const f = await fixture(['ruby', 'rust'])
    const plan = await f.service.plan(f.scope(), { workspacePath: f.root })
    const ruby = plan.entries.find(e => e.tool === 'ruby')!
    const helper = plan.entries.find(e => e.tool === '7zr')!
    expect(ruby.dependencies).toEqual([helper.id])
    expect(plan.entries.indexOf(helper)).toBeLessThan(plan.entries.indexOf(ruby))
    expect(plan.entries.find(e => e.tool === 'rust')?.message).toContain('Windows SDK')
    await expect(f.service.approve(f.scope(), approval(plan, [ruby.id]))).rejects.toMatchObject({ code: 'E-SETUP-DEPENDENCY' })
    expect(f.installProjectTool).not.toHaveBeenCalled()
  })

  it('offers Maven only for pom.xml projects and requires the Java prerequisite', async () => {
    const f = await fixture([])
    const { detect: _mockDetector, ...options } = f.options
    const service = new ProjectSetupService(options)
    const input = { workspacePath: f.root }
    await writeFile(join(f.root, 'Main.java'), 'class Main {}')
    expect((await service.plan(f.scope(), input)).entries.some(e => e.tool === 'maven')).toBe(false)
    await writeFile(join(f.root, 'pom.xml'), '<project/>')
    const plan = await service.plan(f.scope(), input)
    const jdk = plan.entries.find(e => e.tool === 'jdk')!
    const maven = plan.entries.find(e => e.tool === 'maven')!
    expect(maven).toMatchObject({ action: 'download', dependencies: [jdk.id], state: 'planned' })
    expect(maven.source).toMatch(/^https:\/\/repo\.maven\.apache\.org\//u)
    expect(maven.checksum).toMatch(/^sha512:[a-f0-9]{128}$/u)
    expect(f.installProjectTool).not.toHaveBeenCalled()
  })

  it('discovers complete MinGW and Go installs outside the project without executing them, then offers portable alternatives after probe failure', async () => {
    const f = await fixture([])
    const sdk = await mkdtemp(join(tmpdir(), 'sxclaw-local-sdk-'))
    roots.push(sdk)
    const bin = join(sdk, 'bin')
    await mkdir(bin)
    await mkdir(join(sdk, 'src/runtime'), { recursive: true })
    await writeFile(join(sdk, 'src/runtime/runtime.go'), '')
    for (const exe of ['go.exe', 'g++.exe', 'gcc.exe']) await writeFile(join(bin, exe), 'fixture only')
    const inside = join(f.root, 'bin')
    await mkdir(inside)
    for (const exe of ['g++.exe', 'gcc.exe']) await writeFile(join(inside, exe), 'project file')
    const { discoverExisting: _mockDiscovery, ...options } = f.options
    const probeExisting = vi.fn(async () => { throw Error('Compiler cannot link') })
    const service = new ProjectSetupService({ ...options, detect: () => ['cpp', 'go'], probeExisting })
    const original = process.env.PATH
    try {
      process.env.PATH = [inside, bin].join(';')
      const plan = await service.plan(f.scope(), { workspacePath: f.root })
      expect(plan.entries).toMatchObject([
        { tool: 'cpp', action: 'probe', destination: join(bin, 'g++.exe') },
        { tool: 'go', action: 'probe', destination: join(bin, 'go.exe') }
      ])
      expect(probeExisting).not.toHaveBeenCalled()
      expect(f.installProjectTool).not.toHaveBeenCalled()
      const started = await service.approve(f.scope(), approval(plan))
      expect((await settle(service, f.scope(), started)).state).toBe('failed')
      const retry = await service.plan(f.scope(), { workspacePath: f.root })
      expect(retry.entries.map(row => row.action)).toEqual(['download', 'download'])
      expect(probeExisting).toHaveBeenCalledTimes(2)
      expect(f.installProjectTool).not.toHaveBeenCalled()
    } finally {
      if (original === undefined) delete process.env.PATH
      else process.env.PATH = original
    }
  })
})

describe('project setup consent and isolation', () => {
  it('distinguishes a runtime-only host from a .NET SDK installation', async () => {
    const f = await fixture()
    const host = join(f.root, 'dotnet.exe')
    await writeFile(host, '')
    expect(hasDotnetSdk(host)).toBe(false)
    await mkdir(join(f.root, 'sdk/10.0.404'), { recursive: true })
    expect(hasDotnetSdk(host)).toBe(false)
    await writeFile(join(f.root, 'sdk/10.0.404/dotnet.dll'), '')
    expect(hasDotnetSdk(host)).toBe(true)
  })
  it('does not download during planning, refuses empty/extraneous approvals, and never expands to the global catalog', async () => {
    const f = await fixture()
    const plan = await f.service.plan(f.scope(), { workspacePath: f.root })
    expect(plan.entries.map((entry) => entry.id)).toEqual(['temurin-21-win-x64'])
    expect(f.installProjectTool).not.toHaveBeenCalled()
    await expect(f.service.approve(f.scope(), approval(plan, []))).rejects.toMatchObject({ code: 'E-SETUP-EMPTY' })
    await expect(f.service.approve(f.scope(), approval(plan, ['node']))).rejects.toMatchObject({ code: 'E-SETUP-TOOLS' })
    expect(f.recordDecision).not.toHaveBeenCalled()
  })
  it('records denial with no execution and requires a new plan to retry', async () => {
    const f = await fixture()
    const plan = await f.service.plan(f.scope(), { workspacePath: f.root })
    expect((await f.service.approve(f.scope(), { ...approval(plan), approved: false })).state).toBe('denied')
    await expect(f.service.approve(f.scope(), approval(plan))).rejects.toMatchObject({ code: 'E-SETUP-PLAN' })
    expect(f.installProjectTool).not.toHaveBeenCalled()
  })
  it('supports no-winget portable approval and exposes JDK alias only after success', async () => {
    const f = await fixture()
    const plan = await f.service.plan(f.scope(), { workspacePath: f.root })
    expect(f.service.environmentSnapshot(f.scope())).toEqual({})
    await f.service.approve(f.scope(), approval(plan))
    expect((await settle(f.service, f.scope(), plan)).state).toBe('completed')
    expect(f.service.environmentSnapshot(f.scope()).JAVA_HOME).toBe(join(f.root, 'jdk'))
    expect(f.service.toolchainsSnapshot(f.scope())[0]).toMatchObject({ tool: 'jdk', health: 'healthy' })
    expect(f.recordDecision).toHaveBeenCalledTimes(1)
  })
  it('invalidates cached readiness when a probed executable changes', async () => {
    const f = await fixture()
    const plan = await f.service.plan(f.scope(), { workspacePath: f.root })
    await f.service.approve(f.scope(), approval(plan))
    expect((await settle(f.service, f.scope(), plan)).state).toBe('completed')
    expect(f.service.environmentSnapshot(f.scope()).JAVA_HOME).toBe(join(f.root, 'jdk'))
    await writeFile(join(f.root, jdkBinary('javac')), 'changed compiler bytes')
    expect(f.service.environmentSnapshot(f.scope())).toEqual({})
    const next = await f.service.plan(f.scope(), { workspacePath: f.root })
    expect(next.entries[0]?.state).not.toBe('ready')
    expect(f.installProjectTool).toHaveBeenCalledTimes(1)
  })

  it('keeps failures failed, never ready, and allows explicit fresh retry', async () => {
    const f = await fixture()
    f.installProjectTool.mockRejectedValueOnce(new Error('native javac probe failed'))
    const plan = await f.service.plan(f.scope(), { workspacePath: f.root })
    await f.service.approve(f.scope(), approval(plan))
    const result = await settle(f.service, f.scope(), plan)
    expect(result.entries[0]?.state).toBe('failed'); expect(result.state).toBe('failed')
    expect(f.service.toolchainsSnapshot(f.scope())).toEqual([])
    const retry = await f.service.plan(f.scope(), { workspacePath: f.root })
    expect(retry.id).not.toBe(plan.id); expect(retry.approvedEntryIds).toEqual([])
  })
  it('fails closed when durable approval fails', async () => {
    const f = await fixture(); f.recordDecision.mockResolvedValueOnce('')
    const plan = await f.service.plan(f.scope(), { workspacePath: f.root })
    await expect(f.service.approve(f.scope(), approval(plan))).rejects.toMatchObject({ code: 'E-SETUP-LEDGER' })
    expect(f.installProjectTool).not.toHaveBeenCalled()
  })
  it('rejects cross-window, cross-user and changed workspace plans and hides stale snapshots', async () => {
    const f = await fixture()
    const plan = await f.service.plan(f.scope(), { workspacePath: f.root })
    const original = f.scope()
    for (const change of [{ ownerId: 'window-b' }, { userId: 'user-b' }, { trusted: false }]) {
      f.setScope({ ...original, ...change })
      await expect(f.service.approve(f.scope(), approval(plan))).rejects.toMatchObject({ code: 'E-SETUP-SCOPE' })
      expect(f.service.environmentSnapshot(original)).toEqual({})
    }
    f.setScope(original)
    const other = join(f.root, 'other'); await mkdir(other)
    f.setScope({ ...original, workspacePath: other })
    await expect(f.service.status(f.scope(), { planId: plan.id })).rejects.toMatchObject({ code: 'E-SETUP-SCOPE' })
  })
  it('binds artifacts to stable user/workspace but never carries grants/readiness into another window or restart', async () => {
    const f = await fixture()
    const first = await f.service.plan(f.scope(), { workspacePath: f.root })
    f.setScope({ ...f.scope(), ownerId: 'window-b' })
    const next = await f.service.plan(f.scope(), { workspacePath: f.root })
    expect(next.entries[0]?.destination).toBe(first.entries[0]?.destination)
    expect(next.approvedEntryIds).toEqual([])
    const restarted = new ProjectSetupService(f.options)
    expect(restarted.environmentSnapshot(f.scope())).toEqual({})
    expect((await restarted.plan(f.scope(), { workspacePath: f.root })).entries[0]?.destination).toBe(first.entries[0]?.destination)
    f.setScope({ ...f.scope(), userId: 'different-user' })
    expect((await restarted.plan(f.scope(), { workspacePath: f.root })).entries[0]?.destination).not.toBe(first.entries[0]?.destination)
  })
  it('keeps cancellation terminal even if installer completes late', async () => {
    const f = await fixture()
    let finish!: () => void
    const gate = new Promise<void>((resolve) => { finish = resolve })
    f.installProjectTool.mockImplementationOnce(async () => { await gate; return { tool: 'jdk', home: f.root, executable: 'java', version: '21.0.13' } })
    const plan = await f.service.plan(f.scope(), { workspacePath: f.root })
    await f.service.approve(f.scope(), approval(plan))
    await f.service.cancel(f.scope(), { planId: plan.id }); finish()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect((await f.service.status(f.scope(), { planId: plan.id })).state).toBe('cancelled')
    expect(f.service.toolchainsSnapshot(f.scope())).toEqual([])
  })
  it('does not resurrect cancellation while the ledger is awaiting completion', async () => {
    const f = await fixture()
    let finish!: (value: string) => void
    f.recordDecision.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const plan = await f.service.plan(f.scope(), { workspacePath: f.root })
    const pending = f.service.approve(f.scope(), approval(plan))
    await vi.waitFor(() => expect(f.recordDecision).toHaveBeenCalled())
    await f.service.cancel(f.scope(), { planId: plan.id }); finish('decision')
    await expect(pending).rejects.toThrow()
    expect(f.installProjectTool).not.toHaveBeenCalled()
  })
  it('requires explicit Android licence and JDK dependencies, not emulator', async () => {
    const f = await fixture(); await mkdir(join(f.root, 'app/src/main'), { recursive: true }); await writeFile(join(f.root, 'app/src/main/AndroidManifest.xml'), '<manifest/>')
    const plan = await f.service.plan(f.scope(), { workspacePath: f.root })
    expect(plan.entries.some((entry) => /emulator|system-image/u.test(entry.id))).toBe(false)
    await expect(f.service.approve(f.scope(), approval(plan))).rejects.toMatchObject({ code: 'E-SETUP-LICENSE' })
    await expect(f.service.approve(f.scope(), approval(plan, ['android-cmdline-15859902-win']))).rejects.toMatchObject({ code: 'E-SETUP-DEPENDENCY' })
  })
  it('empty workspace is not a global-install plan and manual-only tools cannot be approved', async () => {
    const f = await fixture([])
    expect((await f.service.plan(f.scope(), { workspacePath: f.root })).entries).toEqual([])
    const python = await fixture(['python'])
    const plan = await python.service.plan(python.scope(), { workspacePath: python.root })
    await expect(python.service.approve(python.scope(), approval(plan, ['manual-python']))).rejects.toMatchObject({ code: 'E-SETUP-TOOLS' })
  })
})

describe('durable pending dependencies', () => {
  it('retains skip reasons across SQLite reopen and account/window changes without granting installation', async () => {
    const f = await fixture()
    const databasePath = join(f.root, 'pending.sqlite')
    let database = openDatabase(databasePath)
    try {
      let service = new ProjectSetupService({ ...f.options, settings: database.settings })
      const plan = await service.plan(f.scope(), { workspacePath: f.root })
      await service.defer(f.scope(), { planId: plan.id, entryIds: [plan.entries[0]!.id], reason: 'Install after meeting' })
      database.close(); database = openDatabase(databasePath)
      f.setScope({ ...f.scope(), ownerId: 'window-b', userId: 'user-b' })
      service = new ProjectSetupService({ ...f.options, settings: database.settings })
      const pending = await service.pending(f.scope(), { workspacePath: f.root })
      expect(pending.dependencies[0]).toMatchObject({ status: 'deferred', reason: 'Install after meeting', required: true })
      expect(service.environmentSnapshot(f.scope())).toEqual({})
      expect(f.installProjectTool).not.toHaveBeenCalled()
      await expect(service.removePending(f.scope(), { workspacePath: f.root, entryId: plan.entries[0]!.id })).rejects.toMatchObject({ code: 'E-SETUP-REQUIRED' })
      expect((await service.pending(f.scope(), { workspacePath: f.root })).dependencies[0]?.status).toBe('deferred')
      const noRequirements = new ProjectSetupService({ ...f.options, settings: database.settings, detect: () => [] })
      expect((await noRequirements.removePending(f.scope(), { workspacePath: f.root, entryId: plan.entries[0]!.id })).dependencies).toEqual([])
    } finally { database.close() }
  })

  it('restores running history as interrupted, never as approved or ready', async () => {
    const f = await fixture()
    const database = openDatabase(join(f.root, 'interrupted.sqlite'))
    try {
      const { ProjectDependencyState } = await import('./project-dependency-state')
      const state = new ProjectDependencyState(database.settings)
      const plan = await f.service.plan(f.scope(), { workspacePath: f.root })
      plan.state = 'running'; plan.entries[0]!.state = 'downloading'; plan.approvedEntryIds = [plan.entries[0]!.id]
      state.reconcile(plan, Date.now())
      const restarted = new ProjectSetupService({ ...f.options, settings: database.settings })
      const pending = await restarted.pending(f.scope(), { workspacePath: f.root })
      expect(pending.dependencies[0]).toMatchObject({ status: 'interrupted', entry: { state: 'cancelled' } })
      expect(pending.history[0]).toMatchObject({ state: 'cancelled', approvedEntryIds: [] })
      expect(f.installProjectTool).not.toHaveBeenCalled()
    } finally { database.close() }
  })
})

describe('manifest and wrapper repair', () => {
  it('pins official SHA-256s and rejects command-bearing or insecure manifests', () => {
    for (const entry of PORTABLE_TOOL_MANIFEST) expect(portableToolManifestEntrySchema.safeParse(entry).success).toBe(true)
    const first = PORTABLE_TOOL_MANIFEST[0]!
    expect(portableToolManifestEntrySchema.safeParse({ ...first, sha256: 'guessed' }).success).toBe(false)
    expect(portableToolManifestEntrySchema.safeParse({ ...first, command: 'winget install' }).success).toBe(false)
    expect(portableToolManifestEntrySchema.safeParse({ ...first, url: 'http://github.com/tool' }).success).toBe(false)
  })
  it('repairs only approved pinned properties and rejects stale content', async () => {
    const f = await fixture(); const repair = planAndroidWrapperRepair(f.root)
    expect(validateAndroidGradleWrapper(repair.content).wrapper?.version).toBe('8.9')
    await applyAndroidWrapperRepair(repair, async () => undefined, new AbortController().signal)
    const stale = planAndroidWrapperRepair(f.root)
    await writeFile(join(f.root, 'gradle/wrapper/gradle-wrapper.properties'), 'user changes')
    await expect(applyAndroidWrapperRepair(stale, async () => undefined, new AbortController().signal)).rejects.toThrow(/changed/u)
  })
  it('preserves valid wrapper comments and custom network timeout instead of rewriting them', async () => {
    const f = await fixture()
    await mkdir(join(f.root, 'gradle/wrapper'), { recursive: true })
    const content = `# keep my project settings\ndistributionUrl=https\\://downloads.gradle.org/distributions/gradle-8.9-bin.zip\ndistributionSha256Sum=${PORTABLE_TOOL_MANIFEST.find(entry => entry.id === 'gradle-8.9')!.sha256}\nnetworkTimeout=45000\n`
    await writeFile(join(f.root, 'gradle/wrapper/gradle-wrapper.properties'), content)
    expect(planAndroidWrapperRepair(f.root).content).toBe(content)
  })

  it('legacy auto-install preferences and global install calls cannot launch winget', async () => {
    const spawn = vi.fn()
    const database = { settings: { get: () => ({ enabled: true }), set: vi.fn() } } as unknown as OpenAssistDatabase
    const service = new LanguageToolchainService({ database, spawnImpl: spawn as never })
    expect(service.autoInstall).toBe(false)
    expect(service.setAutoInstall(true)).toBe(false)
    await service.ensureForTemplate('java-maven')
    expect(await service.installMissing()).toBe(0)
    expect(await service.install('java')).toMatch(/Project setup/u)
    expect(spawn).not.toHaveBeenCalled()
  })
})

it('offers the exact legacy targeting packs from SDK-style multi-target projects', async () => {
  const f=await fixture([])
  await writeFile(join(f.root,'Demo.csproj'),'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFrameworks>net472;net48;net8.0</TargetFrameworks></PropertyGroup></Project>')
  const {detect: _mockDetection,...options}=f.options
  const service=new ProjectSetupService(options)
  const original=process.env['ProgramFiles(x86)']
  process.env['ProgramFiles(x86)']=join(f.root,'empty-reference-store')
  try {
    const plan=await service.plan(f.scope(),{workspacePath:f.root})
    for (const version of ['4.7.2','4.8']) {
      expect(plan.entries.some(entry=>entry.tool==='netfx'+version.replaceAll('.','') && entry.action==='download')).toBe(true)
    }
  } finally {
    if(original===undefined) delete process.env['ProgramFiles(x86)']
    else process.env['ProgramFiles(x86)']=original
  }
})

it.runIf(process.env.SXCLAW_VERIFY_PYTHON === '1')('discovers the actual system Python and reuses its verified interpreter', async () => {
  const f=await fixture(['python'])
  const {discoverExisting: _fixturePath, ...options}=f.options
  const service=new ProjectSetupService(options)
  const plan=await service.plan(f.scope(),{workspacePath:f.root})
  const python=plan.entries.find(entry=>entry.language==='python')
  expect(python?.action).toBe('probe')
  await service.approve(f.scope(),approval(plan))
  // This integration test launches the actual installed interpreter, including on busy CI hosts.
  const result=await settle(service,f.scope(),plan,10_000)
  expect(result.entries.find(entry=>entry.language==='python')).toMatchObject({state:'ready'})
  expect((await service.environment(f.scope())).PATH).toContain('Python')
}, 15_000)

it('offers a Windows compiler for the C++20 language dialect of a calculator project', async () => {
  const f = await fixture([])
  await writeFile(join(f.root, 'CMakeLists.txt'), 'project(calculator LANGUAGES CXX)\nset(CMAKE_CXX_STANDARD 20)\n')
  const service = new ProjectSetupService({
    ...f.options, detect: () => ['cpp', 'cmake'],
    requirements: () => [{ id: 'cpp-standard', workspaceId: 'calc', root: f.root, ecosystem: 'cpp', runtimeConstraint: 'c++20',
      constraintSource: 'CMakeLists.txt:2', pkgManager: null, depsState: null, analyzedAt: Date.now() }]
  })
  const plan = await service.plan(f.scope(), { workspacePath: f.root })
  expect(plan.entries.find(entry => entry.language === 'cpp')).toMatchObject({action: 'download', state: 'planned'})
})

it('checks the exact runtime channel independently of a newer installed SDK', async () => {
  const f = await fixture()
  const target = { ecosystem: 'dotnet' as const, constraintSource: 'Demo.csproj:4', runtimeConstraint: '>=8.0' }
  expect(dotnetRuntimeTarget([target])).toBe('8.0')
  expect(dotnetRuntimeTarget([target, { ...target, runtimeConstraint: '>=10.0' }])).toBeNull()
  expect(dotnetRuntimeTarget([{ ...target, constraintSource: 'global.json:2' }])).toBeNull()
  const host = join(f.root, 'dotnet.exe')
  for (const channel of ['11.0.0', '8.0.21']) {
    const dir = join(f.root, 'shared', 'Microsoft.NETCore.App', channel)
    await mkdir(dir, { recursive: true })
    expect(hasDotnetRuntime(host, '8.0')).toBe(false)
    await writeFile(join(dir, 'System.Private.CoreLib.dll'), '')
  }
  expect(hasDotnetRuntime(host, '8.0')).toBe(true)
})
