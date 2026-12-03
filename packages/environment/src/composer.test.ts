/**
 * Env Composer tests (arreui E11, and the "main rule" of E2).
 *
 * The composer is the one place that decides what a child process sees, so these tests
 * are written around the properties the PRD states, not around the implementation:
 *
 *   - the PATH order is project dirs, then toolchain bins, then the inherited PATH
 *   - every variable and every PATH directory carries an origin and a reason
 *   - an UNPROBED toolchain never reaches a child's PATH (ER1)
 *   - the composer does not mutate the caller's environment (ER4: the global PATH is
 *     never edited; the store reaches a process by per-process injection only)
 *   - a tool with no probed candidate is reported as unresolved, never faked
 *   - the same input always produces the same plan, so terminal/run/LSP/DAP/agent/Git
 *     can be checked against one record (E2's acceptance)
 */

import { describe, expect, it } from 'vitest'
import {
  composeEnvironment,
  compareVersionToConstraint,
  planAsShellExports,
  type ComposerRequirement,
  type ComposerToolchain
} from './composer'

const requirement = (overrides: Partial<ComposerRequirement> = {}): ComposerRequirement => ({
  ecosystem: 'node',
  runtimeConstraint: null,
  constraintSource: null,
  ...overrides
})

const toolchain = (overrides: Partial<ComposerToolchain> = {}): ComposerToolchain => ({
  tool: 'node',
  id: 'tc-node-store',
  version: '22.11.0',
  path: 'C:/store/node/22.11.0/node.exe',
  source: 'store',
  probed: true,
  ...overrides
})

const baseEnv = (overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
  PATH: 'C:/Windows;C:/Windows/System32',
  HOME: 'C:/Users/dev',
  TEMP: 'C:/Temp',
  ...overrides
})

describe('Env Composer — PATH order (E11)', () => {
  it('puts the project bin dirs first, the toolchain bins next and the inherited PATH last', () => {
    const composed = composeEnvironment({
      platformProfile: null,
      requirements: [requirement({ projectBinDirs: ['C:/work/api/node_modules/.bin'] })],
      toolchains: [toolchain()],
      workspaceRoot: 'C:/work/api',
      baseEnv: baseEnv(),
      now: 1_700_000_000_000,
      pathSeparator: ';'
    })

    expect(composed.path.split(';')).toEqual([
      'C:/work/api/node_modules/.bin',
      'C:/store/node/22.11.0',
      'C:/Windows',
      'C:/Windows/System32'
    ])
  })

  it('labels every PATH directory with an origin and a reason', () => {
    const composed = composeEnvironment({
      platformProfile: null,
      requirements: [requirement({ projectBinDirs: ['C:/work/api/node_modules/.bin'] })],
      toolchains: [toolchain()],
      workspaceRoot: 'C:/work/api',
      baseEnv: baseEnv(),
      now: 1_700_000_000_000,
      pathSeparator: ';'
    })

    const project = composed.plan.path.find((entry) => entry.directory === 'C:/work/api/node_modules/.bin')
    expect(project?.origin).toBe('project')
    expect(project?.reason).toContain('Project directory')

    const store = composed.plan.path.find((entry) => entry.directory === 'C:/store/node/22.11.0')
    expect(store?.origin).toBe('store')

    const inherited = composed.plan.path.find((entry) => entry.directory === 'C:/Windows')
    expect(inherited?.origin).toBe('inherited')
    expect(inherited?.reason).toContain('PATH')
  })

  it('never repeats a directory that appears twice', () => {
    const composed = composeEnvironment({
      platformProfile: null,
      requirements: [],
      toolchains: [toolchain({ path: 'C:/Windows/node.exe' })],
      workspaceRoot: null,
      baseEnv: baseEnv({ PATH: 'C:/Windows;C:/Windows/System32' }),
      now: 1,
      pathSeparator: ';'
    })

    const directories = composed.plan.path.map((entry) => entry.directory)
    expect(new Set(directories).size).toBe(directories.length)
  })
})

