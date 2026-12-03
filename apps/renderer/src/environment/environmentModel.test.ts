import { describe, expect, it } from 'vitest'
import type {
  EnvHealthSummary,
  EnvPlan,
  EnvPlatformProfile,
  EnvProjectRequirement,
  EnvToolchain
} from '@openassist/shared-contracts'
import { en } from '../locales/en'
import { hi } from '../locales/hi'
import { formatBytes } from '../components/format-bytes'
import {
  dependencyInstallable,
  dependencyInstallTask,
  dependencySafeInstallable,
  ATTENTION_STATES,
  HEALTH_META,
  chipReason,
  chipText,
  dependencyName,
  dependencyState,
  dependencyTone,
  healthLabel,
  healthMeta,
  healthSummaryLine,
  isPinnableTool,
  planPathRows,
  planVariableRows,
  platformFacts,
  projectTools,
  requirementRows,
  runtimeChips,
  shellExport,
  toolchainRows,
  unresolvedProjectTools
} from './environmentModel'

const toolchain = (
  over: Partial<EnvToolchain> & Pick<EnvToolchain, 'id' | 'tool'>
): EnvToolchain => ({
  version: '1.0.0',
  source: 'path',
  path: `/usr/bin/${over.tool}`,
  arch: null,
  fingerprint: null,
  health: 'healthy',
  lastProbeId: 'probe-1',
  installedByJobId: null,
  note: null,
  ...over
})

const plan = (over: Partial<EnvPlan> = {}): EnvPlan => ({
  workspaceRoot: '/work/app',
  variables: [],
  path: [],
  resolved: [],
  computedAt: 1_700_000_000_000,
  ...over
})

const requirement = (
  ecosystem: string,
  over: Partial<EnvProjectRequirement> = {}
): EnvProjectRequirement => ({
  id: `${ecosystem}-1`,
  workspaceId: 'work',
  root: '/work/app',
  ecosystem,
  runtimeConstraint: null,
  constraintSource: null,
  pkgManager: null,
  depsState: null,
  analyzedAt: 1_700_000_000_000,
  ...over
})

const profile = (over: Partial<EnvPlatformProfile> = {}): EnvPlatformProfile => ({
  id: '',
  os: 'linux',
  osVersion: '6.8',
  arch: 'x64',
  emulated: false,
  libc: 'glibc',
  storeFreeBytes: null,
  workspaceFreeBytes: 1_024,
  totalMemoryBytes: 0,
  availableMemoryBytes: 0,
  shells: [],
  proxy: {},
  caSource: null,
  adminCapable: false,
  fingerprint: 'fp',
  probedAt: 1_700_000_000_000,
  notes: [],
  ...over
})

const summary = (counts: EnvHealthSummary['counts'], total = 3, needsAttention = 1): EnvHealthSummary => ({
  counts,
  total,
  needsAttention,
  computedAt: 1
})

describe('E17 health vocabulary', () => {
  it('has exactly the eight canonical states and no invented "ready"', () => {
    expect(Object.keys(HEALTH_META).sort()).toEqual([
      'broken',
      'healthy',
      'incompatible',
      'misconfigured',
      'missing',
      'outdated',
      'permission-denied',
      'unverified'
    ])
    expect(Object.keys(HEALTH_META).map((key) => key.toLowerCase())).not.toContain('ready')
    expect(Object.keys(HEALTH_META).map((key) => key.toLowerCase())).not.toContain('installed')
  })

  it('resolves every health word in both locales (no missing key, no raw token)', () => {
    for (const state of Object.keys(HEALTH_META) as Array<keyof typeof HEALTH_META>) {
      const key = HEALTH_META[state].key
      expect(en[key].length).toBeGreaterThan(0)
      expect(hi[key].length).toBeGreaterThan(0)
      expect(healthLabel(state, en)).toBe(en[key])
      expect(healthLabel(state, hi)).toBe(hi[key])
    }
    // Shape + word, never colour alone.
    for (const state of Object.keys(HEALTH_META) as Array<keyof typeof HEALTH_META>) {
      expect(HEALTH_META[state].glyph.length).toBeGreaterThan(0)
      expect(HEALTH_META[state].tone.length).toBeGreaterThan(0)
    }
  })

  it('says nothing has been checked instead of rendering a passing zero', () => {
    expect(healthSummaryLine(summary({}, 0, 0), en)).toBe(en.envHealthNone)
    expect(healthSummaryLine(summary({ healthy: 2, missing: 1 }, 3, 1), en)).toBe('2 healthy · 1 need attention')
    expect(healthSummaryLine(summary({ healthy: 0 }, 1, 0), hi)).toContain('0 ठीक')
  })

  it('treats exactly the six non-healthy, non-unverified states as attention', () => {
    expect([...ATTENTION_STATES].sort()).toEqual([
      'broken',
      'incompatible',
      'misconfigured',
      'missing',
      'outdated',
      'permission-denied'
    ])
    expect(ATTENTION_STATES).not.toContain('healthy')
    expect(ATTENTION_STATES).not.toContain('unverified')
  })
})

