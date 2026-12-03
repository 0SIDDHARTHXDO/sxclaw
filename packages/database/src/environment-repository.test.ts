/**
 * Environment repository tests (arreui E23).
 *
 * These tests exist to pin the ER1 invariant — "a toolchain is `healthy` only
 * because a probe passed" — and the honest-nullability rules around it. Every
 * assertion here is about what the repository REFUSES to do as much as about what
 * it stores:
 *
 *   - a discovery result can never write `healthy`
 *   - a failing probe cannot be filed as `healthy`
 *   - a passing probe cannot be filed as `broken`
 *   - a probe for an unknown toolchain is refused
 *   - install progress cannot go backwards and cannot start before the job does
 *   - the foreign-key chain (probe → toolchain, job → consent, manifest → toolchain)
 *     survives a restart
 */

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  envCatalogSchema,
  envInstallJobSchema,
  envPlatformProfileSchema,
  envProbeRecordSchema,
  envToolchainSchema,
  type EnvInstallJob,
  type EnvPlatformProfile,
  type EnvProbeRecord,
  type EnvToolchain
} from '@openassist/shared-contracts'
import { openDatabase, type OpenAssistDatabase } from './index'

const temporaryDirectories: string[] = []
const openDatabases: OpenAssistDatabase[] = []

const createDatabasePath = (): string => {
  const directory = mkdtempSync(join(tmpdir(), 'openassist-environment-'))
  temporaryDirectories.push(directory)
  return join(directory, 'nested', 'openassist.sqlite')
}

const openTestDatabase = (path = createDatabasePath()): OpenAssistDatabase => {
  const database = openDatabase(path)
  openDatabases.push(database)
  return database
}

