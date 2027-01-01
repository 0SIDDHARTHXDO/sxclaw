import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { crc32 } from 'node:zlib'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { type ProbeToolchainResult } from '@openassist/environment'
import { envCatalogSchema, type EnvCatalog, type EnvProbeRecord, type EnvToolchain } from '@openassist/shared-contracts'
import { openDatabase, type OpenAssistDatabase } from '@openassist/database'
import { ProvisioningService, type ConsentSheet } from './provisioning-service'

// ---------------------------------------------------------------------------
// Fixtures: a real store directory, a real SQLite repository, a signed-catalog
// fixture, and a loopback HTTP server serving a real zip artifact.
// ---------------------------------------------------------------------------

const temporaryDirectories: string[] = []
const openDatabases: OpenAssistDatabase[] = []
const closeServerFns: Array<() => Promise<void>> = []

afterEach(async () => {
  for (const database of openDatabases.splice(0)) database.close()
  for (const close of closeServerFns.splice(0)) await close()
  for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { force: true, recursive: true })
})

const createStore = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'openassist-provision-svc-'))
  temporaryDirectories.push(dir)
  mkdirSync(join(dir, 'store'), { recursive: true })
  return join(dir, 'store')
}

const openRepository = (): OpenAssistDatabase => {
  const database = openDatabase(join(createStore(), 'app.sqlite'))
  openDatabases.push(database)
  return database
}

const u16le = (value: number): Buffer => {
  const buffer = Buffer.alloc(2)
  buffer.writeUInt16LE(value & 0xffff, 0)
  return buffer
}
const u32le = (value: number): Buffer => {
  const buffer = Buffer.alloc(4)
  buffer.writeUInt32LE(value >>> 0, 0)
  return buffer
}

const buildZip = (entries: readonly { name: string; data: Buffer; mode?: number }[]): Buffer => {
  const body: Buffer[] = []
  const central: Array<{ name: Buffer; method: number; crc: number; compressed: Buffer; size: number; attrs: number; offset: number }> = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const crc = crc32(entry.data) >>> 0
    const attrs = ((entry.mode ?? 0) & 0xffff) << 16
    const local = Buffer.concat([
      u32le(0x04034b50), u16le(20), u16le(0), u16le(0), u16le(0), u16le(0),
      u32le(crc), u32le(entry.data.length), u32le(entry.data.length),
      u16le(name.length), u16le(0), name
    ])
    central.push({ name, method: 0, crc, compressed: entry.data, size: entry.data.length, attrs, offset })
    body.push(local, entry.data)
    offset += local.length + entry.data.length
  }
  const records = central.map((item) => Buffer.concat([
    u32le(0x02014b50), u16le(0x031e), u16le(20), u16le(0), u16le(item.method), u16le(0), u16le(0),
    u32le(item.crc), u32le(item.compressed.length), u32le(item.size),
    u16le(item.name.length), u16le(0), u16le(0), u16le(0), u16le(0),
    u32le(item.attrs), u32le(item.offset), item.name
  ]))
  const centralSize = records.reduce((sum, record) => sum + record.length, 0)
  const eocd = Buffer.concat([
    u32le(0x06054b50), u16le(0), u16le(0), u16le(central.length), u16le(central.length),
    u32le(centralSize), u32le(offset), u16le(0)
  ])
  return Buffer.concat([...body, ...records, eocd])
}

const sha256Of = (data: Buffer): string => createHash('sha256').update(data).digest('hex')

const startArtifactServer = async (body: Buffer): Promise<{ url: string; requestCount: () => number }> => {
  let requests = 0
  const server = createServer((req, res) => {
    requests += 1
    res.setHeader('content-length', String(body.length))
    res.end(body)
  })
  const port = await new Promise<number>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      resolve(address === null || typeof address === 'string' ? 0 : address.port)
    })
  })
  closeServerFns.push(() => new Promise<void>((resolve) => server.close(() => resolve())))
  return { url: `http://127.0.0.1:${port}/runtime.zip`, requestCount: () => requests }
}

const catalogFixture = (artifactUrl: string, pinnedSha256: string): EnvCatalog =>
  envCatalogSchema.parse({
    catalogVersion: 1,
    signedBy: 'test',
    minAppVersion: '0.0.0',
    // The service consumes the ACTIVE catalog, i.e. one that already passed the E4
    // signature check (covered in catalog.test.ts). Trustedness is not re-derived here.
    signatureOk: true,
    fetchedAt: 1,
    toolchains: [
      {
        id: 'node',
        label: 'Node.js 22 (test build)',
        releaseIndex: null,
        artifact: artifactUrl,
        verify: { type: 'sha256-pinned', sums: pinnedSha256, sig: null, keyring: null },
        platforms: ['win-x64'],
        trustedHosts: [new URL(artifactUrl).host],
        sizeBytes: null,
        license: 'MIT'
      }
    ],
    languageRegistry: {}
  })