describe('E15 project chips', () => {
  it('dedupes the project tools and keeps a stable runtime order', () => {
    const requirements = [
      requirement('python'),
      requirement('node'),
      requirement('npm'),
      requirement('golang'),
      requirement('unknown-ecosystem')
    ]
    expect(projectTools(requirements)).toEqual(['node', 'python', 'go'])
    expect(projectTools([])).toEqual([])
  })

  it('shows no chip when no manifest asks for a runtime', () => {
    const chips = runtimeChips(plan(), [], [], 2)
    expect(chips).toEqual({ visible: [], overflow: 0, total: 0 })
  })

  it('caps the strip, counts the overflow, and puts attention first', () => {
    const requirements = [requirement('node'), requirement('python'), requirement('go')]
    const toolchains = [
      toolchain({ id: 'node-1', tool: 'node', version: '20.11.0' }),
      toolchain({ id: 'python-1', tool: 'python', health: 'broken' }),
      toolchain({ id: 'go-1', tool: 'go', health: 'unverified' })
    ]
    const composed = plan({
      resolved: [
        { tool: 'node', toolchainId: 'node-1', version: '20.11.0', path: '/usr/bin/node', source: 'path', reason: 'from PATH' }
      ]
    })
    const chips = runtimeChips(composed, requirements, toolchains, 2)
    expect(chips.total).toBe(3)
    expect(chips.overflow).toBe(1)
    expect(chips.visible.map((chip) => chip.tool)).toEqual(['python', 'go'])
    expect(chips.visible[0]?.health).toBe('broken')
    expect(chipText(chips.visible[0]!, en)).toBe('Python — Broken')
  })

  it('uses the resolved runtime version and venv source, and the real reason', () => {
    const composed = plan({
      resolved: [
        {
          tool: 'python',
          toolchainId: 'venv-python',
          version: '3.12.4',
          path: '/work/app/.venv/bin/python',
          source: 'venv',
          reason: 'from .venv'
        }
      ]
    })
    const chips = runtimeChips(composed, [requirement('python')], [toolchain({ id: 'venv-python', tool: 'python' })], 2)
    expect(chips.visible).toHaveLength(1)
    expect(chipText(chips.visible[0]!, en)).toBe('Python 3.12.4 (Virtual environment)')
    expect(chipReason(chips.visible[0]!, en)).toBe('from .venv')
  })

  it('says Missing only when there is no candidate at all', () => {
    const chips = runtimeChips(plan(), [requirement('python')], [], 2)
    expect(chips.visible[0]?.health).toBe('missing')
    expect(chips.visible[0]?.resolved).toBeNull()
    expect(chipReason(chips.visible[0]!, en)).toBe(en.envChipMissingReason)
  })

  it('reports the best real state of an unresolved candidate instead of guessing Missing', () => {
    const toolchains = [
      toolchain({ id: 'py-broken', tool: 'python', health: 'broken' }),
      toolchain({ id: 'py-unverified', tool: 'python', health: 'unverified' })
    ]
    const chips = runtimeChips(plan(), [requirement('python')], toolchains, 2)
    expect(chips.visible[0]?.health).toBe('broken')
    expect(chips.visible[0]?.resolved).toBeNull()
  })

  it('lists exactly the project tools the plan did not resolve', () => {
    const composed = plan({
      resolved: [
        { tool: 'node', toolchainId: 'node-1', version: '20', path: '/node', source: 'path', reason: 'PATH' }
      ]
    })
    expect(unresolvedProjectTools(composed, [requirement('node'), requirement('python')])).toEqual(['python'])
  })
})

