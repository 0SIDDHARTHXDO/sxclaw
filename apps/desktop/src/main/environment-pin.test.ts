import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { EnvironmentRepository } from '@openassist/database'
import type { EnvProjectRequirement, EnvToolchain } from '@openassist/shared-contracts'
import { EnvironmentService } from './environment-service'

/**
 * E15 "Pin for this project" end to end, against a real temp workspace.
 *
 * The tests fence the write boundary rather than the happy path only:
 *  - an untrusted or closed workspace must not write, even when the renderer asks;
 *  - a version that never passed a probe must not become a project pin;
 *  - the preview's exact current/next content is the consent token, so an external
 *    edit between preview and apply refuses the write instead of clobbering it;
 *  - after a write the requirement is re-read from disk and the composition is
 *    invalidated, so the next child sees the pin through the one composer (E2).
 */

let root = ''
let savedRequirements: EnvProjectRequirement[] = []

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'sx-pin-'))
  savedRequirements = []
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const node = (overrides: Partial<EnvToolchain> = {}): EnvToolchain => ({
  id: 'node-abc123',
  tool: 'node',
  version: '22.11.0',
  source: 'path',
  path: process.platform === 'win32' ? 'C:\\tools\\node.exe' : '/usr/local/bin/node',
  arch: 'x64',
  fingerprint: 'fp',
  health: 'healthy',
  lastProbeId: 'probe-1',
  installedByJobId: null,
  note: null,
  ...overrides
})

const createService = (options: {
  readonly trust?: 'trusted' | 'untrusted'
  readonly workspace?: string | null
  readonly toolchains?: readonly EnvToolchain[]
} = {}): EnvironmentService => {
  const toolchains = options.toolchains ?? [node()]
  const repository = {
    currentPlatformProfile: () => undefined,
    listToolchains: () => toolchains,
    getToolchain: (id: string) => toolchains.find((candidate) => candidate.id === id),
    saveProjectRequirement: (requirement: EnvProjectRequirement) => {
      savedRequirements.push(requirement)
    },
    healthSummary: () => ({
      counts: { healthy: toolchains.filter((candidate) => candidate.health === 'healthy').length },
      total: toolchains.length,
      needsAttention: toolchains.filter((candidate) => candidate.health !== 'healthy').length,
      computedAt: Date.now()
    }),
    savePlatformProfile: () => undefined,
    saveDiscoveredToolchain: () => undefined,
    recordProbe: () => undefined,
    saveEnvPlan: (plan: import('@openassist/shared-contracts').EnvStoredPlan) => plan
  } as unknown as EnvironmentRepository

  return new EnvironmentService({
    database: { environment: repository },
    getActiveWorkspaceRoot: () => (options.workspace === undefined ? root : options.workspace),
    getWorkspaceTrust: () => options.trust ?? 'trusted'
  })
}

describe('E15 pinning — write boundary', () => {
  it('refuses to write when the workspace is not trusted, even with a healthy runtime', () => {
    writeFileSync(join(root, 'package.json'), '{}')
    const service = createService({ trust: 'untrusted' })
    const preview = service.previewPin({ tool: 'node', version: '22.11.0' })
    expect(preview.ok).toBe(false)
    if (!preview.ok) expect(preview.error.code).toBe('E-PIN-UNTRUSTED')
    expect(existsSync(join(root, '.nvmrc'))).toBe(false)
  })

  it('refuses when no workspace is open', () => {
    const service = createService({ workspace: null })
    const preview = service.previewPin({ tool: 'node', version: '22.11.0' })
    expect(preview.ok).toBe(false)
    if (!preview.ok) expect(preview.error.code).toBe('E-PIN-NO-WORKSPACE')
  })

  it('refuses a version whose candidate never passed its probe', () => {
    const service = createService({ toolchains: [node({ health: 'unverified' })] })
    const preview = service.previewPin({ tool: 'node', version: '22.11.0' })
    expect(preview.ok).toBe(false)
    if (!preview.ok) expect(preview.error.code).toBe('E-PIN-NOT-VERIFIED')
  })

  it('refuses a tool that has no project version file', () => {
    const service = createService()
    const preview = service.previewPin({ tool: 'jdk' as never, version: '21.0.2' })
    expect(preview.ok).toBe(false)
    if (!preview.ok) expect(preview.error.code).toBe('E-PIN-UNSUPPORTED')
  })
})