describe('Env Composer — ER1 (only probed toolchains reach a child)', () => {
  it('ignores an unprobed candidate entirely', () => {
    const composed = composeEnvironment({
      platformProfile: null,
      requirements: [],
      toolchains: [toolchain({ probed: false, path: 'C:/unprobed/node.exe' })],
      workspaceRoot: null,
      baseEnv: baseEnv(),
      now: 1,
      pathSeparator: ';'
    })

    expect(composed.plan.path.some((entry) => entry.directory.includes('unprobed'))).toBe(false)
    expect(composed.resolved).toHaveLength(0)
    expect(composed.unresolved.map((entry) => entry.tool)).toContain('node')
  })

  it('reports a tool with no probed candidate as unresolved, never as a fabricated path', () => {
    const composed = composeEnvironment({
      platformProfile: null,
      requirements: [requirement({ ecosystem: 'python', runtimeConstraint: '>=3.12' })],
      toolchains: [],
      workspaceRoot: null,
      baseEnv: baseEnv(),
      now: 1,
      pathSeparator: ';'
    })

    expect(composed.resolved).toHaveLength(0)
    expect(composed.unresolved).toHaveLength(1)
    expect(composed.unresolved[0]?.tool).toBe('python')
    expect(composed.unresolved[0]?.reason).toContain('>=3.12')
  })
})

describe('Env Composer — ER4 (no global mutation)', () => {
  it('does not change the environment it was given', () => {
    const env = baseEnv()
    const before = { ...env }

    composeEnvironment({
      platformProfile: null,
      requirements: [],
      toolchains: [toolchain()],
      workspaceRoot: null,
      baseEnv: env,
      now: 1,
      pathSeparator: ';'
    })

    expect(env).toEqual(before)
  })

  it('injects the store bin into the child environment only', () => {
    const env = baseEnv()
    const composed = composeEnvironment({
      platformProfile: null,
      requirements: [],
      toolchains: [toolchain()],
      workspaceRoot: null,
      baseEnv: env,
      now: 1,
      pathSeparator: ';'
    })

    expect(composed.env.PATH).toBe(composed.path)
    expect(composed.env.PATH).toContain('C:/store/node/22.11.0')
    // The parent's PATH is untouched — the store reached the child by injection.
    expect(env.PATH).toBe('C:/Windows;C:/Windows/System32')
  })

  it('never carries a provider credential into the child environment', () => {
    const composed = composeEnvironment({
      platformProfile: null,
      requirements: [],
      toolchains: [],
      workspaceRoot: null,
      baseEnv: baseEnv({ OPENAI_API_KEY: 'sk-secret', ANTHROPIC_API_KEY: 'sk-secret', GITHUB_TOKEN: 'gh' }),
      now: 1,
      pathSeparator: ';'
    })

    expect(composed.env.OPENAI_API_KEY).toBeUndefined()
    expect(composed.env.ANTHROPIC_API_KEY).toBeUndefined()
    expect(composed.env.GITHUB_TOKEN).toBeUndefined()
    expect(composed.env.HOME).toBe('C:/Users/dev')
  })
})

