import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { EnvironmentRepository } from '@openassist/database'
import type { EnvProjectRequirement, EnvStoredPlan, EnvToolchain } from '@openassist/shared-contracts'
import { EnvironmentService } from './environment-service'

/**
 * E2/E23 plan persistence.
 *
 * Composing an environment must leave a durable `env_plans` row (resolved toolchain
 * ids + why + the non-inherited environment diff), and a persistence failure must not
 * break composition or pretend the row exists. The timestamp is not part of the plan
 * identity, so an unchanged plan is not rewritten.
 */

let root = ''
let savedPlans: EnvStoredPlan[] = []

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'sx-plan-'))
  savedPlans = []
  writeFileSync(join(root, 'package.json'), JSON.stringify({ engines: { node: '>=20' } }))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const node: EnvToolchain = {
  id: 'node-abc',
  tool: 'node',
  version: '22.11.0',
  source: 'path',
  path: process.platform === 'win32' ? 'C:\\tools\\node.exe' : '/tools/node/node',
  arch: 'x64',
  fingerprint: 'fp',
  health: 'healthy',
  lastProbeId: 'probe-1',
  installedByJobId: null,
  note: null
}

interface Options {
  readonly saveFailed?: boolean
  readonly withWorkspace?: boolean
}

const createService = (options: Options = {}): EnvironmentService => {
  const repository = {
    currentPlatformProfile: () => undefined,
    listToolchains: () => [node],
    getToolchain: (id: string) => (id === node.id ? node : undefined),
    saveProjectRequirement: (_requirement: EnvProjectRequirement) => undefined,
    healthSummary: () => ({
      counts: { healthy: 1 },
      total: 1,
      needsAttention: 0,
      computedAt: Date.now()
    }),
    savePlatformProfile: () => undefined,
    saveDiscoveredToolchain: () => undefined,
    recordProbe: () => undefined,
    saveEnvPlan: (plan: EnvStoredPlan) => {
      if (options.saveFailed === true) throw new Error('database is locked')
      savedPlans.push(plan)
      return plan
    }
  } as unknown as EnvironmentRepository

  return new EnvironmentService({
    database: { environment: repository },
    baseEnv: {
      PATH: process.platform === 'win32' ? 'C:\\Windows\\System32' : '/usr/bin:/bin',
      HOME: process.platform === 'win32' ? 'C:\\Users\\dev' : '/home/dev',
      OPENAI_API_KEY: 'must-not-be-persisted'
    },
    workspaceIdFor: () => 'workspace-test',
    getActiveWorkspaceRoot: () => (options.withWorkspace === false ? null : root),
    getWorkspaceTrust: () => 'trusted'
  })
}

describe('E2 env_plans persistence', () => {
  it('revokes a project-approved environment without contaminating another workspace', () => {
    const service = createService()
    let granted = true
    writeFileSync(join(root, 'build.gradle'), 'java { toolchain { languageVersion = JavaLanguageVersion.of(21) } }')
    service.setProjectTools((workspace) => workspace === root && granted
      ? { toolchains: [{ ...node, id: 'approved-jdk', tool: 'jdk', version: '21.0.13', path: join(root, 'approved-jdk', 'bin', process.platform === 'win32' ? 'java.exe' : 'java'), source: 'store' }], env: { JAVA_HOME: join(root, 'approved-jdk'), PATH: join(root, 'approved-jdk', 'bin') } }
      : { toolchains: [], env: {} })
    expect(service.childEnv(root).JAVA_HOME).toBe(join(root, 'approved-jdk'))
    expect(service.childEnv(null).JAVA_HOME).toBeUndefined()
    granted = false
    expect(service.childEnv(root).JAVA_HOME).toBeUndefined()
    expect(service.childEnv(root).PATH).not.toContain('approved-jdk')
  })
  it('does not let an incompatible project-approved runtime override the resolved PATH', () => {
    const service = createService()
    writeFileSync(join(root, 'package.json'), JSON.stringify({ engines: { node: '<23' } }))
    const incompatible = { ...node, id: 'node-new', version: '24.22.1', path: join(root, 'incompatible', process.platform === 'win32' ? 'node.exe' : 'node'), source: 'store' as const }
    service.setProjectTools(() => ({ toolchains: [incompatible], env: { PATH: join(root, 'incompatible') } }))
    const plan = service.compose(root)
    expect(plan.resolved.find(tool => tool.tool === 'node')?.path).toBe(node.path)
    expect(plan.env.PATH).not.toContain('incompatible')
  })

  it('invalidates cached runtime requirements when a manifest pin changes', () => {
    const service = createService()
    expect(service.compose(root).resolved.some(tool => tool.tool === 'node')).toBe(true)
    writeFileSync(join(root, 'package.json'), JSON.stringify({ engines: { node: '>=99' } }))
    expect(service.compose(root).resolved.some(tool => tool.tool === 'node')).toBe(false)
  })

  it('records the resolved toolchain and why when the plan is composed', () => {
    const service = createService()
    service.stateFor(root)
    expect(savedPlans).toHaveLength(1)
    const [stored] = savedPlans
    expect(stored).toMatchObject({
      workspaceId: 'workspace-test',
      root
    })
    expect(stored?.resolved.node?.toolchainId).toBe('node-abc')
    expect(stored?.resolved.node?.reason).toBe('Probed node 22.11.0 satisfies >=20.')
    expect(Object.keys(stored?.resolved ?? {})).toEqual(['node'])
    // Inherited variables (and credentials) never enter the diff.
    expect(stored?.envDiff.OPENAI_API_KEY).toBeUndefined()
    expect(stored?.envDiff.PATH).toBeUndefined()
    expect(service.planPersistedAt).not.toBeNull()
    expect(service.planId).toMatch(/^plan-[0-9a-f]{16}$/)
  })

  it('does not rewrite an unchanged plan on the next state read', () => {
    const service = createService()
    service.stateFor(root)
    service.stateFor(root)
    expect(savedPlans).toHaveLength(1)
  })

  it('keeps composition working when the row cannot be written, and says so', () => {
    const service = createService({ saveFailed: true })
    const state = service.stateFor(root)
    expect(service.compose(root).plan.resolved).toHaveLength(1)
    expect(service.planPersistedAt).toBeNull()
    expect(state.notes.join(' ')).toContain('could not be recorded')
  })

  it('does not write a plan row when no workspace is open', () => {
    const service = createService()
    service.stateFor(null)
    expect(savedPlans).toHaveLength(0)
    expect(service.planPersistedAt).toBeNull()
  })
})

it('refreshes an open workspace after a manifest changes, including when a task composed first', () => {
  const service = createService()
  expect(JSON.stringify(service.stateFor(root).requirements)).toContain('>=20')
  writeFileSync(join(root, 'package.json'), JSON.stringify({ engines: { node: '>=22.1' } }))
  expect(JSON.stringify(service.stateFor(root).requirements)).toContain('>=22.1')
  writeFileSync(join(root, 'package.json'), JSON.stringify({ engines: { node: '>=24.10' } }))
  service.childEnv(root)
  expect(JSON.stringify(service.stateFor(root).requirements)).toContain('>=24.10')
})