const probeRecord = (toolchainId: string, passed: boolean, health: 'healthy' | 'broken', version: string | null): EnvProbeRecord => ({
  id: `probe-${toolchainId}`,
  toolchainId,
  commands: [],
  passed,
  durationMs: 1,
  ts: 1,
  version,
  notes: passed ? [] : ['the binary does not run'],
  failureCode: passed ? null : 'PROBE-FAILED'
})

const passingProbe = async (toolchain: EnvToolchain): Promise<ProbeToolchainResult> => ({
  record: probeRecord(toolchain.id, true, 'healthy', '22.0.0'),
  health: 'healthy',
  version: '22.0.0',
  note: null
})

const failingProbe = async (toolchain: EnvToolchain): Promise<ProbeToolchainResult> => ({
  record: probeRecord(toolchain.id, false, 'broken', null),
  health: 'broken',
  version: null,
  note: 'the binary does not run'
})

const makeHarness = (options: { consentApproved?: boolean; consentGate?: () => Promise<boolean>; probe?: (toolchain: EnvToolchain) => Promise<ProbeToolchainResult>; catalogArtifact?: (url: string) => EnvCatalog } = {}) => {
  const database = openDatabase(join(mkdtempSync(join(tmpdir(), 'openassist-provision-svc2-')), 'app.sqlite'))
  temporaryDirectories.push(join(tmpdir(), 'openassist-provision-svc2-'))
  const storeRoot = createStore()
  const consents: ConsentSheet[] = []
  const consentDecisions: Array<{ approved: boolean; target: string }> = []
  let approved = options.consentApproved ?? true
  let requests = 0
  let catalog: EnvCatalog | null = null
  const closeServer: Array<() => Promise<void>> = []

  const ledgerEvents: Array<{ runId: string; type: string; payload: Record<string, unknown> }> = []
  const ledgerRuns: Array<{ runId: string; taskTitle: string }> = []
  const service = new ProvisioningService({
    environment: database.environment,
    activeCatalog: () => catalog,
    ledger: {
      beginRun: (input) => {
        ledgerRuns.push({ runId: input.runId, taskTitle: input.taskTitle })
      },
      appendEvent: (runId, type, payload) => {
        ledgerEvents.push({ runId, type, payload })
      }
    },
    requestConsent: async (sheet) => {
      consents.push(sheet)
      if (options.consentGate !== undefined) return await options.consentGate()
      return approved
    },
    recordConsent: (input) => {
      consentDecisions.push(input)
      // A REAL durable decision row: install_jobs.consent_decision_id has a foreign
      // key to permission_decisions, and the runtime.install category exists since
      // migration 26 (E25).
      const decision = database.permissions.recordDecision({
        runId: null,
        category: 'runtime.install',
        target: input.target,
        tier: 'medium',
        ruleId: 'runtime.install:catalog',
        outcome: input.approved ? 'confirmed' : 'denied',
        decidedBy: 'user',
        grantScope: null,
        expiresAt: null,
        now: Date.now()
      })
      return decision.id
    },
    storeRoot,
    ...(options.probe === undefined ? {} : { probe: options.probe }),
    freeBytes: () => 123 * 1024 * 1024
  })

  closeServerFns.push(...closeServer)

  return {
    service,
    database,
    storeRoot,
    consents,
    consentDecisions,
    ledgerEvents,
    ledgerRuns,
    /** Serves `body` as the catalog's only toolchain artifact with the given pinned sha. */
    async serve(body: Buffer, catalogOverrides: Partial<EnvCatalog['toolchains'][number]> = {}): Promise<void> {
      requests += 1
      const server = createServer((req, res) => {
        res.setHeader('content-length', String(body.length))
        res.end(body)
      })
      const port = await new Promise<number>((resolve) => {
        server.listen(0, '127.0.0.1', () => {
          const address = server.address()
          resolve(address === null || typeof address === 'string' ? 0 : address.port)
        })
      })
      closeServer.push(() => new Promise<void>((resolve) => server.close(() => resolve())))
      const url = `http://127.0.0.1:${port}/runtime.zip`
      const base = catalogFixture(url, sha256Of(body))
      const merged = base.toolchains.map((toolchain) => ({ ...toolchain, ...catalogOverrides }))
      catalog = envCatalogSchema.parse({
        ...base,
        toolchains: catalog === null ? merged : [...catalog.toolchains, ...merged]
      })
    }
  }
}