describe('E16 runtimes table', () => {
  it('keeps duplicate installs, sorts by tool then health, and marks the resolved one', () => {
    const toolchains = [
      toolchain({ id: 'py-unverified', tool: 'python', health: 'unverified', path: '/b/python' }),
      toolchain({ id: 'node-broken', tool: 'node', health: 'broken', path: '/c/node' }),
      toolchain({ id: 'node-healthy', tool: 'node', health: 'healthy', path: '/a/node' })
    ]
    const composed = plan({
      resolved: [
        { tool: 'node', toolchainId: 'node-healthy', version: '20', path: '/a/node', source: 'path', reason: 'PATH' }
      ]
    })
    const rows = toolchainRows(toolchains, composed)
    expect(rows.map((row) => row.toolchain.id)).toEqual(['node-healthy', 'node-broken', 'py-unverified'])
    expect(rows.map((row) => row.usedByProject)).toEqual([true, false, false])
  })

  it('does not label any row as used when there is no composed plan', () => {
    const rows = toolchainRows([toolchain({ id: 'g', tool: 'git' })], null)
    expect(rows[0]?.usedByProject).toBe(false)
  })

  it('numbers PATH entries from one in the composer order', () => {
    const rows = planPathRows(
      plan({
        path: [
          { directory: '/work/app/.venv/bin', origin: 'venv', reason: null },
          { directory: '/usr/bin', origin: 'inherited', reason: null }
        ]
      })
    )
    expect(rows.map((row) => [row.position, row.directory])).toEqual([
      [1, '/work/app/.venv/bin'],
      [2, '/usr/bin']
    ])
  })
})

describe('E11 effective environment', () => {
  it('filters a sensitive assignment even if the composer ever emitted one', () => {
    const rows = planVariableRows(
      plan({
        variables: [
          { key: 'FOO', value: 'bar', origin: 'project', reason: 'from .env' },
          { key: 'OPENAI_API_KEY', value: 'sk-secret', origin: 'project', reason: null }
        ]
      })
    )
    expect(rows.map((row) => row.key)).toEqual(['FOO'])
  })

  it('exports the composed PATH in order and never a secret or a PATH override', () => {
    const composed = plan({
      path: [
        { directory: '/work/app/.venv/bin', origin: 'venv', reason: null },
        { directory: '/usr/bin', origin: 'inherited', reason: null }
      ],
      variables: [
        { key: 'FOO', value: "a'b", origin: 'project', reason: null },
        { key: 'PATH', value: '/evil', origin: 'project', reason: null },
        { key: 'OPENAI_API_KEY', value: 'sk-secret', origin: 'project', reason: null }
      ]
    })
    const posix = shellExport(composed, 'linux')
    expect(posix).toBe(
      "export FOO='a'\\''b'\nexport PATH='/work/app/.venv/bin:/usr/bin'"
    )
    expect(posix).not.toContain('sk-secret')
    expect(posix).not.toContain('/evil')
  })

  it('quotes PowerShell with doubled single quotes and a semicolon PATH', () => {
    const composed = plan({
      path: [{ directory: 'C:\\work\\.venv\\Scripts', origin: 'venv', reason: null }],
      variables: [{ key: 'FOO', value: "a'b", origin: 'project', reason: null }]
    })
    const win = shellExport(composed, 'win32')
    expect(win).toBe("$env:FOO = 'a''b'\n$env:PATH = 'C:\\work\\.venv\\Scripts'")
  })
})

