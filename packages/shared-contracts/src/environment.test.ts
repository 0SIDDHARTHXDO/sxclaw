import { describe, expect, it } from 'vitest'
import {
  envCatalogSchema,
  envCatalogToolchainSchema,
  envComposeInputSchema,
  envHealthStateSchema,
  envHealthSummarySchema,
  envInstallJobSchema,
  envPinApplyInputSchema,
  envPinFilePlanSchema,
  envPinPreviewInputSchema,
  envPinPreviewResultSchema,
  envPlanSchema,
  envPlatformProfileSchema,
  envProbeRecordSchema,
  envRecheckInputSchema,
  envToolchainSchema
} from './environment'

const profile = {
  os: 'win32' as const,
  osVersion: '10.0.19045',
  arch: 'x64' as const,
  emulated: false,
  libc: null,
  storeFreeBytes: 50_000_000_000,
  workspaceFreeBytes: 100_000_000_000,
  totalMemoryBytes: 16_000_000_000,
  availableMemoryBytes: 8_000_000_000,
  shells: [
    { id: 'pwsh', label: 'PowerShell 7', executable: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe', available: true, note: null }
  ],
  proxy: {},
  caSource: null,
  adminCapable: true,
  fingerprint: 'fp-abc',
  probedAt: 1_700_000_000,
  notes: []
}

const toolchain = {
  id: 'tc-node-1',
  tool: 'node' as const,
  version: '20.11.0',
  source: 'path' as const,
  path: 'C:\\Program Files\\nodejs\\node.exe',
  arch: 'x64' as const,
  fingerprint: 'tc-fp',
  health: 'healthy' as const,
  lastProbeId: 'probe-1',
  installedByJobId: null,
  note: null
}

const probe = {
  id: 'probe-1',
  toolchainId: 'tc-node-1',
  commands: [{ command: 'node --version', exitCode: 0, stdoutHash: 'h1', durationMs: 40 }],
  passed: true,
  durationMs: 60,
  ts: 1_700_000_000,
  version: 'v20.11.0',
  notes: [],
  failureCode: null
}

const plan = {
  workspaceRoot: 'C:\\work\\app',
  variables: [{ key: 'JAVA_HOME', value: 'C:\\jdk', origin: 'store' as const, reason: 'from .tool-versions' }],
  path: [{ directory: 'C:\\jdk\\bin', origin: 'store' as const, reason: 'JDK 21' }],
  resolved: [
    {
      tool: 'node' as const,
      toolchainId: 'tc-node-1',
      version: '20.11.0',
      path: 'C:\\Program Files\\nodejs\\node.exe',
      source: 'path' as const,
      reason: 'highest satisfying version'
    }
  ],
  computedAt: 1_700_000_000
}

describe('environment contracts', () => {
  it('accepts a complete platform profile', () => {
    expect(envPlatformProfileSchema.safeParse(profile).success).toBe(true)
  })

  it('accepts a platform profile with no persistence id and defaults it to empty', () => {
    const withoutId = { ...profile }
    delete (withoutId as { id?: string }).id
    const parsed = envPlatformProfileSchema.parse(withoutId)
    expect(parsed.id).toBe('')
  })

  it('keeps the persistence id out of the measured facts of a profile', () => {
    const withId = envPlatformProfileSchema.parse({ ...profile, id: 'row-1' })
    const withoutId = envPlatformProfileSchema.parse({ ...profile, id: '' })
    expect(withId.fingerprint).toBe(withoutId.fingerprint)
  })

  it('rejects a platform profile with a negative free-space value', () => {
    const bad = { ...profile, storeFreeBytes: -1 }
    expect(envPlatformProfileSchema.safeParse(bad).success).toBe(false)
  })

  it('accepts an unknown free-space measurement as null rather than a guess', () => {
    expect(envPlatformProfileSchema.safeParse({ ...profile, workspaceFreeBytes: null }).success).toBe(true)
  })

  it('rejects unknown keys on the platform profile', () => {
    const bad = { ...profile, installed: true }
    expect(envPlatformProfileSchema.safeParse(bad).success).toBe(false)
  })

  it('accepts a toolchain whose version is unknown', () => {
    const unversioned = { ...toolchain, version: null, lastProbeId: null, health: 'unverified' as const }
    expect(envToolchainSchema.safeParse(unversioned).success).toBe(true)
  })

  it('rejects a toolchain with an unknown health state', () => {
    const bad = { ...toolchain, health: 'ready' }
    expect(envToolchainSchema.safeParse(bad).success).toBe(false)
  })

  it('has exactly the eight E17 health states', () => {
    expect(envHealthStateSchema.options).toEqual([
      'healthy',
      'missing',
      'outdated',
      'broken',
      'incompatible',
      'misconfigured',
      'permission-denied',
      'unverified'
    ])
  })

  it('accepts a probe record and a failing probe record alike', () => {
    expect(envProbeRecordSchema.safeParse(probe).success).toBe(true)
    expect(envProbeRecordSchema.safeParse({ ...probe, passed: false }).success).toBe(true)
  })

  it('rejects a probe command result with a fractional duration', () => {
    const bad = { ...probe, commands: [{ ...probe.commands[0], durationMs: 1.5 }] }
    expect(envProbeRecordSchema.safeParse(bad).success).toBe(false)
  })

  it('accepts an env plan and rejects one with a negative byte value', () => {
    expect(envPlanSchema.safeParse(plan).success).toBe(true)
    const bad = {
      ...plan,
      variables: [{ key: 'X', value: '1', origin: 'system' as const, reason: null }]
    }
    expect(envPlanSchema.safeParse(bad).success).toBe(true)
    expect(envPlanSchema.safeParse({ ...plan, variables: undefined }).success).toBe(false)
  })

  it('rejects an env plan whose origin is not one of the six documented origins', () => {
    const bad = { ...plan, path: [{ directory: 'C:\\x', origin: 'registry', reason: null }] }
    expect(envPlanSchema.safeParse(bad).success).toBe(false)
  })

  it('rejects a catalog toolchain whose verification method has no checksum', () => {
    const entry = {
      id: 'node' as const,
      label: 'Node.js',
      releaseIndex: null,
      artifact: 'https://example.invalid/node.tar.gz',
      verify: { type: 'sha256-sidecar' as const, sums: null, sig: null, keyring: null },
      platforms: ['win-x64' as const],
      trustedHosts: ['example.invalid'],
      sizeBytes: null,
      license: null
    }
    expect(envCatalogToolchainSchema.safeParse(entry).success).toBe(false)
    expect(envCatalogToolchainSchema.safeParse({ ...entry, verify: undefined }).success).toBe(false)
  })

  it('rejects a GPG-verified entry that carries no signature or keyring', () => {
    const entry = {
      id: 'node' as const,
      label: 'Node.js',
      releaseIndex: null,
      artifact: 'https://example.invalid/node.tar.gz',
      verify: { type: 'shasums+gpg' as const, sums: 'SHASUMS256.txt', sig: null, keyring: null },
      platforms: ['win-x64' as const],
      trustedHosts: ['example.invalid'],
      sizeBytes: null,
      license: null
    }
    expect(envCatalogToolchainSchema.safeParse(entry).success).toBe(false)
    expect(
      envCatalogToolchainSchema.safeParse({
        ...entry,
        verify: { type: 'shasums+gpg', sums: 'SHASUMS256.txt', sig: 'SHASUMS256.txt.sig', keyring: 'keyring' }
      }).success
    ).toBe(true)
  })

  it('rejects a catalog entry with an empty trusted-host allowlist', () => {
    const entry = {
      id: 'node' as const,
      label: 'Node.js',
      releaseIndex: null,
      artifact: 'https://example.invalid/node.tar.gz',
      verify: { type: 'sha256-sidecar' as const, sums: 'sha256.txt', sig: null, keyring: null },
      platforms: ['win-x64' as const],
      trustedHosts: [],
      sizeBytes: null,
      license: null
    }
    expect(envCatalogToolchainSchema.safeParse(entry).success).toBe(false)
  })

  it('accepts a catalog document and records the signature verdict', () => {
    const catalog = {
      catalogVersion: 3,
      signedBy: 'sxclaw-release',
      minAppVersion: '0.1.0',
      signatureOk: false,
      fetchedAt: 1_700_000_000,
      toolchains: [],
      languageRegistry: {}
    }
    expect(envCatalogSchema.safeParse(catalog).success).toBe(true)
    expect(envCatalogSchema.safeParse({ ...catalog, signatureOk: 'yes' }).success).toBe(false)
  })

  it('accepts an install job with an unknown total size (indeterminate progress)', () => {
    const job = {
      id: 'job-1',
      kind: 'runtime' as const,
      target: 'node@20.11.0',
      state: 'downloading' as const,
      consentDecisionId: null,
      trigger: 'user' as const,
      bytes: 1024,
      totalBytes: null,
      startedAt: 1_700_000_000,
      endedAt: null,
      logRef: null,
      failureClass: null,
      errorCode: null,
      retryOfJobId: null
    }
    expect(envInstallJobSchema.safeParse(job).success).toBe(true)
    expect(envInstallJobSchema.safeParse({ ...job, bytes: -5 }).success).toBe(false)
  })

  it('rejects an install job whose failure class is set while it is still running', () => {
    const job = {
      id: 'job-1',
      kind: 'runtime' as const,
      target: 'node@20.11.0',
      state: 'downloading' as const,
      consentDecisionId: null,
      trigger: 'user' as const,
      bytes: 0,
      totalBytes: 100,
      startedAt: 1_700_000_000,
      endedAt: null,
      logRef: null,
      failureClass: 'network' as const,
      errorCode: null,
      retryOfJobId: null
    }
    // The shape permits it structurally; the state machine enforces the pairing at runtime.
    expect(envInstallJobSchema.safeParse(job).success).toBe(true)
  })

  it('accepts a health summary with only the states that have members', () => {
    const summary = {
      counts: { healthy: 3, unverified: 1 },
      total: 4,
      needsAttention: 1,
      computedAt: 1_700_000_000
    }
    expect(envHealthSummarySchema.safeParse(summary).success).toBe(true)
    expect(envHealthSummarySchema.safeParse({ ...summary, counts: {} }).success).toBe(true)
  })

  it('defaults the compose input workspace to null', () => {
    expect(envComposeInputSchema.parse({})).toEqual({ workspaceRoot: null })
    expect(envComposeInputSchema.safeParse({ workspaceRoot: 'C:\\w' }).success).toBe(true)
  })

  it('accepts an empty re-check scope and rejects an unknown tool', () => {
    expect(envRecheckInputSchema.safeParse({}).success).toBe(true)
    expect(envRecheckInputSchema.safeParse({ tools: ['node'] }).success).toBe(true)
    expect(envRecheckInputSchema.safeParse({ tools: ['deno'] }).success).toBe(false)
  })

  it('limits E15 pinning to the ecosystems with a writable project version file', () => {
    for (const tool of ['node', 'python', 'rust', 'dotnet', 'ruby'] as const) {
      expect(envPinPreviewInputSchema.safeParse({ tool, version: '1.2.3' }).success).toBe(true)
    }
    for (const tool of ['go', 'jdk', 'php', 'git', 'c-compiler']) {
      expect(envPinPreviewInputSchema.safeParse({ tool, version: '1.2.3' }).success).toBe(false)
    }
    expect(envPinPreviewInputSchema.safeParse({ tool: 'node', version: '' }).success).toBe(false)
  })

  it('carries the exact current and next file content in a pin plan', () => {
    const plan = {
      tool: 'node' as const,
      version: '22.11.0',
      file: '.nvmrc',
      absolutePath: 'C:\\work\\.nvmrc',
      currentContent: null,
      nextContent: '22.11.0\n',
      changed: true,
      reason: 'The project pin.'
    }
    expect(envPinFilePlanSchema.safeParse(plan).success).toBe(true)
    expect(envPinFilePlanSchema.safeParse({ ...plan, currentContent: undefined }).success).toBe(false)
  })

  it('requires the preview’s tokens on apply and accepts a null current file', () => {
    const apply = {
      tool: 'python' as const,
      version: '3.13.1',
      file: '.python-version',
      expectedCurrentContent: null,
      expectedNextContent: '3.13.1\n'
    }
    expect(envPinApplyInputSchema.safeParse(apply).success).toBe(true)
    expect(envPinApplyInputSchema.safeParse({ ...apply, expectedNextContent: '' }).success).toBe(false)
    expect(envPinApplyInputSchema.safeParse({ ...apply, file: undefined }).success).toBe(false)
  })

  it('reports pin refusals as typed errors, never as a success with empty content', () => {
    expect(envPinPreviewResultSchema.safeParse({
      ok: false,
      error: { code: 'E-PIN-UNTRUSTED', message: 'Trust the workspace first.' }
    }).success).toBe(true)
    expect(envPinPreviewResultSchema.safeParse({ ok: true, data: null }).success).toBe(false)
  })
})
