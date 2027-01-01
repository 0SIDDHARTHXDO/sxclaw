import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type {
  EnvRepair,
  EnvToolchain,
  EnvToolchainManifest
} from '@openassist/shared-contracts'
import { afterEach, describe, expect, it } from 'vitest'
import {
  EnvironmentRepairService,
  RepairError,
  managedShimTarget,
  storeToolchainRoot,
  type RepairEnvironmentStore
} from './environment-repair'

const roots: string[] = []
const makeRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-repair-'))
  roots.push(root)
  return root
}
afterEach(() => {
  while (roots.length > 0) {
    const root = roots.pop()
    if (root !== undefined) rmSync(root, { recursive: true, force: true })
  }
})

const hash = (value: string): string => createHash('sha256').update(value).digest('hex')

class FakeStore implements RepairEnvironmentStore {
  toolchains: EnvToolchain[] = []
  manifests = new Map<string, EnvToolchainManifest>()
  repairs = new Map<string, EnvRepair>()

  listToolchains(): readonly EnvToolchain[] {
    return this.toolchains
  }

  manifestForToolchain(toolchainId: string): EnvToolchainManifest | undefined {
    return this.manifests.get(toolchainId)
  }

  saveRepair(repair: EnvRepair): EnvRepair {
    this.repairs.set(repair.id, repair)
    return repair
  }

  listRepairs(limit = 50): readonly EnvRepair[] {
    return [...this.repairs.values()]
      .sort((left, right) => right.ts - left.ts)
      .slice(0, limit)
  }
}

interface Fixture {
  readonly root: string
  readonly store: FakeStore
  readonly toolchainDir: string
  readonly executable: string
  readonly manifest: EnvToolchainManifest
  readonly toolchain: EnvToolchain
}

/** A real store tree plus the records that describe it. */
const fixture = (options: { readonly manifestFiles?: Record<string, string> } = {}): Fixture => {
  const root = makeRoot()
  const toolchainDir = join(root, 'toolchains', 'node', '22.11.0-win32-x64')
  const bin = join(toolchainDir, 'bin')
  mkdirSync(bin, { recursive: true })
  const executable = join(bin, 'node.exe')
  writeFileSync(executable, 'node binary')
  const lib = join(toolchainDir, 'lib')
  mkdirSync(lib, { recursive: true })
  writeFileSync(join(lib, 'a.js'), 'console.log(1)')
  const files = options.manifestFiles ?? {
    'bin/node.exe': hash('node binary'),
    'lib/a.js': hash('console.log(1)')
  }
  const toolchain: EnvToolchain = {
    id: 'node-store',
    tool: 'node',
    version: '22.11.0',
    source: 'store',
    path: executable,
    arch: 'x64',
    fingerprint: 'fp',
    health: 'healthy',
    lastProbeId: 'probe-1',
    installedByJobId: 'job-1',
    note: null
  }
  const manifest: EnvToolchainManifest = {
    id: 'manifest-node',
    toolchainId: toolchain.id,
    tool: 'node',
    version: '22.11.0',
    os: 'win32',
    arch: 'x64',
    files,
    createdAt: 1
  }
  const store = new FakeStore()
  store.toolchains = [toolchain]
  store.manifests.set(toolchain.id, manifest)
  return { root, store, toolchainDir, executable, manifest, toolchain }
}

const serviceFor = (root: string, store: FakeStore): EnvironmentRepairService =>
  new EnvironmentRepairService({ store, storeRoot: root, platform: 'win32', now: () => 1_000 })