describe('ProvisioningService (E8 consent + install-job queue)', () => {
  it('refuses before creating any job when no trusted catalog is configured', async () => {
    const harness = makeHarness({ probe: passingProbe })
    await expect(harness.service.requestInstall({ toolchainId: 'node', trigger: 'user' }))
      .rejects.toMatchObject({ code: 'E-INSTALL-NO-CATALOG' })
    expect(harness.database.environment.listInstallJobs()).toHaveLength(0)
  })

  it('refuses an unknown toolchain id with the catalog present', async () => {
    const harness = makeHarness({ probe: passingProbe })
    const zip = buildZip([{ name: 'runtime/', data: Buffer.alloc(0) }])
    await harness.serve(zip)
    await expect(harness.service.requestInstall({ toolchainId: 'ruby', trigger: 'user' }))
      .rejects.toMatchObject({ code: 'E-INSTALL-UNKNOWN-TOOLCHAIN' })
    expect(harness.database.environment.listInstallJobs()).toHaveLength(0)
  })

  it('runs the full planned→consent→download→verify→extract→register→probe→ready machine', async () => {
    const harness = makeHarness({ probe: passingProbe })
    const zip = buildZip([
      { name: 'runtime/', data: Buffer.alloc(0) },
      { name: 'bin/', data: Buffer.alloc(0) },
      { name: 'bin/node.exe', data: Buffer.from('fake node'), mode: 0o755 },
      { name: 'README.md', data: Buffer.from('test build'), mode: 0o644 }
    ])
    await harness.serve(zip)

    const job = await harness.service.requestInstall({ toolchainId: 'node', trigger: 'user' })

    expect(job.state).toBe('ready')
    expect(job.bytes).toBe(zip.length)
    expect(harness.consents[0]?.label).toContain('Node.js')
    expect(harness.consents[0]?.systemNote).toContain('PATH unchanged')
    expect(harness.consents[0]?.freeBytes).toBeGreaterThan(0)
    expect(harness.consentDecisions[0]).toMatchObject({ approved: true, target: 'environment.install:node' })
    expect(job.consentDecisionId).toEqual(expect.any(String))
    const artifact = harness.database.environment.getArtifact(job.artifactId ?? '')
    expect(artifact?.verifyResult).toBe('verified')
    expect(artifact?.storedPath).not.toBeNull()
    const toolchain = harness.database.environment.getToolchain(job.toolchainId ?? '')
    expect(toolchain?.source).toBe('store')
    expect(toolchain?.installedByJobId).toBe(job.id)
    expect(toolchain?.health).toBe('healthy')
    expect(toolchain?.version).toBe('22.0.0')
    expect(toolchain?.path).toContain('bin')
  })

  it('denies without downloading when the user refuses the consent sheet', async () => {
    const harness = makeHarness({ consentApproved: false, probe: passingProbe })
    const zip = buildZip([{ name: 'runtime/', data: Buffer.alloc(0) }])
    await harness.serve(zip)

    const job = await harness.service.requestInstall({ toolchainId: 'node', trigger: 'user' })

    expect(job.state).toBe('denied')
    expect(job.consentDecisionId).toEqual(expect.any(String))
    expect(harness.consentDecisions[0]?.approved).toBe(false)
    // The durable trace says denied, decided by the user, under runtime.install.
    const decisions = harness.database.permissions.listDecisions({ runId: null })
    expect(decisions[0]).toMatchObject({ category: 'runtime.install', outcome: 'denied', decidedBy: 'user' })
    expect(harness.database.environment.listArtifacts()).toHaveLength(0)
    expect(harness.database.environment.listToolchains()).toHaveLength(0)
  })

  it('fails with the integrity class, records the failed artifact, and never registers on a checksum mismatch', async () => {
    const harness = makeHarness({ probe: passingProbe })
    const zip = buildZip([{ name: 'runtime/', data: Buffer.alloc(0) }])
    await harness.serve(zip, { verify: { type: 'sha256-pinned', sums: '0'.repeat(64), sig: null, keyring: null } })

    const job = await harness.service.requestInstall({ toolchainId: 'node', trigger: 'user' })

    expect(job.state).toBe('failed')
    expect(job.failureClass).toBe('integrity')
    expect(job.error?.message).toContain('deleted')
    const artifact = harness.database.environment.getArtifact(job.artifactId ?? '')
    expect(artifact?.verifyResult).toBe('failed')
    expect(artifact?.storedPath).toBeNull()
    expect(harness.database.environment.listToolchains()).toHaveLength(0)
  })

  it('refuses verify methods this build cannot perform before any download', async () => {
    const harness = makeHarness({ probe: passingProbe })
    const zip = buildZip([{ name: 'runtime/', data: Buffer.alloc(0) }])
    await harness.serve(zip, {
      verify: { type: 'shasums+gpg', sums: 'https://nodejs.org/SHASUMS256.txt', sig: 'https://nodejs.org/SHASUMS256.txt.asc', keyring: 'nodejs.asc' }
    })

    await expect(harness.service.requestInstall({ toolchainId: 'node', trigger: 'user' }))
      .rejects.toMatchObject({ code: 'E-INSTALL-VERIFY-UNSUPPORTED' })
    expect(harness.database.environment.listInstallJobs()).toHaveLength(0)
  })

  it('fails with the probe class when the extracted tool does not pass its probe', async () => {
    const harness = makeHarness({ probe: failingProbe })
    const zip = buildZip([
      { name: 'runtime/', data: Buffer.alloc(0) },
      { name: 'bin/node.exe', data: Buffer.from('broken binary') }
    ])
    await harness.serve(zip)

    const job = await harness.service.requestInstall({ toolchainId: 'node', trigger: 'user' })

    expect(job.state).toBe('failed')
    expect(job.failureClass).toBe('probe')
    expect(job.error?.message).toContain('broken')
    const toolchain = harness.database.environment.getToolchain(job.toolchainId ?? '')
    expect(toolchain?.health).toBe('broken')
  })

  it('marks jobs left active by an app restart as failed/interrupted on startup', () => {
    const harness = makeHarness({ probe: passingProbe })
    harness.database.environment.createInstallJob({
      id: 'stuck-job',
      kind: 'runtime',
      target: 'node',
      state: 'downloading',
      consentDecisionId: null,
      artifactId: null,
      toolchainId: null,
      trigger: 'user',
      bytes: 5,
      totalBytes: 10,
      startedAt: 1,
      endedAt: null,
      logRef: null,
      failureClass: null,
      errorCode: null,
      error: null,
      retryOfJobId: null
    })

    const revived = new ProvisioningService({
      environment: harness.database.environment,
      activeCatalog: () => null,
      requestConsent: async () => true,
      storeRoot: harness.storeRoot,
      probe: passingProbe
    })
    const job = revived.getJob('stuck-job')
    expect(job?.state).toBe('failed')
    expect(job?.failureClass).toBe('interrupted')
    expect(job?.error?.message).toContain('exited during this install')
  })

  it('records the install in the Run Ledger with bounded install.job events (E8.5 step 9 / E25)', async () => {
    const harness = makeHarness({ probe: passingProbe })
    const zip = buildZip([
      { name: 'runtime/', data: Buffer.alloc(0) },
      { name: 'bin/node.exe', data: Buffer.from('fake node') }
    ])
    await harness.serve(zip)

    const job = await harness.service.requestInstall({ toolchainId: 'node', trigger: 'user' })
    expect(job.state).toBe('ready')

    expect(harness.ledgerRuns).toEqual([
      { runId: `install-${job.id}`, taskTitle: 'Install Node.js 22 (test build)' }
    ])
    const types = harness.ledgerEvents.map((event) => event.type)
    expect(types[0]).toBe('install.job.state')
    expect(types.at(-1)).toBe('run.completed')
    // Every persisted state appears exactly once, in machine order.
    const states = harness.ledgerEvents
      .filter((event) => event.type === 'install.job.state')
      .map((event) => event.payload.state)
    expect(states).toEqual([
      'planned', 'awaitingConsent', 'downloading', 'verifying', 'extracting', 'registering', 'probing', 'ready'
    ])
    // Bounded payloads: no URLs, no paths, no hashes reach the ledger.
    const serialized = JSON.stringify(harness.ledgerEvents)
    expect(serialized).not.toContain('127.0.0.1')
    expect(serialized).not.toContain('runtime.zip')
  })

  it('records run.stopped for a denied install and run.failed for an integrity failure', async () => {
    const denied = makeHarness({ consentApproved: false, probe: passingProbe })
    const zip = buildZip([{ name: 'runtime/', data: Buffer.alloc(0) }])
    await denied.serve(zip)
    const deniedJob = await denied.service.requestInstall({ toolchainId: 'node', trigger: 'user' })
    expect(deniedJob.state).toBe('denied')
    expect(denied.ledgerEvents.at(-1)?.type).toBe('run.stopped')
    expect(denied.ledgerEvents.at(-1)?.payload).toMatchObject({ reason: 'consent-denied' })

    const corrupt = makeHarness({ probe: passingProbe })
    await corrupt.serve(zip, { verify: { type: 'sha256-pinned', sums: '0'.repeat(64), sig: null, keyring: null } })
    const corruptJob = await corrupt.service.requestInstall({ toolchainId: 'node', trigger: 'user' })
    expect(corruptJob.state).toBe('failed')
    expect(corrupt.ledgerEvents.at(-1)?.type).toBe('run.failed')
    expect(corrupt.ledgerEvents.at(-1)?.payload).toMatchObject({ reason: 'integrity' })
  })

  it('shares one queued install across repeated clicks and permits a fresh attempt after cancellation', async () => {
    const harness = makeHarness({ probe: passingProbe })
    await harness.serve(buildZip([{ name: 'bin/node.exe', data: Buffer.from('x') }]))
    const start = () => harness.service.startInstall({ toolchainId: 'node', trigger: 'user' })
    const first = start()
    expect(start().done).toBe(first.done)
    expect(start().job.id).toBe(first.job.id)
    harness.service.cancelInstall(first.job.id)
    const next = start()
    expect(next.job.id).not.toBe(first.job.id)
    expect((await first.done).state).toBe('cancelled')
    expect(start().done).toBe(next.done)
    expect((await next.done).state).toBe('ready')
    expect(harness.consentDecisions).toHaveLength(1)
  })

  it('runs concurrent requests one at a time (E8.1: one job per queue)', async () => {
    let running = 0
    let maxConcurrent = 0
    const trackedProbe = async (toolchain: EnvToolchain): Promise<ProbeToolchainResult> => {
      running += 1
      maxConcurrent = Math.max(maxConcurrent, running)
      await new Promise((resolve) => setTimeout(resolve, 20))
      running -= 1
      return await passingProbe(toolchain)
    }
    const harness = makeHarness({ probe: trackedProbe })
    const zip = buildZip([{ name: 'bin/node.exe', data: Buffer.from('x') }])
    // Two DIFFERENT toolchains: a second install of the same artifact would collide
    // on the store destination (an existing install is honestly a conflict, never a
    // silent overwrite), which would make one job fail for the right reason.
    await harness.serve(zip)
    await harness.serve(zip, { id: 'ruby', label: 'Ruby (test build)' })

    const [first, second] = await Promise.all([
      harness.service.requestInstall({ toolchainId: 'node', trigger: 'user' }),
      harness.service.requestInstall({ toolchainId: 'ruby', trigger: 'user' })
    ])
    expect(first.state).toBe('ready')
    expect(second.state).toBe('ready')
    expect(maxConcurrent).toBe(1)
  })
})

