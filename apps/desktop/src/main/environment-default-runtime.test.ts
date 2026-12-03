import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { EnvironmentRepository } from '@openassist/database'
import {
  ENV_DEFAULT_RUNTIMES_SETTING_KEY,
  type EnvProjectRequirement,
  type EnvStoredPlan,
  type EnvToolchain
} from '@openassist/shared-contracts'
import { EnvironmentService, type EnvironmentSettingsStore } from './environment-service'

/**
 * E16 "Set default" end to end.
 *
 * The preference is only a tie-breaker: these tests fence the cases where using it
 * would be a lie - an unverified or broken row, a row of another tool, a default that
 * no longer exists, and a project requirement the default does not satisfy. The
 * composer must fall back and SAY why, and the stored value must never change when a
 * write is refused.
 */

let root = ''

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'sx-default-'))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const node = (overrides: Partial<EnvToolchain> = {}): EnvToolchain => ({
  id: 'node-store',
  tool: 'node',
  version: '22.11.0',
  source: 'store',
  path: process.platform === 'win32' ? 'C:\\store\\node\\22.11.0\\node.exe' : '/store/node/22.11.0/node',
  arch: 'x64',
  fingerprint: 'fp',
  health: 'healthy',
  lastProbeId: 'probe-1',
  installedByJobId: null,
  note: null,
  ...overrides
})

const pathNode = (): EnvToolchain =>
  node({
    id: 'node-path',
    version: '20.11.0',
    source: 'path',
    path: process.platform === 'win32' ? 'C:\\tools\\node\\node.exe' : '/tools/node/node'
  })

const memorySettings = (initial?: Record<string, unknown>): EnvironmentSettingsStore & {
  readonly values: Map<string, unknown>
} => {
  const values = new Map<string, unknown>(Object.entries(initial ?? {}))
  return {
    values,
    get: <T,>(key: string, schema: { parse(value: unknown): T }): T | undefined => {
      const value = values.get(key)
      return value === undefined ? undefined : schema.parse(value)
    },
    set: (key: string, value: unknown) => {
      values.set(key, JSON.parse(JSON.stringify(value)) as unknown)
    }
  }
}

const createService = (options: {
  readonly toolchains?: readonly EnvToolchain[]
  readonly settings?: EnvironmentSettingsStore | null
} = {}): EnvironmentService => {
  const toolchains = options.toolchains ?? [node(), pathNode()]
  const repository = {
    currentPlatformProfile: () => undefined,
    listToolchains: () => toolchains,
    getToolchain: (id: string) => toolchains.find((candidate) => candidate.id === id),
    saveProjectRequirement: (_requirement: EnvProjectRequirement) => undefined,
    healthSummary: () => ({
      counts: { healthy: toolchains.filter((candidate) => candidate.health === 'healthy').length },
      total: toolchains.length,
      needsAttention: toolchains.filter((candidate) => candidate.health !== 'healthy').length,
      computedAt: Date.now()
    }),
    savePlatformProfile: () => undefined,
    saveDiscoveredToolchain: () => undefined,
    recordProbe: () => undefined,
    saveEnvPlan: (plan: EnvStoredPlan) => plan
  } as unknown as EnvironmentRepository

  const settings = options.settings === null ? undefined : (options.settings ?? memorySettings())
  return new EnvironmentService({
    database: { environment: repository },
    ...(settings === undefined ? {} : { settings }),
    getActiveWorkspaceRoot: () => root,
    getWorkspaceTrust: () => 'trusted'
  })
}

