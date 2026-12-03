import { describe, expect, it } from 'vitest'
import type { EnvCatalog, EnvToolchain } from '@openassist/shared-contracts'
import { entryInstalling, entryTool, sdkEntryStatuses } from './sdk-catalog'

const toolchain = (overrides: Partial<EnvToolchain> & { tool: EnvToolchain['tool'] }): EnvToolchain => ({
  id: `tc-${overrides.tool}-${overrides.source ?? 'path'}`,
  version: '1.2.3',
  source: 'path',
  path: '/usr/bin/tool',
  arch: null,
  fingerprint: null,
  health: 'healthy',
  lastProbeId: 'probe-1',
  installedByJobId: null,
  note: null,
  ...overrides
})

const entry = (overrides: Partial<EnvCatalog['toolchains'][number]> = {}): EnvCatalog['toolchains'][number] => ({
  id: 'dotnet',
  label: '.NET SDK',
  releaseIndex: null,
  artifact: 'https://example.test/dotnet.zip',
  verify: { type: 'sha256-pinned', sums: 'a'.repeat(64), sig: null, keyring: null },
  platforms: ['win-x64'],
  trustedHosts: ['example.test'],
  sizeBytes: 1024,
  license: 'MIT',
  ...overrides
})

const catalog = (entries: EnvCatalog['toolchains']): EnvCatalog => ({
  catalogVersion: 1,
  signedBy: 'owner',
  minAppVersion: '0.1.0',
  signatureOk: false,
  fetchedAt: 1,
  toolchains: entries,
  languageRegistry: {}
})

describe('SDK & Toolchain Manager listing model', () => {
  it('resolves the runtime from explicit tool or the legacy id', () => {
    expect(entryTool(entry())).toBe('dotnet')
    expect(entryTool(entry({ id: 'node-win-x64', tool: 'node' }))).toBe('node')
    expect(entryTool(entry({ id: 'mystery-pack' }))).toBeNull()
  })

  it('reports a healthy managed copy as installed — no download needed', () => {
    const statuses = sdkEntryStatuses(
      catalog([entry()]),
      [toolchain({ tool: 'dotnet', source: 'store', version: '9.0.100' })],
      'win-x64'
    )
    expect(statuses[0]).toMatchObject({ state: 'installed', managed: { version: '9.0.100' } })
  })

  it('detects and reuses a healthy SYSTEM copy without pretending it is managed', () => {
    const statuses = sdkEntryStatuses(
      catalog([entry()]),
      [toolchain({ tool: 'dotnet', source: 'standard', version: '8.0.400' })],
      'win-x64'
    )
    expect(statuses[0]).toMatchObject({ state: 'system', managed: null, system: { version: '8.0.400' } })
  })

  it('ignores discovery-only and unhealthy rows (a probe must pass, ER1)', () => {
    const statuses = sdkEntryStatuses(
      catalog([entry()]),
      [
        toolchain({ tool: 'dotnet', health: 'unverified' }),
        toolchain({ tool: 'dotnet', health: 'broken', id: 'tc-broken' })
      ],
      'win-x64'
    )
    expect(statuses[0]).toMatchObject({ state: 'available', managed: null, system: null })
  })

  it('marks unsupported platforms and unverifiable methods instead of offering an install', () => {
    expect(sdkEntryStatuses(catalog([entry()]), [], 'linux-x64')[0]?.state).toBe('unsupported')
    const manual = entry({ verify: { type: 'shasums+gpg', sums: 'x', sig: 's', keyring: 'k' } })
    expect(sdkEntryStatuses(catalog([manual]), [], 'win-x64')[0]?.state).toBe('manual-only')
  })

  it('detects an install already in flight for an entry', () => {
    expect(entryInstalling('dotnet', [{ target: 'dotnet', state: 'downloading' }])).toBe(true)
    expect(entryInstalling('dotnet', [{ target: 'dotnet', state: 'ready' }])).toBe(false)
    expect(entryInstalling('dotnet', [{ target: 'node', state: 'downloading' }])).toBe(false)
  })
})