describe('E18 environment repair — diagnosis', () => {
  it('reports nothing when store files match the manifest', async () => {
    const { root, store } = fixture()
    const report = await serviceFor(root, store).scan()
    expect(report.candidates).toEqual([])
    expect(report.notes).toEqual([])
    expect(store.repairs.size).toBe(0)
  })

  it('lists missing and changed files without claiming they were fixed', async () => {
    const { root, store, toolchainDir } = fixture()
    writeFileSync(join(toolchainDir, 'bin', 'node.exe'), 'tampered')
    rmSync(join(toolchainDir, 'lib', 'a.js'))
    const report = await serviceFor(root, store).scan()
    expect(report.candidates).toHaveLength(1)
    const candidate = report.candidates[0]!
    expect(candidate.problem).toBe('store-file-corruption')
    expect(candidate.automatic).toBe(false)
    expect(candidate.needsDownload).toBe(true)
    expect(candidate.files.map((file) => [file.path, file.issue]).sort()).toEqual([
      ['bin/node.exe', 'hash-mismatch'],
      ['lib/a.js', 'missing']
    ])
    expect(candidate.files.find((file) => file.path === 'lib/a.js')?.actualSha256).toBeNull()
    expect(candidate.files.find((file) => file.path === 'bin/node.exe')?.actualSha256).toBe(hash('tampered'))
    // The scan recorded a plan, not a decision.
    const row = [...store.repairs.values()][0]!
    expect(row.result).toBe('planned')
    expect(row.consent).toBeNull()
  })

  it('refuses to apply a plan that needs a verified download, and records it as skipped', async () => {
    const { root, store, toolchainDir } = fixture()
    rmSync(join(toolchainDir, 'lib', 'a.js'))
    const service = serviceFor(root, store)
    const report = await service.scan()
    const candidate = report.candidates[0]!
    await expect(service.apply({ id: candidate.id, planHash: candidate.planHash }))
      .rejects.toMatchObject({ code: 'E-REPAIR-DOWNLOAD-UNAVAILABLE' })
    const row = [...store.repairs.values()][0]!
    expect(row.result).toBe('skipped')
    expect(row.consent).toBe('granted')
  })

  it('calls out a registration outside the store layout', async () => {
    const { root, store, executable } = fixture()
    store.toolchains = [{ ...store.toolchains[0]!, path: join(root, 'moved', 'node.exe') }]
    expect(exists(executable)).toBe(true)
    const report = await serviceFor(root, store).scan()
    expect(report.candidates[0]?.problem).toBe('store-registration-broken')
    expect(report.candidates[0]?.automatic).toBe(false)
    expect(report.candidates[0]?.needsDownload).toBe(true)
  })

  it('states when there is no manifest instead of inventing integrity', async () => {
    const { root, store } = fixture()
    store.manifests.clear()
    const report = await serviceFor(root, store).scan()
    expect(report.candidates).toEqual([])
    expect(report.notes.join(' ')).toContain('No install manifest')
  })

  it('ignores a manifest path that escapes the store directory', async () => {
    const { root, store } = fixture({ manifestFiles: { '../outside.txt': hash('x') } })
    const report = await serviceFor(root, store).scan()
    expect(report.candidates).toEqual([])
    expect(report.notes.join(' ')).toContain('escapes the store directory')
  })
})