describe('R explicit installation composition', () => {
  const cmake = 'C:/Program Files (x86)/Microsoft Visual Studio/2022/BuildTools/Common7/IDE/CommonExtensions/Microsoft/CMake/CMake/bin/cmake.exe'
  it.skipIf(!existsSync(cmake))('records selected PATH and variables in the same plan as the child and clears the cache on reset', async () => {
    const service = createService()
    await service.selections!.select('cmake', 'workspace', root, cmake)
    const selected = service.childEnv(root)
    const plan = service.compose(root)
    expect(plan.env.PATH).toBe(selected.PATH)
    expect(plan.plan.path.some((entry) => entry.directory.includes('CMake'))).toBe(true)
    service.selections!.reset('cmake', 'workspace', root)
    expect(service.childEnv(root).SXCLAW_TOOL_EXECUTABLE_CMAKE).toBeUndefined()
  })
})

describe('E16 default runtime — write boundary', () => {
  it('refuses an unknown toolchain id and saves nothing', () => {
    const settings = memorySettings()
    const service = createService({ settings })
    const result = service.setDefaultRuntime({ tool: 'node', toolchainId: 'node-gone' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('E-DEFAULT-NOT-FOUND')
    expect(settings.values.size).toBe(0)
  })

  it('refuses a row that belongs to another tool', () => {
    const python = node({ id: 'python-1', tool: 'python', path: '/tools/python' })
    const service = createService({ toolchains: [node(), python] })
    const result = service.setDefaultRuntime({ tool: 'node', toolchainId: 'python-1' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('E-DEFAULT-WRONG-TOOL')
  })

  it('refuses an unverified row: a default may never promote an unprobed runtime', () => {
    const unverified = node({ id: 'node-unverified', health: 'unverified', lastProbeId: null })
    const service = createService({ toolchains: [node(), unverified] })
    const result = service.setDefaultRuntime({ tool: 'node', toolchainId: 'node-unverified' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('E-DEFAULT-UNVERIFIED')
  })

  it('refuses a broken row and names its state', () => {
    const broken = node({ id: 'node-broken', health: 'broken' })
    const service = createService({ toolchains: [node(), broken] })
    const result = service.setDefaultRuntime({ tool: 'node', toolchainId: 'node-broken' })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.code).toBe('E-DEFAULT-UNHEALTHY')
      expect(result.error.message).toContain('broken')
    }
  })

  it('refuses when the settings store is unavailable instead of pretending to save', () => {
    const service = createService({ settings: null })
    const result = service.setDefaultRuntime({ tool: 'node', toolchainId: 'node-path' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('E-DEFAULT-NO-STORE')
    expect(service.defaults).toEqual([])
  })

  it('reports a write failure and keeps the previous preference', () => {
    const settings = memorySettings()
    let fail = false
    const failing: EnvironmentSettingsStore = {
      get: (key, schema) => settings.get(key, schema),
      set: (key, value) => {
        if (fail) throw new Error('disk full')
        settings.set(key, value)
      }
    }
    const service = createService({ settings: failing })
    expect(service.setDefaultRuntime({ tool: 'node', toolchainId: 'node-path' }).ok).toBe(true)
    fail = true
    const result = service.setDefaultRuntime({ tool: 'node', toolchainId: 'node-store' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('E-DEFAULT-WRITE')
    expect(service.defaults).toEqual([{ tool: 'node', toolchainId: 'node-path' }])
  })
})

describe('E16 default runtime — persistence and composition', () => {
  it('persists one preference per tool under the shared settings key', () => {
    const settings = memorySettings()
    const service = createService({ settings })
    const result = service.setDefaultRuntime({ tool: 'node', toolchainId: 'node-path' })
    expect(result.ok).toBe(true)
    expect(settings.values.get(ENV_DEFAULT_RUNTIMES_SETTING_KEY)).toEqual({
      version: 1,
      defaults: [{ tool: 'node', toolchainId: 'node-path' }]
    })
    expect(service.stateFor(root).defaults).toEqual([{ tool: 'node', toolchainId: 'node-path' }])
  })

  it('replaces the previous default for the same tool instead of accumulating rows', () => {
    const service = createService()
    service.setDefaultRuntime({ tool: 'node', toolchainId: 'node-path' })
    service.setDefaultRuntime({ tool: 'node', toolchainId: 'node-store' })
    expect(service.defaults).toEqual([{ tool: 'node', toolchainId: 'node-store' }])
  })

  it('clears one tool and leaves the others alone', () => {
    const python = node({ id: 'python-1', tool: 'python', path: '/tools/python' })
    const service = createService({ toolchains: [node(), pathNode(), python] })
    service.setDefaultRuntime({ tool: 'node', toolchainId: 'node-path' })
    service.setDefaultRuntime({ tool: 'python', toolchainId: 'python-1' })
    const cleared = service.setDefaultRuntime({ tool: 'node', toolchainId: null })
    expect(cleared.ok).toBe(true)
    expect(service.defaults).toEqual([{ tool: 'python', toolchainId: 'python-1' }])
  })

  it('makes the composer prefer the saved default over source priority', () => {
    const service = createService()
    const before = service.compose(root)
    expect(before.resolved.find((entry) => entry.tool === 'node')?.toolchainId).toBe('node-store')

    service.setDefaultRuntime({ tool: 'node', toolchainId: 'node-path' })
    const after = service.compose(root)
    const nodeEntry = after.resolved.find((entry) => entry.tool === 'node')
    expect(nodeEntry?.toolchainId).toBe('node-path')
    expect(nodeEntry?.reason).toContain('default')
    // The same plan feeds every spawn consumer: the PATH now starts with the choice.
    const firstPath = after.path.split(process.platform === 'win32' ? ';' : ':')[0]
    expect(firstPath).toBe(
      process.platform === 'win32' ? 'C:\\tools\\node' : '/tools/node'
    )
    expect(service.childEnv(root).PATH).toContain(
      process.platform === 'win32' ? 'C:\\tools\\node' : '/tools/node'
    )
  })

  it('honours a project requirement over a default that does not satisfy it, and says why', () => {
    writeFileSync(join(root, '.nvmrc'), '22\n')
    const service = createService()
    service.setDefaultRuntime({ tool: 'node', toolchainId: 'node-path' })
    const nodeEntry = service.stateFor(root).defaults
    expect(nodeEntry).toEqual([{ tool: 'node', toolchainId: 'node-path' }])

    const composed = service.compose(root)
    const resolved = composed.resolved.find((entry) => entry.tool === 'node')
    expect(resolved?.toolchainId).toBe('node-store')
    expect(resolved?.reason).toContain('does not satisfy')
  })

  it('reloads the preference after a restart and composes with it immediately', () => {
    const settings = memorySettings()
    const first = createService({ settings })
    expect(first.setDefaultRuntime({ tool: 'node', toolchainId: 'node-path' }).ok).toBe(true)

    const second = createService({ settings })
    expect(second.defaults).toEqual([{ tool: 'node', toolchainId: 'node-path' }])
    expect(second.compose(root).resolved.find((entry) => entry.tool === 'node')?.toolchainId).toBe('node-path')
  })

  it('treats a corrupt stored value as no preference and records a note', () => {
    const settings = memorySettings({
      [ENV_DEFAULT_RUNTIMES_SETTING_KEY]: { version: 1, defaults: [{ tool: 'not-a-tool', toolchainId: 'x' }] }
    })
    const service = createService({ settings })
    expect(service.defaults).toEqual([])
    expect(service.notes.some((note) => note.includes('default runtime preference could not be read'))).toBe(true)
  })

  it('keeps a stale preference visible for the UI and never uses it for a child', () => {
    const settings = memorySettings({
      [ENV_DEFAULT_RUNTIMES_SETTING_KEY]: { version: 1, defaults: [{ tool: 'node', toolchainId: 'node-gone' }] }
    })
    const service = createService({ settings })
    expect(service.stateFor(root).defaults).toEqual([{ tool: 'node', toolchainId: 'node-gone' }])
    const resolved = service.compose(root).resolved.find((entry) => entry.tool === 'node')
    expect(resolved?.toolchainId).toBe('node-store')
    expect(resolved?.reason).toContain('no longer exists')
  })
})