describe('Env Composer — the resolved toolchain', () => {
  it('prefers a store candidate over a PATH candidate', () => {
    const composed = composeEnvironment({
      platformProfile: null,
      requirements: [],
      toolchains: [
        toolchain({ id: 'tc-path', source: 'path', path: 'C:/Program Files/nodejs/node.exe' }),
        toolchain({ id: 'tc-store', source: 'store', path: 'C:/store/node/22.11.0/node.exe' })
      ],
      workspaceRoot: null,
      baseEnv: baseEnv(),
      now: 1,
      pathSeparator: ';'
    })

    expect(composed.resolved[0]?.toolchainId).toBe('tc-store')
  })

  it('records why each tool resolved the way it did', () => {
    const composed = composeEnvironment({
      platformProfile: null,
      requirements: [requirement({ ecosystem: 'node', runtimeConstraint: '>=20', constraintSource: '.nvmrc:1' })],
      toolchains: [toolchain({ version: '22.11.0' })],
      workspaceRoot: null,
      baseEnv: baseEnv(),
      now: 1,
      pathSeparator: ';'
    })

    expect(composed.resolved[0]?.reason).toContain('>=20')
    expect(composed.plan.resolved[0]?.reason).toContain('>=20')
  })

  it('keeps an incompatible runtime unresolved instead of adding it to the child PATH', () => {
    const composed = composeEnvironment({
      platformProfile: null,
      requirements: [requirement({ ecosystem: 'node', runtimeConstraint: '>=24' })],
      toolchains: [toolchain({ version: '22.11.0' })],
      workspaceRoot: null,
      baseEnv: baseEnv(),
      now: 1,
      pathSeparator: ';'
    })

    expect(composed.resolved).toEqual([])
    expect(composed.unresolved[0]?.reason).toContain('No probed node satisfies >=24')
    expect(composed.env.PATH).not.toContain('C:/store/node/22.11.0')
  })
})

describe('Env Composer — the toolchain home variables (E11)', () => {
  it('sets JAVA_HOME, GOROOT and DOTNET_ROOT from the resolved toolchain', () => {
    const composed = composeEnvironment({
      platformProfile: null,
      requirements: [],
      toolchains: [
        toolchain({ tool: 'jdk', id: 'tc-jdk', path: 'C:/store/jdk/21/bin/java.exe', version: '21.0.1' }),
        toolchain({ tool: 'go', id: 'tc-go', path: 'C:/store/go/1.22.1/bin/go.exe', version: '1.22.1' }),
        toolchain({ tool: 'dotnet', id: 'tc-dotnet', path: 'C:/store/dotnet/8.0.100/dotnet.exe', version: '8.0.100' })
      ],
      workspaceRoot: null,
      baseEnv: baseEnv(),
      now: 1,
      pathSeparator: ';'
    })

    expect(composed.env.JAVA_HOME).toBe('C:/store/jdk/21')
    expect(composed.env.GOROOT).toBe('C:/store/go/1.22.1')
    expect(composed.env.DOTNET_ROOT).toBe('C:/store/dotnet/8.0.100')
  })

  it('sets GOTOOLCHAIN to the resolved Go version', () => {
    const composed = composeEnvironment({
      platformProfile: null,
      requirements: [],
      toolchains: [toolchain({ tool: 'go', id: 'tc-go', path: 'C:/store/go/1.22.1/bin/go.exe', version: '1.22.1' })],
      workspaceRoot: null,
      baseEnv: baseEnv(),
      now: 1,
      pathSeparator: ';'
    })

    expect(composed.env.GOTOOLCHAIN).toBe('go1.22.1')
  })

  it('sets VIRTUAL_ENV and puts the venv on the PATH before the toolchain bins', () => {
    const composed = composeEnvironment({
      platformProfile: null,
      requirements: [
        requirement({ ecosystem: 'python', venvPath: 'C:/work/api/.venv', projectBinDirs: [] })
      ],
      toolchains: [toolchain({ tool: 'python', id: 'tc-python', path: 'C:/store/python/3.12.10/python.exe', version: '3.12.10' })],
      workspaceRoot: 'C:/work/api',
      baseEnv: baseEnv(),
      now: 1,
      pathSeparator: ';'
    })

    expect(composed.env.VIRTUAL_ENV).toBe('C:/work/api/.venv')
    const directories = composed.plan.path.map((entry) => entry.directory)
    expect(directories.indexOf('C:/work/api/.venv/bin')).toBeLessThan(
      directories.indexOf('C:/store/python/3.12.10')
    )
  })

  it('does not invent a home variable when the tool did not resolve', () => {
    const composed = composeEnvironment({
      platformProfile: null,
      requirements: [],
      toolchains: [],
      workspaceRoot: null,
      baseEnv: baseEnv(),
      now: 1,
      pathSeparator: ';'
    })

    expect(composed.env.JAVA_HOME).toBeUndefined()
    expect(composed.env.GOROOT).toBeUndefined()
    expect(composed.env.DOTNET_ROOT).toBeUndefined()
    expect(composed.env.VIRTUAL_ENV).toBeUndefined()
  })
})