describe('E18 environment repair — generated shims', () => {
  const shim = (target: string): string =>
    `@echo off\r\nREM Generated by SXCLAW managed tool shims. Undo in Environment settings removes this file.\r\n"${target}" %*\r\n`

  it('finds a marker-owned shim whose target is gone and removes only that file', async () => {
    const { root, store } = fixture()
    const shimDirectory = join(root, 'shims')
    mkdirSync(shimDirectory, { recursive: true })
    const dead = join(shimDirectory, 'node.cmd')
    const alive = join(shimDirectory, 'git.cmd')
    const foreign = join(shimDirectory, 'other.cmd')
    writeFileSync(dead, shim(join(root, 'missing-node.exe')))
    writeFileSync(alive, shim(process.execPath))
    writeFileSync(foreign, '@echo off\r\necho not ours\r\n')

    const service = serviceFor(root, store)
    const report = await service.scan()
    expect(report.candidates).toHaveLength(1)
    const candidate = report.candidates[0]!
    expect(candidate.problem).toBe('managed-shim-dead')
    expect(candidate.automatic).toBe(true)
    expect(candidate.needsDownload).toBe(false)
    expect(candidate.path).toBe(dead)
    expect(managedShimTarget(shim(join(root, 'missing-node.exe')), 'win32')).toBe(join(root, 'missing-node.exe'))

    const outcome = await service.apply({ id: candidate.id, planHash: candidate.planHash })
    expect(outcome.outcome).toBe('applied')
    expect(exists(dead)).toBe(false)
    expect(exists(alive)).toBe(true)
    expect(exists(foreign)).toBe(true)
    const row = [...store.repairs.values()][0]!
    expect(row.result).toBe('applied')
    expect(row.consent).toBe('not-required')
  })

  it('refuses a stale plan after the shim changed', async () => {
    const { root, store } = fixture()
    const shimDirectory = join(root, 'shims')
    mkdirSync(shimDirectory, { recursive: true })
    const dead = join(shimDirectory, 'node.cmd')
    writeFileSync(dead, shim(join(root, 'missing-node.exe')))
    const service = serviceFor(root, store)
    const report = await service.scan()
    const candidate = report.candidates[0]!
    writeFileSync(dead, shim(process.execPath))
    await expect(service.apply({ id: candidate.id, planHash: candidate.planHash }))
      .rejects.toMatchObject({ code: 'E-REPAIR-STALE' })
    expect(exists(dead)).toBe(true)
  })

  it('repairs all automatic plans and stops before the first consent plan', async () => {
    const { root, store, toolchainDir } = fixture()
    rmSync(join(toolchainDir, 'lib', 'a.js'))
    const shimDirectory = join(root, 'shims')
    mkdirSync(shimDirectory, { recursive: true })
    writeFileSync(join(shimDirectory, 'node.cmd'), shim(join(root, 'missing-node.exe')))
    const service = serviceFor(root, store)
    const report = await service.scan()
    const prompt = report.candidates.find((candidate) => !candidate.automatic)!
    expect(prompt.problem).toBe('store-file-corruption')

    const all = await service.applyAll()
    expect(all.applied).toHaveLength(1)
    expect(all.applied[0]?.problem).toBe('managed-shim-dead')
    expect(all.stoppedAt).toBe(prompt.id)
    expect(exists(join(shimDirectory, 'node.cmd'))).toBe(false)
  })

  it('records history in newest-first order and keeps results truthful', async () => {
    const { root, store } = fixture()
    const shimDirectory = join(root, 'shims')
    mkdirSync(shimDirectory, { recursive: true })
    const shimPath = join(shimDirectory, 'node.cmd')
    writeFileSync(shimPath, shim(join(root, 'missing-node.exe')))
    const service = serviceFor(root, store)
    const report = await service.scan()
    const historyBefore = service.history()
    expect(historyBefore.repairs[0]).toMatchObject({ result: 'planned', consent: null })
    const candidate = report.candidates[0]!
    const applied = new EnvironmentRepairService({
      store,
      storeRoot: root,
      platform: 'win32',
      now: () => 2_000
    })
    await applied.apply({ id: candidate.id, planHash: candidate.planHash })
    const historyAfter = applied.history()
    expect(historyAfter.repairs).toHaveLength(1)
    expect(historyAfter.repairs[0]).toMatchObject({
      problemCode: 'managed-shim-dead',
      result: 'applied',
      consent: 'not-required',
      ts: 2_000
    })
  })
})

describe('E18 environment repair — path helpers', () => {
  it('derives the layout root only from the exact tool/version/os/arch segment', () => {
    const manifest = { tool: 'node' as const, version: '22.11.0', os: 'win32', arch: 'x64' }
    const location = join(tmpdir(), 'toolchains', 'node', '22.11.0-win32-x64')
    expect(storeToolchainRoot(join(location, 'bin', 'node.exe'), manifest)).toBe(location)
    expect(storeToolchainRoot(join(tmpdir(), 'elsewhere', 'node.exe'), manifest)).toBeNull()
  })

  it('recognises only marker-owned POSIX shims', () => {
    const content = '#!/bin/sh\n# Generated by SXCLAW. Undo removes this file.\nexec "/opt/node/bin/node" "$@"\n'
    expect(managedShimTarget(content, 'linux')).toBe('/opt/node/bin/node')
    expect(managedShimTarget(content.replace('Generated by SXCLAW', 'someone else'), 'linux')).toBeNull()
  })

  it('exposes typed refusals', () => {
    const error = new RepairError('E-REPAIR-STALE', 'changed')
    expect(error.code).toBe('E-REPAIR-STALE')
    expect(error.message).toBe('changed')
  })
})

const exists = (path: string): boolean => existsSync(path)