describe('E5.1 platform facts', () => {
  it('says "Not measured" for a failed measurement and never substitutes zero', () => {
    const facts = platformFacts(profile(), en, formatBytes)
    const disk = facts.find((fact) => fact.id === 'disk')
    expect(disk?.value).toContain('Not measured')
    expect(disk?.value).toContain('1.0 KB')
    const memory = facts.find((fact) => fact.id === 'memory')
    // 0 bytes IS a measurement; the null disk reading above is the unknown case.
    expect(memory?.value).toContain('0 B')
    expect(facts.find((fact) => fact.id === 'proxy')?.value).toBe('None')
    expect(facts.find((fact) => fact.id === 'admin')?.value).toBe('No')
  })

  it('marks emulation on the architecture row and lists only available shells', () => {
    const facts = platformFacts(
      profile({
        arch: 'x64',
        emulated: true,
        shells: [
          { id: 'bash', label: 'bash', executable: '/bin/bash', available: true, note: null },
          { id: 'zsh', label: 'zsh', executable: '/bin/zsh', available: false, note: 'not installed' }
        ]
      }),
      en,
      (bytes) => `${bytes} B`
    )
    expect(facts.find((fact) => fact.id === 'arch')?.value).toBe('x64 (emulated)')
    expect(facts.find((fact) => fact.id === 'shells')?.value).toBe('bash')
  })

  it('returns no rows before a profile has been measured', () => {
    expect(platformFacts(null, en, (bytes) => `${bytes} B`)).toEqual([])
  })
})

describe('E7 requirements table', () => {
  it('keeps the file/line source and sorts by runtime order', () => {
    const rows = requirementRows([
      requirement('python', { id: 'py', runtimeConstraint: '>=3.12', constraintSource: 'pyproject.toml:14', pkgManager: 'uv' }),
      requirement('node', { id: 'node', runtimeConstraint: '20.11.x', constraintSource: '.nvmrc', pkgManager: 'npm' })
    ])
    expect(rows.map((row) => row.id)).toEqual(['node', 'py'])
    expect(rows[0]?.source).toBe('.nvmrc')
    expect(rows[1]?.source).toBe('pyproject.toml:14')
  })

  it('keeps an unknown ecosystem visible instead of dropping it', () => {
    const rows = requirementRows([requirement('deno')])
    expect(rows[0]?.tool).toBeNull()
    expect(rows[0]?.ecosystem).toBe('deno')
  })

  it('maps C/C++ to the canonical compiler tool instead of a blank row', () => {
    const rows = requirementRows([requirement('cpp', { runtimeConstraint: 'c++20' })])
    expect(rows[0]?.tool).toBe('c-compiler')
    expect(rows[0]?.constraint).toBe('c++20')
  })

  it('projects dependency state from the real analyzer fields, never from a guess', () => {
    expect(dependencyState(null)).toBe('unknown')
    expect(dependencyState({ installed: false, missing: [], stale: false, lockfile: 'package-lock.json', manifest: 'package.json' })).toBe('missing')
    expect(dependencyState({ installed: true, missing: [], stale: true, lockfile: 'package-lock.json', manifest: 'package.json' })).toBe('stale')
    expect(dependencyState({ installed: true, missing: ['left-pad'], stale: false, lockfile: 'pnpm-lock.yaml', manifest: 'package.json' })).toBe('stale')
    expect(dependencyState({ installed: true, missing: [], stale: false, lockfile: null, manifest: 'package.json' })).toBe('installed')

    expect(dependencyTone('installed')).toBe('success')
    expect(dependencyTone('missing')).toBe('danger')
    expect(dependencyTone('stale')).toBe('warning')
    expect(dependencyTone('unknown')).toBe('muted')
    for (const state of ['installed', 'missing', 'stale', 'unknown'] as const) {
      expect(dependencyName(state, en)).toBe(en[`envDeps${state[0]?.toUpperCase()}${state.slice(1)}` as keyof typeof en])
    }
  })

  it('passes dependency state and the sub-project root through requirement rows', () => {
    const deps = { installed: true, missing: [], stale: false, lockfile: 'package-lock.json', manifest: 'package.json' }
    const [row] = requirementRows([
      requirement('node', { root: '/work/app/packages/api', depsState: deps })
    ])
    expect(row?.deps).toEqual(deps)
    expect(row?.projectRoot).toBe('/work/app/packages/api')
  })

  it('maps every canonical health tone through healthMeta', () => {
    for (const state of Object.keys(HEALTH_META) as Array<keyof typeof HEALTH_META>) {
      expect(healthMeta(state)).toBe(HEALTH_META[state])
    }
  })

  it('offers pinning only for the ecosystems with a writable version file', () => {
    for (const tool of ['node', 'python', 'rust', 'dotnet', 'ruby'] as const) {
      expect(isPinnableTool(tool)).toBe(true)
    }
    for (const tool of ['go', 'jdk', 'php', 'git', 'c-compiler'] as const) {
      expect(isPinnableTool(tool)).toBe(false)
    }
  })
})