describe('E15 pinning — preview and write', () => {
  it('previews the exact file and shows creation, then writes it and re-reads the requirement', () => {
    writeFileSync(join(root, 'package.json'), '{}')
    const service = createService()
    const preview = service.previewPin({ tool: 'node', version: '22.11.0' })
    expect(preview.ok).toBe(true)
    if (!preview.ok) return
    expect(preview.data).toMatchObject({
      tool: 'node',
      version: '22.11.0',
      file: '.nvmrc',
      absolutePath: join(root, '.nvmrc'),
      currentContent: null,
      nextContent: '22.11.0\n',
      changed: true
    })
    expect(preview.data.reason).toContain('.nvmrc')

    const applied = service.applyPin({
      tool: 'node',
      version: '22.11.0',
      file: preview.data.file,
      expectedCurrentContent: preview.data.currentContent,
      expectedNextContent: preview.data.nextContent
    })
    expect(applied.ok).toBe(true)
    expect(readFileSync(join(root, '.nvmrc'), 'utf8')).toBe('22.11.0\n')
    expect(savedRequirements.some((requirement) => requirement.constraintSource === '.nvmrc')).toBe(true)
    expect(service.requirements.find((requirement) => requirement.ecosystem === 'node')).toMatchObject({
      runtimeConstraint: '22.11.0',
      constraintSource: '.nvmrc'
    })

    service.stateFor(root)
    const resolved = service.compose(root).plan.resolved.find((entry) => entry.tool === 'node')
    expect(resolved).toMatchObject({ version: '22.11.0', toolchainId: 'node-abc123' })
  })

  it('updates an existing .node-version instead of creating a second pin file', () => {
    writeFileSync(join(root, 'package.json'), '{}')
    writeFileSync(join(root, '.node-version'), '20.11.0\n')
    const service = createService()
    const preview = service.previewPin({ tool: 'node', version: '22.11.0' })
    expect(preview.ok).toBe(true)
    if (!preview.ok) return
    expect(preview.data.file).toBe('.node-version')
    expect(preview.data.currentContent).toBe('20.11.0\n')
    expect(preview.data.nextContent).toBe('22.11.0\n')

    const applied = service.applyPin({
      tool: 'node',
      version: '22.11.0',
      file: preview.data.file,
      expectedCurrentContent: preview.data.currentContent,
      expectedNextContent: preview.data.nextContent
    })
    expect(applied.ok).toBe(true)
    expect(readFileSync(join(root, '.node-version'), 'utf8')).toBe('22.11.0\n')
    expect(existsSync(join(root, '.nvmrc'))).toBe(false)
  })

  it('refuses a write when the file changed after the preview, and leaves the external edit intact', () => {
    writeFileSync(join(root, 'package.json'), '{}')
    writeFileSync(join(root, '.nvmrc'), '20.11.0\n')
    const service = createService()
    const preview = service.previewPin({ tool: 'node', version: '22.11.0' })
    expect(preview.ok).toBe(true)
    if (!preview.ok) return

    writeFileSync(join(root, '.nvmrc'), '21.7.3\n')
    const applied = service.applyPin({
      tool: 'node',
      version: '22.11.0',
      file: preview.data.file,
      expectedCurrentContent: preview.data.currentContent,
      expectedNextContent: preview.data.nextContent
    })
    expect(applied.ok).toBe(false)
    if (!applied.ok) expect(applied.error.code).toBe('E-PIN-STALE')
    expect(readFileSync(join(root, '.nvmrc'), 'utf8')).toBe('21.7.3\n')
  })

  it('refuses a next-content token that differs from the rendered file', () => {
    writeFileSync(join(root, 'package.json'), '{}')
    const service = createService()
    const preview = service.previewPin({ tool: 'node', version: '22.11.0' })
    expect(preview.ok).toBe(true)
    if (!preview.ok) return
    const applied = service.applyPin({
      tool: 'node',
      version: '22.11.0',
      file: preview.data.file,
      expectedCurrentContent: preview.data.currentContent,
      expectedNextContent: '22.11.0\nmalicious\n'
    })
    expect(applied.ok).toBe(false)
    if (!applied.ok) expect(applied.error.code).toBe('E-PIN-STALE')
    expect(existsSync(join(root, '.nvmrc'))).toBe(false)
  })

  it('reports no change when the pin is already exactly right, and still returns the plan', () => {
    writeFileSync(join(root, 'package.json'), '{}')
    writeFileSync(join(root, '.nvmrc'), '22.11.0\n')
    const service = createService()
    const preview = service.previewPin({ tool: 'node', version: '22.11.0' })
    expect(preview.ok).toBe(true)
    if (!preview.ok) return
    expect(preview.data.changed).toBe(false)
    const applied = service.applyPin({
      tool: 'node',
      version: '22.11.0',
      file: preview.data.file,
      expectedCurrentContent: preview.data.currentContent,
      expectedNextContent: preview.data.nextContent
    })
    expect(applied.ok).toBe(true)
    expect(readFileSync(join(root, '.nvmrc'), 'utf8')).toBe('22.11.0\n')
  })
})
