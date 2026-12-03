import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { deriveInstallCommand, depsInstallTool } from './deps-tool'
import { isWholeProjectInstall, runShellTool } from './shell-tool'
import type { ToolExecutionContext } from './tool'

const directories: string[] = []

const createProject = (files: Record<string, string> = {}): string => {
  const root = mkdtempSync(join(tmpdir(), 'openassist-deps-tool-'))
  directories.push(root)
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(root, name), content)
  }
  return root
}

const context = (workspaceRoot: string, overrides: Partial<ToolExecutionContext> = {}): ToolExecutionContext => ({
  workspaceRoot,
  signal: new AbortController().signal,
  ...overrides
})

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { force: true, recursive: true })
})

describe('deriveInstallCommand (E25 deps.install lockfile respect)', () => {
  it('refuses a directory without package.json instead of inventing an install', async () => {
    const root = createProject()
    await expect(deriveInstallCommand(root)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('uses npm ci when a package-lock.json is present', async () => {
    const root = createProject({
      'package.json': JSON.stringify({ name: 'a', dependencies: { leftpad: '1.0.0' } }),
      'package-lock.json': '{"lockfileVersion": 3}'
    })
    expect(await deriveInstallCommand(root)).toMatchObject({ command: 'npm', args: ['ci'], reason: 'package-lock.json is present' })
  })

  it('falls back to npm install when there is no lockfile', async () => {
    const root = createProject({ 'package.json': JSON.stringify({ name: 'a' }) })
    expect(await deriveInstallCommand(root)).toMatchObject({ command: 'npm', args: ['install'] })
  })

  it('prefers the packageManager pin over the lockfile and reports it unverified', async () => {
    const root = createProject({
      'package.json': JSON.stringify({ name: 'a', packageManager: 'pnpm@9.1.0' }),
      'package-lock.json': '{}'
    })
    const plan = await deriveInstallCommand(root)
    expect(plan).toMatchObject({ command: 'pnpm', args: ['install', '--frozen-lockfile'], pinnedManager: 'pnpm@9.1.0' })
  })

  it('reads devEngines.packageManager when packageManager is absent', async () => {
    const root = createProject({
      'package.json': JSON.stringify({ name: 'a', devEngines: { packageManager: 'bun@1.1.0' } })
    })
    expect(await deriveInstallCommand(root)).toMatchObject({ command: 'bun', args: ['install', '--frozen-lockfile'] })
  })

  it('selects yarn with the Berry flag only when .yarnrc.yml exists', async () => {
    const berry = createProject({
      'package.json': JSON.stringify({ name: 'a' }),
      'yarn.lock': '# yarn lockfile v1',
      '.yarnrc.yml': 'nodeLinker: node-modules\n'
    })
    expect(await deriveInstallCommand(berry)).toMatchObject({ command: 'yarn', args: ['install', '--immutable'] })

    const classic = createProject({
      'package.json': JSON.stringify({ name: 'a' }),
      'yarn.lock': '# yarn lockfile v1'
    })
    expect(await deriveInstallCommand(classic)).toMatchObject({ command: 'yarn', args: ['install', '--frozen-lockfile'] })
  })

  it('selects pnpm and bun from their lockfiles when no pin exists', async () => {
    const pnpm = createProject({ 'package.json': JSON.stringify({ name: 'a' }), 'pnpm-lock.yaml': '' })
    expect(await deriveInstallCommand(pnpm)).toMatchObject({ command: 'pnpm', args: ['install', '--frozen-lockfile'] })

    const bun = createProject({ 'package.json': JSON.stringify({ name: 'a' }), 'bun.lockb': 'x' })
    expect(await deriveInstallCommand(bun)).toMatchObject({ command: 'bun', args: ['install', '--frozen-lockfile'] })
  })

  it('ignores an unrecognised packageManager value rather than guessing', async () => {
    const root = createProject({
      'package.json': JSON.stringify({ name: 'a', packageManager: 'composer@2.0.0' }),
      'package-lock.json': '{}'
    })
    expect(await deriveInstallCommand(root)).toMatchObject({ command: 'npm', args: ['ci'] })
  })
})

describe('deps_install tool', () => {
  it('describes itself as a package.install action scoped to the project directory', () => {
    const root = createProject({ 'package.json': JSON.stringify({ name: 'a' }) })
    const description = depsInstallTool.describe(depsInstallTool.parseInput({}), { workspaceRoot: root })
    expect(description.category).toBe('package.install')
    expect(description.risk).toBe('medium')
    expect(depsInstallTool.category).toBe('package.install')
    expect(depsInstallTool.requiresApproval).toBe(true)
  })

  it('dry run reports the derived command without spawning anything', async () => {
    const root = createProject({
      'package.json': JSON.stringify({ name: 'a', packageManager: 'pnpm@9.1.0' })
    })
    const output = await depsInstallTool.execute(
      depsInstallTool.parseInput({ dryRun: true }),
      context(root)
    )
    expect(output.content).toContain('pnpm install --frozen-lockfile')
    expect(output.content).toContain('pnpm@9.1.0')
    expect(output.content).toContain('Dry run — nothing was executed')
    expect(output.content).toContain('lifecycle scripts')
  })

  it('adds --ignore-scripts for npm/pnpm/yarn and answers bun honestly (E10)', async () => {
    const npmProject = createProject({
      'package.json': JSON.stringify({ name: 'a' }),
      'package-lock.json': '{}'
    })
    const npmRun = await depsInstallTool.execute(
      depsInstallTool.parseInput({ dryRun: true, ignoreScripts: true }),
      context(npmProject)
    )
    expect(npmRun.content).toContain('npm ci --ignore-scripts')
    expect(npmRun.content).toContain('REDUCES RISK')

    const bunProject = createProject({
      'package.json': JSON.stringify({ name: 'a', packageManager: 'bun@1.1.0' })
    })
    const bunRun = await depsInstallTool.execute(
      depsInstallTool.parseInput({ dryRun: true, ignoreScripts: true }),
      context(bunProject)
    )
    expect(bunRun.content).not.toContain('--ignore-scripts')
    expect(bunRun.content).toContain('dependency trust')

    // The default stays honest: the install RUNS third-party lifecycle scripts.
    const plain = await depsInstallTool.execute(
      depsInstallTool.parseInput({ dryRun: true }),
      context(npmProject)
    )
    expect(plain.content).toContain("RUNS the packages' lifecycle scripts")
  })

  it('refuses a cwd outside the workspace', async () => {
    const root = createProject()
    await expect(
      depsInstallTool.execute(depsInstallTool.parseInput({ cwd: '../..' }), context(root))
    ).rejects.toMatchObject({ code: 'OUTSIDE_WORKSPACE' })
  })

  it('refuses a directory that is not a project instead of running an install there', async () => {
    const root = createProject()
    await expect(
      depsInstallTool.execute(depsInstallTool.parseInput({}), context(root))
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})

describe('E25 whole-project install redirect', () => {
  it('blocks bare whole-project installs and redirects to deps_install', () => {
    for (const [command, args] of [
      ['npm', []],
      ['npm', ['install']],
      ['npm', ['i', '--silent']],
      ['pnpm', ['install']],
      ['yarn', ['install', '--frozen-lockfile']],
      ['bun', []]
    ] as const) {
      expect(isWholeProjectInstall(command, [...args])).toBe(true)
    }
    // The refusal surfaces through run_shell.describe so the model sees the redirect
    // BEFORE any consent prompt is raised for a call that would be refused.
    const root = createProject({ 'package.json': JSON.stringify({ name: 'a' }) })
    expect(() =>
      runShellTool.describe(
        runShellTool.parseInput({ command: 'npm', args: ['install'] }),
        { workspaceRoot: root }
      )
    ).toThrow(/deps_install/)
  })

  it('keeps named-package installs available under package.install consent', () => {
    for (const [command, args] of [
      ['npm', ['install', 'react']],
      ['npm', ['install', '--save-dev', 'vitest']],
      ['pnpm', ['add', 'react']],
      ['pip', ['install', 'flask']]
    ] as const) {
      expect(isWholeProjectInstall(command, [...args])).toBe(false)
    }
    const root = createProject({ 'package.json': JSON.stringify({ name: 'a' }) })
    const description = runShellTool.describe(
      runShellTool.parseInput({ command: 'npm', args: ['install', 'react'] }),
      { workspaceRoot: root }
    )
    // The named-package install is NOT redirected: it stays consented and traced.
    expect(description.category).toBe('package.install')
  })
})