describe('dependencyInstallTask (which real task an installable row runs)', () => {
  it('routes node and python rows to their own detected tasks', () => {
    expect(dependencyInstallTask('node', 'missing')).toBe('deps:install')
    expect(dependencyInstallTask('node', 'stale')).toBe('deps:install')
    expect(dependencyInstallTask('node', 'missing', true)).toBe('deps:install-safe')
    // A python row without a venv creates one; with a venv it installs requirements
    // THROUGH that venv (never into the system Python).
    expect(dependencyInstallTask('python', 'missing')).toBe('deps:venv')
    expect(dependencyInstallTask('python', 'stale')).toBe('deps:install-python')
    // E10: the Python lower-execution variant is wheel-only (pip refuses sdists).
    expect(dependencyInstallTask('python', 'stale', true)).toBe('deps:install-python-wheels')
    expect(dependencyInstallTask('node', 'installed')).toBeNull()
    expect(dependencyInstallTask('go', 'missing')).toBeNull()
  })
})

describe('dependencySafeInstallable (E10 script-skip availability)', () => {
  it('offers the skip-scripts variant for npm/pnpm/yarn only, never bun', () => {
    expect(dependencySafeInstallable('node', 'missing', 'npm')).toBe(true)
    expect(dependencySafeInstallable('node', 'stale', 'pnpm')).toBe(true)
    // bun governs scripts by dependency trust; the flag would be a dead control.
    expect(dependencySafeInstallable('node', 'missing', 'bun')).toBe(false)
    expect(dependencySafeInstallable('node', 'missing', null)).toBe(false)
    expect(dependencySafeInstallable('node', 'installed', 'npm')).toBe(false)
    expect(dependencySafeInstallable('python', 'missing', 'pip')).toBe(false)
    // E10: wheels-only exists once requirements install into an existing venv.
    expect(dependencySafeInstallable('python', 'stale', 'pip')).toBe(true)
    expect(dependencySafeInstallable('python', 'installed', 'pip')).toBe(false)
  })
})

describe('dependencyInstallable (E9.1 Install action availability)', () => {
  it('is offered only for node rows whose dependencies are actually missing or stale', () => {
    expect(dependencyInstallable('node', 'missing')).toBe(true)
    expect(dependencyInstallable('node', 'stale')).toBe(true)
    // An "Install" button next to "installed" would be a dead control (P1).
    expect(dependencyInstallable('node', 'installed')).toBe(false)
    expect(dependencyInstallable('node', 'unknown')).toBe(false)
    // E9.2: python rows ARE actionable now (venv creation / requirements install);
    // ecosystems without a detected install task stay actionless.
    expect(dependencyInstallable('python', 'missing')).toBe(true)
    expect(dependencyInstallable('python', 'stale')).toBe(true)
    expect(dependencyInstallable('python', 'installed')).toBe(false)
    expect(dependencyInstallable('go', 'missing')).toBe(false)
  })
})