// ===========================================================================
// BUNDLED RUNTIME HYDRATION (shipping requirement) — no catalog, no network,
// no dialog. The installer's resource directory is the only input.
// ===========================================================================
describe('ProvisioningService bundled hydration (offline, no catalog)', () => {
  const platformKey = `${process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'darwin' : 'linux'}-${process.arch === 'arm64' ? 'arm64' : 'x64'}`

  const makeBundledHarness = (options: {
    readonly tamperManifestSha?: boolean
    readonly platform?: string
    readonly probe?: (toolchain: EnvToolchain) => Promise<ProbeToolchainResult>
  } = {}) => {
    const directory = mkdtempSync(join(tmpdir(), 'openassist-bundled-'))
    temporaryDirectories.push(directory)
    const resourcesDir = join(directory, 'resources')
    mkdirSync(resourcesDir, { recursive: true })
    const storeRoot = join(directory, 'store')
    mkdirSync(storeRoot, { recursive: true })

    // The bundled artifact is a REAL archive in the store layout, holding the real
    // node binary of this machine so the probe genuinely passes.
    const artifactName = 'node-fixture.zip'
    const archive = buildZip([
      { name: 'runtime/', data: Buffer.alloc(0) },
      { name: 'bin/', data: Buffer.alloc(0) },
      { name: process.platform === 'win32' ? 'bin/node.exe' : 'bin/node', data: readFileSync(process.execPath), mode: 0o755 },
      { name: 'version', data: Buffer.from('0.0.0-fixture\n') }
    ])
    writeFileSync(join(resourcesDir, artifactName), archive)
    const trueSha = sha256Of(archive)
    writeFileSync(join(resourcesDir, 'bundled-runtimes.json'), JSON.stringify({
      bundledAt: '2026-10-27T00:00:00.000Z',
      runtimes: [{
        tool: 'node',
        version: '0.0.0-fixture',
        platform: options.platform ?? platformKey,
        artifact: artifactName,
        sha256: options.tamperManifestSha === true ? '0'.repeat(64) : trueSha,
        sizeBytes: archive.length,
        sourceUrl: `bundled:${artifactName}`,
        sourceSha256: trueSha
      }]
    }))

    const database = openRepository()
    const consentRecords: string[] = []
    const consentDialogCalls: string[] = []
    const installedNotices: string[] = []
    const service = new ProvisioningService({
      environment: database.environment,
      // NO CATALOG AT ALL: bundled hydration must not need one.
      activeCatalog: () => null,
      requestConsent: async (sheet) => {
        consentDialogCalls.push(sheet.toolchainId)
        return false
      },
      recordSystemConsent: (input) => {
        consentRecords.push(input.target)
        return database.permissions.recordDecision({
          runId: null,
          category: 'runtime.install',
          target: input.target,
          tier: 'medium',
          ruleId: 'bundled-install',
          outcome: 'confirmed',
          decidedBy: 'system',
          grantScope: null,
          expiresAt: null,
          now: Date.now()
        }).id
      },
      storeRoot,
      onInstalled: (toolchainId) => installedNotices.push(toolchainId),
      // The PROBE is stubbed to the manifest's label so the version-keyed idempotency
      // check is exercised (a real release's manifest version equals the probed
      // version; the E2E runs the REAL probe and asserts it end-to-end).
      probe: options.probe ?? (async (toolchain) => ({
        record: {
          id: `probe-${toolchain.id}`,
          toolchainId: toolchain.id,
          commands: [],
          passed: true,
          durationMs: 1,
          ts: 1,
          version: '0.0.0-fixture',
          notes: [],
          failureCode: null
        },
        health: 'healthy' as const,
        version: '0.0.0-fixture',
        note: null
      }))
    })
    return { service, database, resourcesDir, storeRoot, consentRecords, consentDialogCalls, installedNotices, artifactPath: join(resourcesDir, artifactName) }
  }

  it('hydrates, verifies, registers, and probes the bundled runtime with NO dialog and NO catalog', async () => {
    const harness = makeBundledHarness()
    const jobs = await harness.service.hydrateBundledRuntimes(harness.resourcesDir, new AbortController().signal)

    expect(jobs).toHaveLength(1)
    expect(jobs[0]).toMatchObject({ state: 'ready', trigger: 'setup', target: 'node@0.0.0-fixture' })
    // The installer acceptance is the consent: a real system decision, no dialog.
    expect(harness.consentDialogCalls).toEqual([])
    expect(harness.consentRecords).toEqual(['environment.bundled:node@0.0.0-fixture'])
    const decisions = harness.database.permissions.listDecisions({})
    expect(decisions[0]).toMatchObject({ ruleId: 'bundled-install', decidedBy: 'system', outcome: 'confirmed' })

    // The registered toolchain is a store toolchain with a real path and a passing probe.
    const toolchains = harness.database.environment.listToolchains()
    expect(toolchains).toHaveLength(1)
    expect(toolchains[0]).toMatchObject({ source: 'store', health: 'healthy', tool: 'node' })
    expect(toolchains[0]?.path.endsWith(process.platform === 'win32' ? 'node.exe' : 'node')).toBe(true)
    expect(existsSync(toolchains[0]?.path ?? '')).toBe(true)
    expect(harness.installedNotices).toEqual([toolchains[0]?.id])

    // The artifact row records the verified bundled file.
    const artifact = harness.database.environment.getArtifact(jobs[0]!.artifactId ?? '')
    expect(artifact).toMatchObject({ verifyResult: 'verified', url: 'bundled:node-fixture.zip' })
  })

  it('is idempotent: a second hydration finds the healthy version and creates no job', async () => {
    const harness = makeBundledHarness()
    await harness.service.hydrateBundledRuntimes(harness.resourcesDir, new AbortController().signal)
    const jobCount = harness.database.environment.listInstallJobs().length
    const second = await harness.service.hydrateBundledRuntimes(harness.resourcesDir, new AbortController().signal)
    expect(second).toEqual([])
    expect(harness.database.environment.listInstallJobs()).toHaveLength(jobCount)
    expect(harness.database.environment.listToolchains()).toHaveLength(1)
  })

  it('dedupes concurrent hydration calls into one real job (retry cannot duplicate)', async () => {
    const harness = makeBundledHarness()
    const [first, second] = await Promise.all([
      harness.service.hydrateBundledRuntimes(harness.resourcesDir, new AbortController().signal),
      harness.service.hydrateBundledRuntimes(harness.resourcesDir, new AbortController().signal)
    ])
    expect(first).toHaveLength(1)
    expect(second).toHaveLength(1)
    expect(second[0]?.id).toBe(first[0]?.id)
    expect(harness.database.environment.listInstallJobs()).toHaveLength(1)
    expect(harness.database.environment.listToolchains()).toHaveLength(1)
  })

  it('recovers on retry after an integrity failure once the manifest is corrected', async () => {
    const harness = makeBundledHarness({ tamperManifestSha: true })
    const failed = await harness.service.hydrateBundledRuntimes(harness.resourcesDir, new AbortController().signal)
    expect(failed[0]).toMatchObject({ state: 'failed', failureClass: 'integrity' })
    expect(harness.database.environment.listToolchains()).toHaveLength(0)

    // The installer payload is intact; the manifest entry was wrong. Correct it and
    // retry — the same path the first-run retry button uses.
    const trueSha = sha256Of(readFileSync(harness.artifactPath))
    const manifestPath = join(harness.resourcesDir, 'bundled-runtimes.json')
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      runtimes: Array<{ sha256: string; sourceSha256: string }>
    }
    manifest.runtimes[0]!.sha256 = trueSha
    manifest.runtimes[0]!.sourceSha256 = trueSha
    writeFileSync(manifestPath, JSON.stringify(manifest))

    const repaired = await harness.service.hydrateBundledRuntimes(harness.resourcesDir, new AbortController().signal)
    expect(repaired[0]).toMatchObject({ state: 'ready', trigger: 'setup' })
    expect(harness.database.environment.listToolchains()).toHaveLength(1)
    expect(harness.database.environment.listInstallJobs()).toHaveLength(2)
  })

  it('fails the job with the integrity class on a manifest mismatch and never deletes the bundled file', async () => {
    const harness = makeBundledHarness({ tamperManifestSha: true })
    const jobs = await harness.service.hydrateBundledRuntimes(harness.resourcesDir, new AbortController().signal)
    expect(jobs[0]).toMatchObject({ state: 'failed', failureClass: 'integrity' })
    expect(jobs[0]?.error?.message).toContain('checksum')
    // The bundled artifact is read-only installer material: it must survive.
    expect(existsSync(harness.artifactPath)).toBe(true)
    expect(harness.database.environment.listToolchains()).toHaveLength(0)
  })

  it('skips entries for other platforms and reports a missing resources dir as empty', async () => {
    const otherPlatform = makeBundledHarness({ platform: platformKey === 'win-x64' ? 'linux-x64' : 'win-x64' })
    expect(await otherPlatform.service.hydrateBundledRuntimes(otherPlatform.resourcesDir, new AbortController().signal)).toEqual([])

    const missing = makeBundledHarness()
    expect(await missing.service.hydrateBundledRuntimes(join(missing.resourcesDir, 'nope'), new AbortController().signal)).toEqual([])
  })
})