describe('Env Composer — determinism (E2 acceptance)', () => {
  it('produces the identical plan for the identical input', () => {
    const input = {
      platformProfile: null,
      requirements: [requirement({ runtimeConstraint: '>=20', projectBinDirs: ['C:/work/api/node_modules/.bin'] })],
      toolchains: [toolchain()],
      workspaceRoot: 'C:/work/api',
      baseEnv: baseEnv(),
      now: 1_700_000_000_000,
      pathSeparator: ';'
    }

    const first = composeEnvironment(input)
    const second = composeEnvironment(input)

    expect(second.plan).toEqual(first.plan)
    expect(second.env).toEqual(first.env)
  })

  it('gives every consumer the same plan, so terminal and runner agree', () => {
    const input = {
      platformProfile: null,
      requirements: [],
      toolchains: [toolchain()],
      workspaceRoot: 'C:/work/api',
      baseEnv: baseEnv(),
      now: 1,
      pathSeparator: ';'
    }

    // Two independent consumers of the same workspace — the terminal and the task
    // runner — must resolve the same Node.
    const terminal = composeEnvironment(input)
    const runner = composeEnvironment(input)

    expect(runner.plan.resolved).toEqual(terminal.plan.resolved)
    expect(runner.env.PATH).toBe(terminal.env.PATH)
  })
})

describe('Env Composer — the shell export (E11)', () => {
  it('produces the exact commands that reproduce the environment', () => {
    const composed = composeEnvironment({
      platformProfile: null,
      requirements: [],
      toolchains: [toolchain({ tool: 'jdk', id: 'tc-jdk', path: 'C:/store/jdk/21/bin/java.exe', version: '21.0.1' })],
      workspaceRoot: null,
      baseEnv: baseEnv(),
      now: 1,
      pathSeparator: ';'
    })

    const exports = planAsShellExports(composed.plan, { shell: 'posix', pathSeparator: ';' })
    expect(exports.some((line) => line.includes("JAVA_HOME='C:/store/jdk/21'"))).toBe(true)
    expect(exports.some((line) => line.startsWith('export PATH='))).toBe(true)
  })

  it('produces PowerShell commands on Windows', () => {
    const composed = composeEnvironment({
      platformProfile: null,
      requirements: [],
      toolchains: [toolchain({ tool: 'jdk', id: 'tc-jdk', path: 'C:/store/jdk/21/bin/java.exe', version: '21.0.1' })],
      workspaceRoot: null,
      baseEnv: baseEnv(),
      now: 1,
      pathSeparator: ';'
    })

    const exports = planAsShellExports(composed.plan, { shell: 'powershell', pathSeparator: ';' })
    expect(exports.some((line) => line.includes("$env:JAVA_HOME = 'C:/store/jdk/21'"))).toBe(true)
  })
})