afterEach(() => {
  for (const database of openDatabases.splice(0)) database.close()
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const candidate = (overrides: Partial<EnvToolchain> = {}): EnvToolchain =>
  envToolchainSchema.parse({
    id: 'node-abc123',
    tool: 'node',
    version: null,
    source: 'path',
    path: 'C:/Program Files/nodejs/node.exe',
    arch: 'x64',
    fingerprint: 'fp-node',
    health: 'unverified',
    lastProbeId: null,
    installedByJobId: null,
    note: null,
    ...overrides
  })

const passingProbe = (overrides: Partial<EnvProbeRecord> = {}): EnvProbeRecord =>
  envProbeRecordSchema.parse({
    id: 'probe-1',
    toolchainId: 'node-abc123',
    commands: [
      {
        command: 'node --version',
        exitCode: 0,
        stdoutHash: 'abc',
        durationMs: 12
      }
    ],
    passed: true,
    durationMs: 20,
    ts: 1_700_000_000_000,
    version: '22.11.0',
    notes: [],
    failureCode: null,
    ...overrides
  })

const failingProbe = (overrides: Partial<EnvProbeRecord> = {}): EnvProbeRecord =>
  envProbeRecordSchema.parse({
    id: 'probe-2',
    toolchainId: 'node-abc123',
    commands: [
      {
        command: 'node --version',
        exitCode: 1,
        stdoutHash: 'def',
        durationMs: 8
      }
    ],
    passed: false,
    durationMs: 15,
    ts: 1_700_000_000_100,
    version: null,
    notes: [],
    failureCode: 'node-version',
    ...overrides
  })

const platformProfile = (overrides: Partial<EnvPlatformProfile> = {}): EnvPlatformProfile =>
  envPlatformProfileSchema.parse({
    id: 'fp-abc',
    os: 'win32',
    osVersion: '10.0.19045',
    arch: 'x64',
    emulated: false,
    libc: null,
    storeFreeBytes: 50_000_000_000,
    workspaceFreeBytes: 100_000_000_000,
    totalMemoryBytes: 16_000_000_000,
    availableMemoryBytes: 8_000_000_000,
    shells: [
      {
        id: 'pwsh',
        label: 'PowerShell 7',
        executable: 'C:/Program Files/PowerShell/7/pwsh.exe',
        available: true,
        note: null
      }
    ],
    proxy: {},
    caSource: null,
    adminCapable: true,
    fingerprint: 'fp-abc',
    probedAt: 1_700_000_000_000,
    notes: [],
    ...overrides
  })

// ---------------------------------------------------------------------------
// Discovery (E5.2)
// ---------------------------------------------------------------------------

describe('EnvironmentRepository discovery', () => {
  it('records a candidate as unverified with no version', () => {
    const database = openTestDatabase()

    const saved = database.environment.saveDiscoveredToolchain(candidate())

    expect(saved.health).toBe('unverified')
    expect(saved.version).toBeNull()
    expect(saved.lastProbeId).toBeNull()
    expect(database.environment.listToolchains({ tool: 'node' })).toHaveLength(1)
  })

  it('refuses to keep a health state that discovery did not prove', () => {
    const database = openTestDatabase()

    // A caller that hands discovery a "healthy" candidate still gets `unverified`
    // back: discovery lists candidates, it does not make them trusted (E5.2).
    const saved = database.environment.saveDiscoveredToolchain(
      candidate({ health: 'healthy', version: '22.11.0' })
    )

    expect(saved.health).toBe('unverified')
    expect(saved.version).toBeNull()
  })

  it('does not demote a probed toolchain when discovery runs again', () => {
    const database = openTestDatabase()
    database.environment.saveDiscoveredToolchain(candidate())
    database.environment.recordProbe({ record: passingProbe(), health: 'healthy', version: '22.11.0' })

    const resaved = database.environment.saveDiscoveredToolchain(candidate())

    expect(resaved.health).toBe('healthy')
    expect(resaved.version).toBe('22.11.0')
    expect(resaved.lastProbeId).toBe('probe-1')
  })

  it('records every candidate, not only the first one per tool', () => {
    const database = openTestDatabase()

    database.environment.saveDiscoveredToolchains([
      candidate({ id: 'node-a', path: 'C:/a/node.exe' }),
      candidate({ id: 'node-b', path: 'C:/b/node.exe', source: 'standard' })
    ])

    expect(database.environment.listToolchains({ tool: 'node' }).map((row) => row.id)).toEqual([
      'node-a',
      'node-b'
    ])
  })
})

// ---------------------------------------------------------------------------
// Probes (E5.3) and the ER1 invariant
// ---------------------------------------------------------------------------

describe('EnvironmentRepository probes', () => {
  it('makes a toolchain healthy only because a probe passed', () => {
    const database = openTestDatabase()
    database.environment.saveDiscoveredToolchain(candidate())

    database.environment.recordProbe({ record: passingProbe(), health: 'healthy', version: '22.11.0' })

    const stored = database.environment.getToolchain('node-abc123')
    expect(stored?.health).toBe('healthy')
    expect(stored?.version).toBe('22.11.0')
    expect(stored?.lastProbeId).toBe('probe-1')
    expect(database.environment.getProbe('probe-1')?.passed).toBe(true)
  })

  it('records the failure state a failing probe proved', () => {
    const database = openTestDatabase()
    database.environment.saveDiscoveredToolchain(candidate())

    database.environment.recordProbe({ record: failingProbe(), health: 'broken' })

    const stored = database.environment.getToolchain('node-abc123')
    expect(stored?.health).toBe('broken')
    expect(stored?.lastProbeId).toBe('probe-2')
    expect(stored?.version).toBeNull()
  })

  it('refuses to mark a toolchain healthy when the probe failed', () => {
    const database = openTestDatabase()
    database.environment.saveDiscoveredToolchain(candidate())

    expect(() =>
      database.environment.recordProbe({ record: failingProbe(), health: 'healthy' })
    ).toThrow(/failed but reported health "healthy"/i)
  })

  it('refuses to mark a toolchain broken when the probe passed', () => {
    const database = openTestDatabase()
    database.environment.saveDiscoveredToolchain(candidate())

    expect(() =>
      database.environment.recordProbe({ record: passingProbe(), health: 'broken' })
    ).toThrow(/passed but reported health "broken"/i)
  })

  it('refuses a probe for a toolchain that was never recorded', () => {
    const database = openTestDatabase()

    expect(() =>
      database.environment.recordProbe({ record: passingProbe(), health: 'healthy' })
    ).toThrow(/unknown toolchain/i)
  })

  it('leaves the toolchain untouched when a probe is refused', () => {
    const database = openTestDatabase()
    database.environment.saveDiscoveredToolchain(candidate())

    expect(() =>
      database.environment.recordProbe({ record: failingProbe(), health: 'healthy' })
    ).toThrow()
    expect(database.environment.getToolchain('node-abc123')?.health).toBe('unverified')
    expect(database.environment.getProbe('probe-2')).toBeUndefined()
  })

  it('keeps the probe history for a toolchain, newest first', () => {
    const database = openTestDatabase()
    database.environment.saveDiscoveredToolchain(candidate())

    database.environment.recordProbe({ record: passingProbe(), health: 'healthy' })
    database.environment.recordProbe({
      record: failingProbe({ id: 'probe-3', ts: 1_700_000_000_200 }),
      health: 'broken'
    })

    expect(database.environment.listProbes('node-abc123').map((probe) => probe.id)).toEqual([
      'probe-3',
      'probe-1'
    ])
  })

  it('counts the states that need a human in the health summary', () => {
    const database = openTestDatabase()
    database.environment.saveDiscoveredToolchain(candidate())
    database.environment.recordProbe({ record: passingProbe(), health: 'healthy' })
    database.environment.saveDiscoveredToolchain(
      candidate({ id: 'git-xyz', tool: 'git', path: 'C:/git/git.exe' })
    )
    database.environment.recordProbe({
      record: failingProbe({ id: 'probe-git', toolchainId: 'git-xyz' }),
      health: 'broken'
    })

    const summary = database.environment.healthSummary(1_700_000_000_500)

    expect(summary.total).toBe(2)
    expect(summary.counts.healthy).toBe(1)
    expect(summary.counts.broken).toBe(1)
    expect(summary.needsAttention).toBe(1)
    expect(summary.computedAt).toBe(1_700_000_000_500)
  })

  it('does not count an unverified candidate as needing attention', () => {
    const database = openTestDatabase()
    database.environment.saveDiscoveredToolchain(candidate())

    const summary = database.environment.healthSummary(1)

    expect(summary.counts.unverified).toBe(1)
    expect(summary.needsAttention).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// Install jobs (E8)
// ---------------------------------------------------------------------------

const installJob = (overrides: Partial<EnvInstallJob> = {}): EnvInstallJob =>
  envInstallJobSchema.parse({
    id: 'job-1',
    kind: 'runtime',
    target: 'node@22.11.0',
    state: 'planned',
    consentDecisionId: null,
    artifactId: null,
    toolchainId: null,
    trigger: 'user',
    bytes: 0,
    totalBytes: null,
    startedAt: 1_700_000_000_000,
    endedAt: null,
    logRef: null,
    failureClass: null,
    errorCode: null,
    error: null,
    retryOfJobId: null,
    ...overrides
  })

describe('EnvironmentRepository install jobs', () => {
  it('records real bytes and an unknown total, never a percentage', () => {
    const database = openTestDatabase()

    const job = database.environment.createInstallJob(installJob())
    expect(job.totalBytes).toBeNull()

    const updated = database.environment.updateInstallJob('job-1', {
      state: 'downloading',
      bytes: 4096
    })

    expect(updated?.bytes).toBe(4096)
    expect(updated?.totalBytes).toBeNull()
    expect(updated?.state).toBe('downloading')
  })

  it('refuses a byte count that goes backwards', () => {
    const database = openTestDatabase()
    database.environment.createInstallJob(installJob())
    database.environment.updateInstallJob('job-1', { state: 'downloading', bytes: 4096 })

    expect(() =>
      database.environment.updateInstallJob('job-1', { bytes: 1024 })
    ).toThrow(/cannot go backwards/i)
  })

  it('refuses bytes on a job that was never started', () => {
    const database = openTestDatabase()
    database.environment.createInstallJob(installJob())

    expect(() =>
      database.environment.updateInstallJob('job-1', { bytes: 10 })
    ).toThrow(/while it was still "planned"/i)
  })

  it('stores the failure in What/Why form alongside the failure class', () => {
    const database = openTestDatabase()
    database.environment.createInstallJob(installJob())

    const failed = database.environment.updateInstallJob('job-1', {
      state: 'failed',
      failureClass: 'integrity',
      errorCode: 'ENV_INTEGRITY',
      error: {
        code: 'ENV_INTEGRITY',
        message: "The download didn't match the publisher's checksum, so it was deleted.",
        raw: 'sha256 mismatch'
      }
    })

    expect(failed?.state).toBe('failed')
    expect(failed?.failureClass).toBe('integrity')
    expect(failed?.error?.code).toBe('ENV_INTEGRITY')
    expect(failed?.error?.raw).toBe('sha256 mismatch')

    const reread = database.environment.getInstallJob('job-1')
    expect(reread?.error?.message).toContain("didn't match the publisher's checksum")
  })

  it('links a job to the permission decision that authorised it', () => {
    const database = openTestDatabase()
    const decision = database.permissions.recordDecision({
      runId: null,
      category: 'system_change',
      target: 'node@22.11.0',
      tier: 'medium',
      ruleId: null,
      outcome: 'confirmed',
      decidedBy: 'user',
      grantScope: null,
      expiresAt: null
    })

    database.environment.createInstallJob(
      installJob({ state: 'awaitingConsent', consentDecisionId: decision.id })
    )

    expect(database.environment.getInstallJob('job-1')?.consentDecisionId).toBe(decision.id)
    expect(database.environment.foreignKeyViolations()).toEqual([])
  })

  it('lists jobs newest first and filters by state', () => {
    const database = openTestDatabase()
    database.environment.createInstallJob(installJob())
    database.environment.createInstallJob(
      installJob({ id: 'job-2', target: 'python@3.12.10', startedAt: 1_700_000_001_000 })
    )
    database.environment.updateInstallJob('job-2', { state: 'failed' })

    expect(database.environment.listInstallJobs().map((job) => job.id)).toEqual(['job-2', 'job-1'])
    expect(database.environment.listInstallJobs({ state: 'failed' }).map((job) => job.id)).toEqual([
      'job-2'
    ])
  })
})

// ---------------------------------------------------------------------------
// Catalog versions (E4)
// ---------------------------------------------------------------------------

describe('EnvironmentRepository catalog', () => {
  const catalog = (version: number, signatureOk = true) =>
    envCatalogSchema.parse({
      catalogVersion: version,
      signedBy: 'sxclaw-catalog-2026',
      minAppVersion: '0.1.0',
      signatureOk,
      fetchedAt: 1_700_000_000_000 + version,
      toolchains: [],
      languageRegistry: {}
    })

  it('keeps every catalog version so a bad refresh can be rolled back', () => {
    const database = openTestDatabase()

    database.environment.saveCatalog(catalog(1))
    database.environment.saveCatalog(catalog(2))

    expect(database.environment.listCatalogVersions().map((row) => row.version)).toEqual([2, 1])
  })

  it('activates only a catalog whose signature verified', () => {
    const database = openTestDatabase()

    database.environment.saveCatalog(catalog(1, true))
    database.environment.saveCatalog(catalog(2, false))

    expect(database.environment.activeCatalog()?.catalogVersion).toBe(1)
    expect(database.environment.latestCatalog()?.catalogVersion).toBe(2)
  })

  it('keeps exactly one active catalog', () => {
    const database = openTestDatabase()

    database.environment.saveCatalog(catalog(1))
    database.environment.saveCatalog(catalog(2))

    const active = database.environment
      .listCatalogVersions()
      .filter((row) => row.active)
    expect(active.map((row) => row.version)).toEqual([2])
  })
})

// ---------------------------------------------------------------------------
// Artifacts (E8.3)
// ---------------------------------------------------------------------------

describe('EnvironmentRepository artifacts', () => {
  it('records an artifact that can only be installed by hand', () => {
    const database = openTestDatabase()

    database.environment.saveArtifact({
      id: 'artifact-1',
      url: 'https://example.invalid/node.tar.gz',
      size: 1024,
      sha256: null,
      verifyMethod: null,
      verifyResult: 'manual-only',
      publisherSigResult: null,
      osSigResult: null,
      storedPath: null,
      createdAt: 1_700_000_000_000
    })

    const stored = database.environment.getArtifact('artifact-1')
    expect(stored?.verifyResult).toBe('manual-only')
    expect(stored?.sha256).toBeNull()
    expect(stored?.storedPath).toBeNull()
  })

  it('records a failed verification as a failure', () => {
    const database = openTestDatabase()

    database.environment.saveArtifact({
      id: 'artifact-2',
      url: 'https://example.invalid/node.tar.gz',
      size: 1024,
      sha256: 'abc',
      verifyMethod: 'sha256-sidecar',
      verifyResult: 'failed',
      publisherSigResult: null,
      osSigResult: null,
      storedPath: null,
      createdAt: 1_700_000_000_000
    })

    expect(database.environment.getArtifact('artifact-2')?.verifyResult).toBe('failed')
  })
})

// ---------------------------------------------------------------------------
// Projects, plans, run configurations, language services, approvals, repairs
// ---------------------------------------------------------------------------

describe('EnvironmentRepository project records', () => {
  it('keeps the file and line a runtime constraint came from', () => {
    const database = openTestDatabase()

    database.environment.saveProjectRequirement({
      id: 'req-1',
      workspaceId: 'ws-1',
      root: 'C:/work/api',
      ecosystem: 'python',
      runtimeConstraint: '>=3.12',
      constraintSource: 'pyproject.toml:14',
      pkgManager: 'uv',
      depsState: {
        installed: false,
        missing: ['httpx'],
        stale: false,
        lockfile: 'uv.lock',
        manifest: 'pyproject.toml'
      },
      analyzedAt: 1_700_000_000_000
    })

    const stored = database.environment.listProjectRequirements('ws-1')[0]
    expect(stored?.constraintSource).toBe('pyproject.toml:14')
    expect(stored?.depsState?.missing).toEqual(['httpx'])
  })

  it('re-analyzing a project updates the row instead of duplicating it', () => {
    const database = openTestDatabase()

    const base = {
      id: 'req-1',
      workspaceId: 'ws-1',
      root: 'C:/work/api',
      ecosystem: 'python',
      runtimeConstraint: '>=3.12',
      constraintSource: 'pyproject.toml:14',
      pkgManager: null,
      depsState: null,
      analyzedAt: 1_700_000_000_000
    }
    database.environment.saveProjectRequirement(base)
    database.environment.saveProjectRequirement({
      ...base,
      id: 'req-2',
      runtimeConstraint: '>=3.13',
      constraintSource: 'pyproject.toml:15',
      analyzedAt: 1_700_000_001_000
    })

    const rows = database.environment.listProjectRequirements('ws-1')
    expect(rows).toHaveLength(1)
    expect(rows[0]?.runtimeConstraint).toBe('>=3.13')
  })

  it('stores the composed environment for a workspace', () => {
    const database = openTestDatabase()

    database.environment.saveEnvPlan({
      workspaceId: 'ws-1',
      root: 'C:/work/api',
      resolved: { node: { toolchainId: 'node-abc123', reason: 'from .nvmrc' } },
      envDiff: { PATH: 'C:/store/node' },
      computedAt: 1_700_000_000_000
    })

    const stored = database.environment.getEnvPlan('ws-1', 'C:/work/api')
    expect(stored?.resolved.node?.reason).toBe('from .nvmrc')
    expect(stored?.envDiff.PATH).toBe('C:/store/node')
  })

  it('stores a run configuration with its args as an array', () => {
    const database = openTestDatabase()

    database.environment.saveRunConfig({
      id: 'run-1',
      workspaceId: 'ws-1',
      name: 'dev',
      kind: 'run',
      command: 'npm',
      args: ['run', 'dev'],
      cwd: null,
      env: {},
      envFile: null,
      runtime: { node: 'from-project' },
      preLaunch: null,
      createdAt: 1_700_000_000_000
    })

    const stored = database.environment.getRunConfig('run-1')
    expect(stored?.args).toEqual(['run', 'dev'])
    expect(stored?.runtime.node).toBe('from-project')
  })

  it('records a language server with the capabilities it advertised', () => {
    const database = openTestDatabase()

    database.environment.saveLanguageService('lsp', {
      id: 'lsp-1',
      language: 'typescript',
      toolchainId: null,
      capabilities: { hoverProvider: true, definitionProvider: true },
      state: 'ready',
      crashCount: 0,
      logRef: null,
      updatedAt: 1_700_000_000_000
    })

    const stored = database.environment.getLanguageService('lsp', 'typescript')
    expect(stored?.capabilities.hoverProvider).toBe(true)
    expect(stored?.state).toBe('ready')
  })

  it('counts language server crashes so a crash loop is visible', () => {
    const database = openTestDatabase()
    database.environment.saveLanguageService('lsp', {
      id: 'lsp-1',
      language: 'typescript',
      toolchainId: null,
      capabilities: {},
      state: 'starting',
      crashCount: 0,
      logRef: null,
      updatedAt: 1_700_000_000_000
    })

    database.environment.recordLanguageServiceCrash('lsp', 'typescript')
    const crashed = database.environment.recordLanguageServiceCrash('lsp', 'typescript')

    expect(crashed?.crashCount).toBe(2)
    expect(crashed?.state).toBe('error')
  })

  it('scopes a script approval to one package version', () => {
    const database = openTestDatabase()

    database.environment.saveScriptApproval({
      id: 'approval-1',
      workspaceId: 'ws-1',
      ecosystem: 'npm',
      package: 'esbuild',
      version: '0.23.0',
      decision: 'approved',
      decidedAt: 1_700_000_000_000
    })

    expect(
      database.environment.getScriptApproval('ws-1', 'npm', 'esbuild', '0.23.0')?.decision
    ).toBe('approved')
    expect(
      database.environment.getScriptApproval('ws-1', 'npm', 'esbuild', '0.24.0')
    ).toBeUndefined()
  })

  it('records a repair plan and its outcome', () => {
    const database = openTestDatabase()

    database.environment.saveRepair({
      id: 'repair-1',
      problemCode: 'ENV_STORE_CORRUPT',
      plan: { toolchainId: 'node-abc123', files: ['bin/node.exe'] },
      consent: 'granted',
      result: 'planned',
      ts: 1_700_000_000_000
    })

    const stored = database.environment.listRepairs()[0]
    expect(stored?.consent).toBe('granted')
    expect(stored?.result).toBe('planned')
  })

  it('stores the file-hash manifest a repair compares against', () => {
    const database = openTestDatabase()
    database.environment.saveDiscoveredToolchain(candidate())

    database.environment.saveToolchainManifest({
      id: 'manifest-1',
      toolchainId: 'node-abc123',
      tool: 'node',
      version: '22.11.0',
      os: 'win32',
      arch: 'x64',
      files: { 'bin/node.exe': 'deadbeef' },
      createdAt: 1_700_000_000_000
    })

    const stored = database.environment.manifestForToolchain('node-abc123')
    expect(stored?.files['bin/node.exe']).toBe('deadbeef')
  })
})

// ---------------------------------------------------------------------------
// Restart and integrity
// ---------------------------------------------------------------------------

describe('EnvironmentRepository platform profile', () => {
  it('stores a platform profile and reads it back by fingerprint', () => {
    const database = openTestDatabase()

    const saved = database.environment.savePlatformProfile(platformProfile())

    expect(saved.id).toBe('fp-abc')
    expect(saved.os).toBe('win32')
    expect(saved.shells[0]?.id).toBe('pwsh')
    expect(database.environment.getPlatformProfile('fp-abc')?.fingerprint).toBe('fp-abc')
  })

  it('defaults the persistence id to the fingerprint when the caller has no id', () => {
    const database = openTestDatabase()

    const saved = database.environment.savePlatformProfile(platformProfile({ id: '' }))

    expect(saved.id).toBe('fp-abc')
    expect(database.environment.getPlatformProfile('fp-abc')?.id).toBe('fp-abc')
  })

  it('re-probes the same fingerprint into one row rather than a second profile', () => {
    const database = openTestDatabase()

    database.environment.savePlatformProfile(platformProfile())
    const reprobed = database.environment.savePlatformProfile(
      platformProfile({ probedAt: 1_700_000_060_000, availableMemoryBytes: 1 })
    )

    const rows = database.connection
      .prepare<[], { count: number }>('SELECT COUNT(*) AS count FROM platform_profile')
      .get()
    expect(rows?.count).toBe(1)
    expect(reprobed.availableMemoryBytes).toBe(1)
    expect(reprobed.probedAt).toBe(1_700_000_060_000)
  })

  it('keeps the previous fingerprint on record so a changed machine is visible', () => {
    const database = openTestDatabase()

    database.environment.savePlatformProfile(platformProfile())
    database.environment.savePlatformProfile(platformProfile({ id: 'fp-def', fingerprint: 'fp-def' }))

    expect(database.environment.getPlatformProfile('fp-abc')).toBeDefined()
    expect(database.environment.getPlatformProfile('fp-def')).toBeDefined()
    expect(database.environment.currentPlatformProfile()?.fingerprint).toBe('fp-def')
  })

  it('refuses a platform profile whose facts do not match the contract', () => {
    const database = openTestDatabase()

    expect(() =>
      database.environment.savePlatformProfile(
        platformProfile({ storeFreeBytes: -1 })
      )
    ).toThrow()
    // The refusal must not leave a half-written profile behind.
    const rows = database.connection
      .prepare<[], { count: number }>('SELECT COUNT(*) AS count FROM platform_profile')
      .get()
    expect(rows?.count).toBe(0)
  })
})

describe('EnvironmentRepository durability', () => {
  it('reconstructs the same state after a restart', () => {
    const path = createDatabasePath()
    const first = openTestDatabase(path)
    first.environment.saveDiscoveredToolchain(candidate())
    first.environment.recordProbe({ record: passingProbe(), health: 'healthy', version: '22.11.0' })
    first.close()
    openDatabases.splice(openDatabases.indexOf(first), 1)

    const second = openTestDatabase(path)
    const stored = second.environment.getToolchain('node-abc123')

    expect(stored?.health).toBe('healthy')
    expect(stored?.version).toBe('22.11.0')
    expect(stored?.lastProbeId).toBe('probe-1')
    expect(second.environment.getProbe('probe-1')?.passed).toBe(true)
  })

  it('keeps the foreign-key chain intact', () => {
    const database = openTestDatabase()
    database.environment.saveDiscoveredToolchain(candidate())
    database.environment.recordProbe({ record: passingProbe(), health: 'healthy' })

    expect(database.environment.foreignKeyViolations()).toEqual([])
    expect(database.connection.pragma('foreign_key_check')).toEqual([])
  })

  it('refuses an install job whose consent decision does not exist', () => {
    const database = openTestDatabase()

    expect(() =>
      database.environment.createInstallJob(
        installJob({ state: 'awaitingConsent', consentDecisionId: 'no-such-decision' })
      )
    ).toThrow(/FOREIGN KEY constraint failed/i)
  })

  it('prefers the store over PATH when choosing a toolchain, and never picks an unprobed one', () => {
    const database = openTestDatabase()
    database.environment.saveDiscoveredToolchain(candidate({ id: 'node-path', source: 'path' }))
    database.environment.saveDiscoveredToolchain(
      candidate({ id: 'node-store', source: 'store', path: 'C:/store/node.exe' })
    )

    // Nothing has been probed, so nothing may be handed to a process.
    expect(database.environment.preferredToolchain('node')).toBeUndefined()

    database.environment.recordProbe({
      record: passingProbe({ id: 'probe-path', toolchainId: 'node-path' }),
      health: 'healthy'
    })
    database.environment.recordProbe({
      record: passingProbe({ id: 'probe-store', toolchainId: 'node-store' }),
      health: 'healthy'
    })

    expect(database.environment.preferredToolchain('node')?.id).toBe('node-store')
  })
})

// E26.2 #9 acceptance: EVERY one of the eight E17 health states can be produced through
// the real write paths, and the summary counts them honestly. Discovery alone writes
// `unverified`; only a recorded probe can move a row to any other state.
describe('E26.2 #9 — every health state is reachable and counted', () => {
  it('produces all eight states through discovery + probes and counts them truthfully', () => {
    const database = openTestDatabase()
    const states = [
      { health: 'unverified', viaProbe: false },
      { health: 'healthy', viaProbe: true, passed: true },
      { health: 'outdated', viaProbe: true, passed: true },
      { health: 'missing', viaProbe: true, passed: false },
      { health: 'broken', viaProbe: true, passed: false },
      { health: 'incompatible', viaProbe: true, passed: false },
      { health: 'misconfigured', viaProbe: true, passed: false },
      { health: 'permission-denied', viaProbe: true, passed: false }
    ] as const

    for (const [index, state] of states.entries()) {
      const id = `toolchain-${index}`
      database.environment.saveDiscoveredToolchain(candidate({ id, path: `C:/tools/${index}/tool.exe`, fingerprint: `fp-${index}` }))
      if (!state.viaProbe) continue
      const record = state.passed
        ? passingProbe({ id: `probe-${index}`, toolchainId: id })
        : failingProbe({ id: `probe-${index}`, toolchainId: id })
      database.environment.recordProbe({ record, health: state.health, ...(state.passed ? { version: '22.11.0' } : {}) })
    }

    const stored = database.environment.listToolchains()
    expect(stored.map((toolchain) => toolchain.health).sort()).toEqual([
      'broken', 'healthy', 'incompatible', 'misconfigured', 'missing', 'outdated', 'permission-denied', 'unverified'
    ])

    const summary = database.environment.healthSummary()
    // Eight states, one row each; the six states that need a human are the attention set.
    expect(summary.counts).toEqual({
      unverified: 1,
      healthy: 1,
      outdated: 1,
      missing: 1,
      broken: 1,
      incompatible: 1,
      misconfigured: 1,
      'permission-denied': 1
    })
    expect(summary.needsAttention).toBe(6)
    expect(summary.total).toBe(8)
  })
})
