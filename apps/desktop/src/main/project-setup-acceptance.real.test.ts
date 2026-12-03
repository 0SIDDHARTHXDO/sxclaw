import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { expect, it, vi } from 'vitest'
import { openDatabase, type OpenAssistDatabase } from '@openassist/database'
import type { PermissionDecision } from '@openassist/shared-contracts'
import type { ProjectSetupPlan } from '../../../../packages/shared-contracts/src/project-setup'
import * as androidProcess from './android-process'
import { readJdkRelease } from './android-toolchain'
import { PORTABLE_TOOL_MANIFEST } from './project-setup-manifest'
import { ProjectSetupService, type ProjectSetupScope } from './project-setup-service'
import { ProvisioningService, type ProjectToolInstallation, type ProjectToolInstallInput } from './provisioning-service'

// Optional NETWORK acceptance, never part of the ordinary offline suite. No retries.
// See docs/implementation/reliability-upgrade-2026-11-10/jdk-acceptance.md.
const optedIn = process.env.SXCLAW_REAL_JDK21_ACCEPTANCE === '1'
const repository = fileURLToPath(new URL('../../../../', import.meta.url))
const evidenceDirectory = join(repository, 'docs', 'implementation', 'reliability-upgrade-2026-11-10')
const isolatedEnvKeys = ['TEMP', 'TMP', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA'] as const
const inside = (parent: string, child: string): boolean => {
  const part = relative(resolve(parent), resolve(child))
  return part !== '' && part !== '..' && !part.startsWith(`..${sep}`) && !isAbsolute(part)
}
const errorDetails = (error: unknown, depth = 0): Record<string, unknown> => {
  if (!(error instanceof Error)) return { message: String(error) }
  return {
    name: error.name, message: error.message, stack: error.stack,
    ...('code' in error ? { code: error.code } : {}),
    ...(error.cause !== undefined && depth < 5 ? { cause: errorDetails(error.cause, depth + 1) } : {})
  }
}
async function digestFile(path: string): Promise<{ sha256: string; bytes: number }> {
  const digest = createHash('sha256')
  let bytes = 0
  for await (const chunk of createReadStream(path)) { digest.update(chunk as Buffer); bytes += (chunk as Buffer).length }
  return { sha256: digest.digest('hex'), bytes }
}
async function inventory(root: string): Promise<Array<{ path: string; kind: string; sha256?: string; bytes?: number }>> {
  const rows: Array<{ path: string; kind: string; sha256?: string; bytes?: number }> = []
  const visit = async (directory: string): Promise<void> => {
    for (const item of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(directory, item.name)
      const local = relative(root, path)
      // The separately asserted SQLite permission ledger is the ONLY expected decline write.
      if (local === 'database') continue
      if (item.isSymbolicLink()) throw new Error(`Unexpected link in owned fixture: ${path}`)
      rows.push({ path: local, kind: item.isDirectory() ? 'directory' : 'file', ...(item.isFile() ? await digestFile(path) : {}) })
      if (item.isDirectory()) await visit(path)
    }
  }
  await visit(root)
  return rows
}

it.skipIf(!optedIn)('REAL isolated JDK21: decline, exact consent, verified native probes, reuse, owner invalidation', { timeout: 570_000, retry: 0, repeats: 0 }, async () => {
  const startedAt = Date.now()
  const receiptPath = join(evidenceDirectory, `jdk-acceptance-${new Date(startedAt).toISOString().replace(/[:.]/gu, '-')}.json`)
  const requests: Array<Record<string, unknown>> = []
  const probes: Array<Record<string, unknown>> = []
  const transitions: Array<{ state: string; bytes: number; at: string }> = []
  const checks: Record<string, string> = {
    planningNoSideEffects: 'not-run', declineNoSideEffects: 'not-run', exactFixtureApproval: 'not-run',
    publisherArchiveIntegrity: 'not-run', stagedNativeJavaAndJavac: 'not-run', snapshotNativeVersion: 'not-run',
    readyRereviewNoDownload: 'not-run', ownerInvalidation: 'not-run', noBundledJdk: 'not-run'
  }
  const receipt: Record<string, unknown> = {
    test: 'project-setup-acceptance.real.test.ts', optIn: 'SXCLAW_REAL_JDK21_ACCEPTANCE=1',
    startedAt: new Date(startedAt).toISOString(), verdict: 'RUNNING', readiness: 'unverified',
    node: { executable: process.execPath, version: process.version }, platform: `${process.platform}-${process.arch}`,
    scope: 'Explicit user-authorized acceptance fixture; not production UI consent or a system install.',
    requests, probes, transitions, checks, retryCount: 0,
    checksumProvenance: 'Bundled vetted publisher pin; checksumSource is retained as provenance, not fetched to redefine trust.',
    instrumentation: 'Call-through observers only: real fetch, ProvisioningService and native spawnTool results are not substituted.'
  }
  let ownedRoot: string | undefined
  let database: OpenAssistDatabase | undefined
  let setup: ProjectSetupService | undefined
  let scope: ProjectSetupScope | undefined
  let installInFlight: Promise<ProjectToolInstallation> | undefined
  let installCalls = 0
  let maxDownloadBytes = 0
  let phase = 'fixture'
  let failure: unknown
  let timer: ReturnType<typeof setTimeout> | undefined
  let latest: ProjectSetupPlan | undefined
  const originalEnv = Object.fromEntries(isolatedEnvKeys.map((key) => [key, process.env[key]]))
  const originalPath = process.env.PATH
  const originalJavaHome = process.env.JAVA_HOME
  const realFetch = globalThis.fetch.bind(globalThis)
  const realSpawnTool = androidProcess.spawnTool

  try {
    expect(`${process.platform}-${process.arch}`, 'This vetted archive is Windows x64 only').toBe('win32-x64')
    const manifest = PORTABLE_TOOL_MANIFEST.find((row) => row.id === 'temurin-21-win-x64')!
    receipt.manifest = structuredClone(manifest)
    expect(manifest).toMatchObject({
      id: 'temurin-21-win-x64', tool: 'jdk', version: '21.0.13', platform: 'win32-x64',
      url: 'https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13%2B9/OpenJDK21U-jdk_x64_windows_hotspot_21.0.13_9.zip',
      checksumSource: 'https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13%2B9/OpenJDK21U-jdk_x64_windows_hotspot_21.0.13_9.zip.sha256.txt',
      sha256: 'a4dbaa05fca4bd89d84584e58c459bd732efebb1722af80ab13c6516832004f9', sizeBytes: 205421281,
      trustedHosts: ['github.com', 'release-assets.githubusercontent.com']
    })
    const bundledPath = join(repository, 'build', 'bundled', 'bundled-runtimes.json')
    const bundled = JSON.parse(await readFile(bundledPath, 'utf8')) as { runtimes: Array<{ tool: string }> }
    expect(bundled.runtimes.some((entry) => /jdk|java/iu.test(entry.tool))).toBe(false)
    receipt.bundledManifest = { path: bundledPath, ...await digestFile(bundledPath), tools: bundled.runtimes.map((entry) => entry.tool), uploaded: false }
    checks.noBundledJdk = 'pass'
    receipt.sourceFiles = await Promise.all([
      'apps/desktop/src/main/project-setup-manifest.ts', 'apps/desktop/src/main/project-setup-service.ts',
      'apps/desktop/src/main/provisioning-service.ts', 'apps/desktop/src/main/android-process.ts',
      'packages/environment/src/artifact-download.ts', 'packages/environment/src/artifact-extract-zip.ts'
    ].map(async (path) => ({ path, ...await digestFile(join(repository, path)) })))

    ownedRoot = await mkdtemp(join(tmpdir(), 'sxclaw-jdk21-'))
    const root = ownedRoot
    receipt.ownedTempDirectory = root
    const workspace = join(root, 'workspace')
    const temporary = join(root, 'temp')
    const storeRoot = join(root, 'store')
    await mkdir(workspace)
    await mkdir(temporary)
    await writeFile(join(workspace, 'AndroidManifest.xml'), '<manifest package="example.jdkacceptance" />\n', { flag: 'wx' })
    // These are worker-local environment changes, restored below. No setx, registry,
    // user store, persistent PATH, shell installer, or downloaded working directory.
    for (const key of isolatedEnvKeys) process.env[key] = temporary
    expect(resolve(tmpdir())).toBe(resolve(temporary))
    database = openDatabase(join(root, 'database', 'fixture.sqlite'))
    const db = database
    expect(db.health().healthy).toBe(true)
    let ownerValid = true
    scope = Object.freeze({ workspacePath: await realpath(workspace), ownerId: 'jdk-fixture-owner', userId: 'jdk-fixture-user', trusted: true })
    const fixedScope = scope
    receipt.fixtureScope = fixedScope
    const provisioning = new ProvisioningService({
      environment: db.environment, storeRoot, activeCatalog: () => null,
      requestConsent: async () => { throw new Error('Catalog/bundled install is outside this JDK-only acceptance.') }
    })
    const hydrate = vi.spyOn(provisioning, 'hydrateBundledRuntimes')
    const realInstall = provisioning.installProjectTool.bind(provisioning)
    vi.spyOn(provisioning, 'installProjectTool').mockImplementation((input: ProjectToolInstallInput) => {
      installCalls += 1
      expect(input.manifestId).toBe(manifest.id)
      expect(installCalls, 'No retry or second installation is allowed').toBe(1)
      const promise = realInstall({ ...input, progress: (patch) => {
        if (patch.bytes !== undefined) maxDownloadBytes = Math.max(maxDownloadBytes, patch.bytes)
        if (patch.state !== undefined && transitions.at(-1)?.state !== patch.state) {
          transitions.push({ state: patch.state, bytes: maxDownloadBytes, at: new Date().toISOString() })
        }
        input.progress(patch)
      } }).catch((error: unknown) => { receipt.provisioningError = errorDetails(error); throw error })
      installInFlight = promise
      return promise
    })
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
      // Do not retain expiring CDN query credentials; publisher source URL is above.
      const row: Record<string, unknown> = { phase, method, url: `${url.origin}${url.pathname}`, at: new Date().toISOString() }
      requests.push(row)
      try {
        expect(['HEAD', 'GET']).toContain(method)
        expect(url.protocol).toBe('https:')
        expect(manifest.trustedHosts).toContain(url.hostname)
        const response = await realFetch(input, init)
        row.status = response.status
        row.statusText = response.statusText
        row.contentLength = response.headers.get('content-length')
        const location = response.headers.get('location')
        if (location) { const next = new URL(location, url); row.redirect = `${next.origin}${next.pathname}` }
        return response
      } catch (error) { row.error = errorDetails(error); throw error }
    })
    vi.spyOn(androidProcess, 'spawnTool').mockImplementation(async (file, args, timeoutMs, env, signal, cwd) => {
      const row: Record<string, unknown> = { phase, file, args: [...args], cwd, timeoutMs }
      probes.push(row)
      expect(['java.exe', 'javac.exe']).toContain(basename(file).toLowerCase())
      expect(args).toEqual(['-version'])
      expect(inside(storeRoot, file)).toBe(true)
      expect(cwd !== undefined && inside(root, cwd) && !inside(storeRoot, cwd)).toBe(true)
      expect(cwd !== undefined && !inside(dirname(file), cwd)).toBe(true)
      expect(env).toMatchObject({ TEMP: cwd, TMP: cwd, HOME: cwd, USERPROFILE: cwd })
      for (const key of ['JAVA_TOOL_OPTIONS', '_JAVA_OPTIONS', 'JDK_JAVA_OPTIONS', 'CLASSPATH', 'NODE_OPTIONS']) expect(env?.[key]).toBeUndefined()
      try {
        const result = await realSpawnTool(file, args, timeoutMs, env, signal, cwd)
        Object.assign(row, result)
        return result
      } catch (error) { row.error = errorDetails(error); throw error }
    })
    setup = new ProjectSetupService({
      storeRoot, provisioning, currentScope: (ownerId) => ownerValid && ownerId === fixedScope.ownerId ? fixedScope : null,
      detect: () => ['java'], discoverExisting: () => null,
      recordDecision: ({ scope: decisionScope, planId, approved, entryIds, licenseIds }) => db.permissions.recordDecision({
        runId: null, category: 'runtime.install', tier: 'medium', ruleId: 'project-setup:real-jdk21-fixture',
        target: JSON.stringify({ fixture: true, workspace: decisionScope.workspacePath, ownerId: decisionScope.ownerId, userId: decisionScope.userId, planId, entryIds, licenseIds }),
        outcome: approved ? 'confirmed' : 'denied', decidedBy: 'user', grantScope: null, expiresAt: null
      }).id
    })
    const service = setup
    const baseline = await inventory(root)
    receipt.baseline = baseline
    phase = 'planning'
    const deniedPlan = await service.plan(fixedScope, { workspacePath: workspace })
    receipt.firstPlan = deniedPlan
    expect(deniedPlan.entries.find((entry) => entry.id === manifest.id)).toMatchObject({
      language: 'java', tool: 'jdk', action: 'download', state: 'planned', source: manifest.url,
      checksum: manifest.sha256, sizeBytes: manifest.sizeBytes, version: manifest.version
    })
    expect(deniedPlan.entries.find((entry) => entry.id === 'android-cmdline-15859902-win')?.licenses).toContainEqual(expect.objectContaining({ id: 'android-sdk-terms', requiresAcceptance: true }))
    expect(await inventory(root)).toEqual(baseline)
    expect(db.permissions.listDecisions({})).toEqual([])
    expect([installCalls, requests.length, probes.length]).toEqual([0, 0, 0])
    expect(service.environmentSnapshot(fixedScope)).toEqual({})
    checks.planningNoSideEffects = 'pass'

    phase = 'decline'
    const denied = await service.approve(fixedScope, { planId: deniedPlan.id, approved: false, entryIds: [manifest.id], acceptedLicenseIds: [] })
    receipt.declinedPlan = denied
    expect(denied.state).toBe('denied')
    expect(await inventory(root)).toEqual(baseline)
    expect(existsSync(storeRoot)).toBe(false)
    expect([installCalls, requests.length, probes.length]).toEqual([0, 0, 0])
    expect(db.permissions.listDecisions({})).toHaveLength(1)
    expect(db.permissions.listDecisions({})[0]?.outcome).toBe('denied')
    receipt.noSideEffectCounts = { afterPlanningAndDecline: { installCalls, requests: requests.length, probes: probes.length }, storeExists: false, treeUnchangedExceptExplicitSqliteDecision: true }
    checks.declineNoSideEffects = 'pass'

    phase = 'approved-pipeline'
    const plan = await service.plan(fixedScope, { workspacePath: workspace })
    expect(plan.id).not.toBe(deniedPlan.id)
    receipt.approvedReview = plan
    latest = await service.approve(fixedScope, { planId: plan.id, approved: true, entryIds: [manifest.id], acceptedLicenseIds: [] })
    expect(latest.approvedEntryIds).toEqual([manifest.id])
    const decisions = db.permissions.listDecisions({})
    expect(decisions).toHaveLength(2)
    expect(decisions[1]).toMatchObject({ outcome: 'confirmed', ruleId: 'project-setup:real-jdk21-fixture', grantScope: null })
    expect(JSON.parse(decisions[1]!.target)).toMatchObject({ fixture: true, planId: plan.id, entryIds: [manifest.id], licenseIds: [] })
    receipt.decisions = decisions
    checks.exactFixtureApproval = 'pass'
    // A bounded cancellation, not a retry. Cleanup waits for the real promise below.
    const deadline = startedAt + 540_000
    timer = setTimeout(() => service.cancelOwner(fixedScope.ownerId), Math.max(1, deadline - Date.now()))
    while (latest.state === 'running' && Date.now() < deadline) {
      await delay(200)
      latest = await service.status(fixedScope, { planId: plan.id })
    }
    receipt.completedPlan = latest
    if (latest.state !== 'completed') throw new Error(`REAL JDK21 acceptance unverified: ${latest.entries.find((entry) => entry.id === manifest.id)?.message ?? latest.state}`)
    clearTimeout(timer)
    const installation = await installInFlight!
    receipt.installation = installation
    expect(latest.entries.filter((entry) => entry.id !== manifest.id).every((entry) => entry.state === 'planned' && entry.bytes === 0)).toBe(true)
    expect(transitions.map((row) => row.state)).toEqual(['downloading', 'verifying', 'extracting', 'probing', 'ready'])
    expect(maxDownloadBytes).toBe(manifest.sizeBytes)
    expect(probes).toHaveLength(2)
    expect(probes.every((row) => row.exitCode === 0 && String(row.file).includes('.stage-'))).toBe(true)
    checks.stagedNativeJavaAndJavac = 'pass'
    expect(installation.archive !== undefined && inside(storeRoot, installation.archive)).toBe(true)
    const artifact = await digestFile(installation.archive!)
    receipt.artifact = { path: installation.archive, ...artifact, expectedSha256: manifest.sha256, expectedBytes: manifest.sizeBytes }
    expect(artifact).toEqual({ sha256: manifest.sha256, bytes: manifest.sizeBytes })
    checks.publisherArchiveIntegrity = 'pass'

    phase = 'snapshot-probe'
    const snapshot = service.environmentSnapshot(fixedScope)
    receipt.environmentSnapshot = snapshot
    expect(snapshot).toEqual({ JAVA_HOME: installation.home, PATH: join(installation.home, 'bin') })
    expect(inside(storeRoot, snapshot.JAVA_HOME!)).toBe(true)
    const metadata = readJdkRelease(snapshot.JAVA_HOME!)!
    expect(metadata).toMatchObject({ version: manifest.version, major: 21, javaPath: installation.executable })
    receipt.releaseMetadata = await readFile(join(metadata.home, 'release'), 'utf8')
    receipt.toolchains = service.toolchainsSnapshot(fixedScope)
    expect(service.toolchainsSnapshot(fixedScope)).toEqual([expect.objectContaining({ tool: 'jdk', version: manifest.version, health: 'healthy', path: metadata.javaPath })])
    const scratch = join(root, 'snapshot-scratch')
    await mkdir(scratch)
    const env: NodeJS.ProcessEnv = { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, ...snapshot, TEMP: scratch, TMP: scratch, HOME: scratch, USERPROFILE: scratch }
    for (const [file, pattern] of [[metadata.javaPath, /version "([^"]+)"/u], [metadata.javacPath, /javac\s+(\S+)/u]] as const) {
      const result = await androidProcess.spawnTool(file, ['-version'], 20_000, env, new AbortController().signal, scratch)
      expect(result.exitCode).toBe(0)
      expect(pattern.exec(`${result.stdout}\n${result.stderr}`)?.[1]).toBe(manifest.version)
    }
    checks.snapshotNativeVersion = 'pass'
    const counts = { installs: installCalls, requests: requests.length, probes: probes.length }
    phase = 'ready-rereview'
    const review = await service.plan(fixedScope, { workspacePath: workspace })
    receipt.rereview = review
    expect(review.entries.find((entry) => entry.tool === 'jdk')).toMatchObject({ id: 'existing-java', state: 'ready', version: manifest.version, action: 'probe' })
    expect(review.approvedEntryIds).toEqual([])
    expect({ installs: installCalls, requests: requests.length, probes: probes.length }).toEqual(counts)
    expect(counts.installs).toBe(1)
    expect(requests.filter((row) => row.method === 'GET')).toHaveLength(1)
    expect(hydrate).not.toHaveBeenCalled()
    expect(existsSync(join(workspace, 'gradle'))).toBe(false)
    checks.readyRereviewNoDownload = 'pass'
    receipt.rereviewCounts = { before: counts, after: { installs: installCalls, requests: requests.length, probes: probes.length } }

    phase = 'owner-invalidated'
    service.cancelOwner(fixedScope.ownerId)
    expect(service.environmentSnapshot(fixedScope)).toEqual({})
    expect(service.toolchainsSnapshot(fixedScope)).toEqual([])
    ownerValid = false
    expect(service.environmentSnapshot(fixedScope)).toEqual({})
    await expect(service.status(fixedScope, { planId: plan.id })).rejects.toMatchObject({ code: 'E-SETUP-SCOPE' })
    receipt.invalidatedEnvironmentSnapshot = service.environmentSnapshot(fixedScope)
    checks.ownerInvalidation = 'pass'
    expect(process.env.PATH).toBe(originalPath)
    expect(process.env.JAVA_HOME).toBe(originalJavaHome)
    receipt.verdict = 'PASS'
    receipt.readiness = 'verified during approved scope; empty after owner invalidation'
  } catch (error) {
    failure = error
    receipt.verdict = 'FAIL'
    receipt.failure = errorDetails(error)
    receipt.failurePhase = phase
    receipt.readiness = 'unverified acceptance; no readiness claim'
    receipt.networkOutcome = requests.some((row) => row.error !== undefined || (typeof row.status === 'number' && row.status >= 400)) ? 'failed/unverified; no retry or bypass' : 'see request receipts'
  } finally {
    if (timer) clearTimeout(timer)
    if (scope) setup?.cancelOwner(scope.ownerId)
    if (installInFlight) await installInFlight.catch(() => undefined)
    receipt.installCalls = installCalls
    receipt.downloadBytesObserved = maxDownloadBytes
    if (setup && scope) receipt.finalEnvironmentSnapshot = setup.environmentSnapshot(scope)
    if (database) {
      receipt.decisions = database.permissions.listDecisions({}) satisfies PermissionDecision[]
      receipt.databaseHealth = database.health()
      receipt.fixtureEnvironmentRows = { jobs: database.environment.listInstallJobs({ limit: 100 }).length, toolchains: database.environment.listToolchains().length }
      database.close()
      database = undefined
    }
    vi.restoreAllMocks()
    for (const key of isolatedEnvKeys) {
      if (originalEnv[key] === undefined) delete process.env[key]
      else process.env[key] = originalEnv[key]
    }
    receipt.workerEnvironmentRestored = isolatedEnvKeys.every((key) => process.env[key] === originalEnv[key]) && process.env.PATH === originalPath && process.env.JAVA_HOME === originalJavaHome
    receipt.finishedAt = new Date().toISOString()
    receipt.durationMs = Date.now() - startedAt
    receipt.cleanup = { state: 'pending', ownedTempDirectory: ownedRoot ?? null }
    await mkdir(evidenceDirectory, { recursive: true })
    // Preserve receipts BEFORE deleting the sole directory owned by this test.
    await writeFile(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`, { flag: 'wx' })
    if (ownedRoot) {
      try {
        await rm(ownedRoot, { recursive: true, force: true })
        expect(existsSync(ownedRoot)).toBe(false)
        receipt.cleanup = { state: 'removed', ownedTempDirectory: ownedRoot }
      } catch (error) {
        receipt.cleanup = { state: 'failed-retained', ownedTempDirectory: ownedRoot, error: errorDetails(error) }
        failure ??= error
        receipt.verdict = 'FAIL'
      }
    } else receipt.cleanup = { state: 'no-temporary-directory-created' }
    await writeFile(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
    console.log(`JDK21 real acceptance ${String(receipt.verdict)}; receipt: ${receiptPath}; cleanup: ${JSON.stringify(receipt.cleanup)}`)
  }
  if (failure !== undefined) throw failure
})