describe('version constraint comparison', () => {
  it('honours the operators a manifest actually uses', () => {
    expect(compareVersionToConstraint('22.11.0', '>=20')).toBe('satisfied')
    expect(compareVersionToConstraint('18.0.0', '>=20')).toBe('violated')
    expect(compareVersionToConstraint('22.11.0', '22.11.x')).toBe('satisfied')
    expect(compareVersionToConstraint('22.12.0', '22.11.x')).toBe('violated')
    expect(compareVersionToConstraint('20.11.0', '^20.0.0')).toBe('satisfied')
    expect(compareVersionToConstraint('21.0.0', '^20.0.0')).toBe('violated')
    expect(compareVersionToConstraint('3.10.2', '~3.10.0')).toBe('satisfied')
    expect(compareVersionToConstraint('3.11.0', '~3.10.0')).toBe('violated')
    expect(compareVersionToConstraint('21.0.1', '21')).toBe('satisfied')
    expect(compareVersionToConstraint('24.22.1', '>=20 <23')).toBe('violated')
    expect(compareVersionToConstraint('22.11.0', '>=20 <23')).toBe('satisfied')
    expect(compareVersionToConstraint('3.15.2', '>=3.12,<3.15')).toBe('violated')
    expect(compareVersionToConstraint('24.22.1', '^22 || ^24')).toBe('satisfied')
    expect(compareVersionToConstraint('24.22.1', '>= 20')).toBe('satisfied')
  })

  it('reports a constraint it cannot understand as unknown, not as satisfied', () => {
    expect(compareVersionToConstraint('22.11.0', 'whatever')).toBe('unknown')
    expect(compareVersionToConstraint('22.11.0', null)).toBe('unknown')
    expect(compareVersionToConstraint(null, '>=20')).toBe('violated')
  })
})

describe('Env Composer — E16 default runtime preference', () => {
  const twoNodes = (): ComposerToolchain[] => [
    toolchain({ id: 'tc-node-store', version: '22.11.0', source: 'store', path: 'C:/store/node/22.11.0/node.exe' }),
    toolchain({ id: 'tc-node-path', version: '20.11.0', source: 'path', path: 'C:/tools/node/node.exe' })
  ]

  const composeWith = (preferred: string | undefined, overrides: Partial<ComposerRequirement> = {}) =>
    composeEnvironment({
      platformProfile: null,
      requirements: [requirement(overrides)],
      toolchains: twoNodes(),
      workspaceRoot: 'C:/work/api',
      baseEnv: baseEnv(),
      now: 1_700_000_000_000,
      pathSeparator: ';',
      preferredToolchainIds: preferred === undefined ? {} : { node: preferred }
    })

  it('uses the saved default instead of the source-priority winner when both are probed', () => {
    const composed = composeWith('tc-node-path')
    const node = composed.resolved.find((entry) => entry.tool === 'node')
    expect(node?.toolchainId).toBe('tc-node-path')
    expect(node?.reason).toContain('default')
    // The chosen toolchain's directory is the one on the PATH, not the store's.
    expect(composed.path.split(';')[0]).toBe('C:/tools/node')
  })

  it('still honours a project constraint: a default that violates it is not used', () => {
    const composed = composeWith('tc-node-path', { runtimeConstraint: '>=22' })
    const node = composed.resolved.find((entry) => entry.tool === 'node')
    expect(node?.toolchainId).toBe('tc-node-store')
    expect(node?.reason).toContain('does not satisfy')
  })

  it('never promotes an unprobed default and says why it was skipped', () => {
    const composed = composeEnvironment({
      platformProfile: null,
      requirements: [requirement()],
      toolchains: [
        toolchain(),
        toolchain({ id: 'tc-node-unprobed', source: 'path', path: 'C:/tools/node/node.exe', probed: false })
      ],
      workspaceRoot: 'C:/work/api',
      baseEnv: baseEnv(),
      now: 1,
      pathSeparator: ';',
      preferredToolchainIds: { node: 'tc-node-unprobed' }
    })
    const node = composed.resolved.find((entry) => entry.tool === 'node')
    expect(node?.toolchainId).toBe('tc-node-store')
    expect(node?.reason).toContain('not passed a probe')
  })

  it('reports a stale default instead of silently pretending it is in use', () => {
    const composed = composeWith('tc-node-gone')
    const node = composed.resolved.find((entry) => entry.tool === 'node')
    expect(node?.toolchainId).toBe('tc-node-store')
    expect(node?.reason).toContain('no longer exists')
  })

  it('uses the default when the constraint is not understood, and says so', () => {
    const composed = composeWith('tc-node-path', { runtimeConstraint: 'node-version-whatever' })
    const node = composed.resolved.find((entry) => entry.tool === 'node')
    expect(node?.toolchainId).toBe('tc-node-path')
    expect(node?.reason).toContain('not understood')
  })
})