// The OFFICIAL Node archives extract into one top-level directory
// (node-v24-win-x64/node.exe). The bundled path must find the executable there
// without guessing when several layouts are present.
describe('bundled hydration — official vendor layout (single nested directory)', () => {
  it('registers the executable found inside the single nested directory', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'openassist-bundled-nested-'))
    temporaryDirectories.push(directory)
    const resourcesDir = join(directory, 'resources')
    mkdirSync(resourcesDir, { recursive: true })
    const storeRoot = join(directory, 'store')
    mkdirSync(storeRoot, { recursive: true })
    const archive = buildZip([
      { name: 'node-v24.22.1-win-x64/', data: Buffer.alloc(0) },
      { name: 'node-v24.22.1-win-x64/' + (process.platform === 'win32' ? 'node.exe' : 'bin/node'), data: readFileSync(process.execPath), mode: 0o755 },
      { name: 'node-v24.22.1-win-x64/npm.cmd', data: Buffer.from('@echo off\n') }
    ])
    writeFileSync(join(resourcesDir, 'official.zip'), archive)
    writeFileSync(join(resourcesDir, 'bundled-runtimes.json'), JSON.stringify({
      bundledAt: '2026-10-27T00:00:00.000Z',
      runtimes: [{
        tool: 'node',
        version: '24.22.1',
        platform: `${process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'darwin' : 'linux'}-${process.arch === 'arm64' ? 'arm64' : 'x64'}`,
        artifact: 'official.zip',
        sha256: sha256Of(archive),
        sizeBytes: archive.length,
        sourceUrl: 'https://nodejs.org/dist/v24.22.1/node-v24.22.1-win-x64.zip',
        sourceSha256: sha256Of(archive)
      }]
    }))
    const database = openRepository()
    const service = new ProvisioningService({
      environment: database.environment,
      activeCatalog: () => null,
      requestConsent: async () => false,
      storeRoot,
      probe: async (toolchain) => ({
        record: {
          id: `probe-${toolchain.id}`,
          toolchainId: toolchain.id,
          commands: [],
          passed: true,
          durationMs: 1,
          ts: 1,
          version: '24.22.1',
          notes: [],
          failureCode: null
        },
        health: 'healthy' as const,
        version: '24.22.1',
        note: null
      })
    })
    const jobs = await service.hydrateBundledRuntimes(resourcesDir, new AbortController().signal)
    expect(jobs[0]).toMatchObject({ state: 'ready' })
    const toolchain = database.environment.listToolchains()[0]
    expect(toolchain?.path.endsWith(process.platform === 'win32' ? 'node.exe' : 'node')).toBe(true)
    expect(toolchain?.path ?? '').toContain('node-v24.22.1-win-x64')
    expect(existsSync(toolchain?.path ?? '')).toBe(true)
  })
})

// Safe recovery (master prompt phase 1.2 / E8.5): cancellation and retry are real
// terminal transitions, proven against the real queue and the real artifact pipeline.
describe('ProvisioningService — install cancellation and retry', () => {
  const zipBody = buildZip([
    { name: 'runtime/', data: Buffer.alloc(0) },
    { name: 'bin/', data: Buffer.alloc(0) },
    { name: 'bin/node.exe', data: Buffer.from('fake node'), mode: 0o755 }
  ])

  const waitForState = async (harness: ReturnType<typeof makeHarness>, jobId: string, state: string): Promise<void> => {
    const deadline = Date.now() + 10_000
    while (Date.now() < deadline) {
      const job = harness.database.environment.listInstallJobs().find((candidate) => candidate.id === jobId)
      if (job?.state === state) return
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    throw new Error(`job ${jobId} never reached ${state}`)
  }

  it('cancels an active install: terminal cancelled, no failure, ledger stopped', async () => {
    let release: (value: boolean) => void = () => undefined
    const gate = new Promise<boolean>((resolve) => { release = resolve })
    const harness = makeHarness({ consentGate: () => gate, probe: passingProbe })
    await harness.serve(zipBody)

    const { job, done } = harness.service.startInstall({ toolchainId: 'node', trigger: 'user' })
    await waitForState(harness, job.id, 'awaitingConsent')

    const cancelled = harness.service.cancelInstall(job.id)
    expect(cancelled.state).toBe('cancelled')
    // The consent still resolves afterwards; the body must NOT resurrect the job.
    release(true)

    const final = await done
    expect(final.state).toBe('cancelled')
    const stored = harness.database.environment.listInstallJobs().find((candidate) => candidate.id === job.id)
    expect(stored?.state).toBe('cancelled')
    expect(harness.ledgerEvents.some((event) => event.type === 'run.stopped' && event.payload['reason'] === 'cancelled')).toBe(true)
    expect(harness.database.environment.listArtifacts()).toHaveLength(0)
  })

  it('refuses to cancel a finished job and to retry an active one', async () => {
    const harness = makeHarness({ probe: passingProbe })
    await harness.serve(zipBody)
    const done = await harness.service.requestInstall({ toolchainId: 'node', trigger: 'user' })
    expect(done.state).toBe('ready')
    expect(() => harness.service.cancelInstall(done.id)).toThrowError(
      expect.objectContaining({ code: 'E-INSTALL-NOT-ACTIVE' })
    )
    expect(() => harness.service.retryInstall(done.id)).toThrowError(
      expect.objectContaining({ code: 'E-INSTALL-NOT-ACTIVE' })
    )
    expect(() => harness.service.cancelInstall('no-such-job')).toThrowError(
      expect.objectContaining({ code: 'E-INSTALL-JOB-UNKNOWN' })
    )
  })

  it('retries a failed install as a NEW linked job and preserves the original row', async () => {
    const harness = makeHarness({ probe: passingProbe })
    // Wrong pinned sha → deterministic integrity failure.
    await harness.serve(zipBody, { verify: { type: 'sha256-pinned', sums: '0'.repeat(64), sig: null, keyring: null } })

    const { job: first, done: firstDone } = harness.service.startInstall({ toolchainId: 'node', trigger: 'user' })
    expect((await firstDone).state).toBe('failed')

    const { job: retried, done: retriedDone } = harness.service.retryInstall(first.id)
    expect(retried.id).not.toBe(first.id)
    expect(retried.retryOfJobId).toBe(first.id)
    expect(retried.state === 'planned' || retried.state === 'awaitingConsent').toBe(true)
    // The catalog is unchanged, so this retry fails again — but as its own row.
    expect((await retriedDone).state).toBe('failed')
    const rows = harness.database.environment.listInstallJobs()
    expect(rows.some((row) => row.id === first.id && row.state === 'failed')).toBe(true)
    expect(rows.some((row) => row.id === retried.id && row.retryOfJobId === first.id)).toBe(true)
  })
})

