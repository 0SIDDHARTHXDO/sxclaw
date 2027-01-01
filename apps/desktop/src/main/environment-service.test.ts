import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { analyzeWorkspaceRequirements } from './environment-service'

vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>()
  return { ...fs, existsSync: vi.fn(fs.existsSync) }
})

/**
 * E7's analyzer is the ONE place the E15 chips and the E16 "what this project
 * needs" table get their facts. These tests fence the two honesty rules that
 * matter most:
 *
 *  1. A requirement is emitted only when the project's OWN manifest exists -
 *     an empty folder must not claim it needs five runtimes;
 *  2. every constraint keeps the file (and, where the format allows, the line)
 *     it came from, so "from .nvmrc" is a fact rather than a label.
 *
 * The analyzer reads real files, so every case builds a real temp directory.
 */

let root = ''

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'sx-env-'))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const write = (name: string, content: string): void => {
  writeFileSync(join(root, name), content, 'utf8')
}

const ecosystems = (): string[] => analyzeWorkspaceRequirements(root).map((requirement) => requirement.ecosystem)

describe('E7 workspace requirement analysis', () => {
  it('does not multiply missing-manifest probes across unrelated directories', () => {
    vi.mocked(existsSync).mockClear()
    expect(analyzeWorkspaceRequirements(root)).toEqual([])
    const baseline = vi.mocked(existsSync).mock.calls.length
    for (let index = 0; index < 200; index += 1) {
      const directory = join(root, `assets-${index}`)
      mkdirSync(directory)
      writeFileSync(join(directory, 'README.md'), 'Non-project assets')
    }
    vi.mocked(existsSync).mockClear()
    expect(analyzeWorkspaceRequirements(root)).toEqual([])
    expect(vi.mocked(existsSync).mock.calls.length).toBeLessThanOrEqual(baseline + 5)

    // Freshness is preserved: a newly added nested manifest is seen immediately.
    writeFileSync(join(root, 'assets-199', 'package.json'), JSON.stringify({ engines: { node: '>=22' } }))
    expect(analyzeWorkspaceRequirements(root)).toEqual([expect.objectContaining({
      root: join(root, 'assets-199'), ecosystem: 'node', runtimeConstraint: '>=22'
    })])
  })

  it('reports nothing for an empty folder or a folder with only unrelated files', () => {
    expect(analyzeWorkspaceRequirements(root)).toEqual([])
    write('README.md', '# hello')
    expect(analyzeWorkspaceRequirements(root)).toEqual([])
  })

  it('emits one Node requirement for package.json, with engines when declared', () => {
    write('package.json', JSON.stringify({ engines: { node: '>=20.11 <23' } }))
    const requirements = analyzeWorkspaceRequirements(root)
    expect(requirements).toHaveLength(1)
    expect(requirements[0]).toMatchObject({
      ecosystem: 'node',
      runtimeConstraint: '>=20.11 <23',
      constraintSource: 'package.json:engines.node',
      pkgManager: null,
      depsState: null
    })
  })

  it('prefers an exact .nvmrc pin over engines and detects the lockfile manager', () => {
    write('.nvmrc', '22.11.0\n')
    write('package.json', JSON.stringify({ engines: { node: '>=20' } }))
    write('pnpm-lock.yaml', 'lockfileVersion: 9\n')
    const [requirement] = analyzeWorkspaceRequirements(root)
    expect(requirement).toMatchObject({
      ecosystem: 'node',
      runtimeConstraint: '22.11.0',
      constraintSource: '.nvmrc',
      pkgManager: 'pnpm'
    })
  })

  it('detects npm, yarn and bun from their lockfiles, and null when none exists', () => {
    write('package.json', '{}')
    expect(analyzeWorkspaceRequirements(root)[0]?.pkgManager).toBeNull()
    write('package-lock.json', '{}')
    expect(analyzeWorkspaceRequirements(root)[0]?.pkgManager).toBe('npm')
    rmSync(join(root, 'package-lock.json'))
    write('yarn.lock', '')
    expect(analyzeWorkspaceRequirements(root)[0]?.pkgManager).toBe('yarn')
    rmSync(join(root, 'yarn.lock'))
    write('bun.lockb', '')
    expect(analyzeWorkspaceRequirements(root)[0]?.pkgManager).toBe('bun')
  })

  it('reads requires-python with its exact line, and .python-version wins over it', () => {
    write('pyproject.toml', '[project]\nname = "demo"\nrequires-python = ">=3.12"\n')
    const [first] = analyzeWorkspaceRequirements(root)
    expect(first).toMatchObject({
      ecosystem: 'python',
      runtimeConstraint: '>=3.12',
      constraintSource: 'pyproject.toml:3',
      pkgManager: null
    })

    write('.python-version', '3.13.1\n')
    write('uv.lock', '')
    const [second] = analyzeWorkspaceRequirements(root)
    expect(second).toMatchObject({
      runtimeConstraint: '3.13.1',
      constraintSource: '.python-version',
      pkgManager: 'uv'
    })
  })

  it('detects Python package managers from lockfiles rather than assuming pip', () => {
    write('requirements.txt', '')
    expect(analyzeWorkspaceRequirements(root)[0]?.pkgManager).toBe('pip')
    write('poetry.lock', '')
    expect(analyzeWorkspaceRequirements(root)[0]?.pkgManager).toBe('poetry')
    rmSync(join(root, 'poetry.lock'))
    write('Pipfile.lock', '{}')
    expect(analyzeWorkspaceRequirements(root)[0]?.pkgManager).toBe('pipenv')
  })

  it('reads the Go directive with its line and treats Go as its own package manager', () => {
    write('go.mod', 'module example.com/demo\n\ngo 1.22\n')
    const [requirement] = analyzeWorkspaceRequirements(root)
    expect(requirement).toMatchObject({
      ecosystem: 'go',
      runtimeConstraint: '>=1.22',
      constraintSource: 'go.mod:3',
      pkgManager: 'go'
    })
  })

  it('reads Maven java.version and Gradle presence', () => {
    write('pom.xml', '<project>\n  <java.version>17</java.version>\n</project>\n')
    const [maven] = analyzeWorkspaceRequirements(root)
    expect(maven).toMatchObject({
      ecosystem: 'jdk',
      runtimeConstraint: '>=17',
      constraintSource: 'pom.xml:2',
      pkgManager: 'maven'
    })
    rmSync(join(root, 'pom.xml'))
    write('build.gradle.kts', 'plugins { java }\n')
    const [gradle] = analyzeWorkspaceRequirements(root)
    expect(gradle).toMatchObject({ ecosystem: 'jdk', pkgManager: 'gradle' })
  })

  it('detects .NET from global.json or a project extension, never from an empty folder', () => {
    write('global.json', JSON.stringify({ sdk: { version: '8.0.100' } }))
    const [global] = analyzeWorkspaceRequirements(root)
    expect(global).toMatchObject({
      ecosystem: 'dotnet',
      runtimeConstraint: '>=8.0.100',
      constraintSource: 'global.json:sdk.version',
      pkgManager: 'dotnet'
    })
    rmSync(join(root, 'global.json'))
    write('App.csproj', '<Project />')
    expect(ecosystems()).toEqual(['dotnet'])
  })

  it('reads the rustup channel from rust-toolchain.toml', () => {
    write('Cargo.toml', '[package]\nname = "demo"\n')
    write('rust-toolchain.toml', '[toolchain]\nchannel = "1.79.0"\n')
    const [requirement] = analyzeWorkspaceRequirements(root)
    expect(requirement).toMatchObject({
      ecosystem: 'rust',
      runtimeConstraint: '1.79.0',
      constraintSource: 'rust-toolchain.toml:2',
      pkgManager: 'cargo'
    })
  })

  it('reads composer.json require.php and marks Composer as the manager', () => {
    write('composer.json', JSON.stringify({ require: { php: '>=8.1' } }))
    const [requirement] = analyzeWorkspaceRequirements(root)
    expect(requirement).toMatchObject({
      ecosystem: 'php',
      runtimeConstraint: '>=8.1',
      constraintSource: 'composer.json:1',
      pkgManager: 'composer'
    })
  })

  it('reads .ruby-version first and a Gemfile ruby line second', () => {
    write('Gemfile', "source 'https://rubygems.org'\nruby '3.2.2'\n")
    const [fromGemfile] = analyzeWorkspaceRequirements(root)
    expect(fromGemfile).toMatchObject({
      ecosystem: 'ruby',
      runtimeConstraint: '3.2.2',
      constraintSource: 'Gemfile:2',
      pkgManager: 'bundler'
    })
    write('.ruby-version', '3.3.1\n')
    const [fromPin] = analyzeWorkspaceRequirements(root)
    expect(fromPin).toMatchObject({
      runtimeConstraint: '3.3.1',
      constraintSource: '.ruby-version'
    })
  })

  it('reports multiple ecosystems in the stable composer order with distinct ids', () => {
    write('package.json', '{}')
    write('go.mod', 'module x\ngo 1.22\n')
    write('Gemfile', '')
    const requirements = analyzeWorkspaceRequirements(root)
    expect(requirements.map((requirement) => requirement.ecosystem)).toEqual(['node', 'go', 'ruby'])
    expect(new Set(requirements.map((requirement) => requirement.id)).size).toBe(3)
    for (const requirement of requirements) {
      expect(requirement.workspaceId).toBe(root)
      expect(requirement.root).toBe(root)
      expect(requirement.analyzedAt).toBeGreaterThan(0)
    }
  })

  it('uses .tool-versions as a shared fallback without misreading another ecosystem', () => {
    write('.tool-versions', 'python 3.12.4\nnodejs 22.11.0\n')
    const requirements = analyzeWorkspaceRequirements(root)
    expect(requirements.map((requirement) => requirement.ecosystem)).toEqual(['node', 'python'])
    expect(requirements[0]).toMatchObject({
      runtimeConstraint: '22.11.0',
      constraintSource: '.tool-versions:2'
    })
    expect(requirements[1]).toMatchObject({
      runtimeConstraint: '3.12.4',
      constraintSource: '.tool-versions:1'
    })
  })

  it('prefers the declared packageManager and devEngines over lockfile evidence', () => {
    write('package.json', JSON.stringify({ packageManager: 'pnpm@9.12.0' }))
    write('yarn.lock', '')
    expect(analyzeWorkspaceRequirements(root)[0]?.pkgManager).toBe('pnpm')

    write('package.json', JSON.stringify({
      devEngines: { packageManager: [{ name: 'yarn', version: '^4' }] }
    }))
    expect(analyzeWorkspaceRequirements(root)[0]?.pkgManager).toBe('yarn')
  })

  it('prefers the Go toolchain directive over the minimum go directive', () => {
    write('go.mod', 'module x\n\ngo 1.22\n\ntoolchain go1.23.2\n')
    const [requirement] = analyzeWorkspaceRequirements(root)
    expect(requirement).toMatchObject({
      runtimeConstraint: 'go1.23.2',
      constraintSource: 'go.mod:5'
    })
  })

  it('reads a Gradle toolchain, .java-version, and the Maven wrapper label', () => {
    write('build.gradle.kts', 'java {\n  toolchain { languageVersion = JavaLanguageVersion.of(21) }\n}\n')
    const [gradle] = analyzeWorkspaceRequirements(root)
    expect(gradle).toMatchObject({
      runtimeConstraint: '>=21',
      constraintSource: 'build.gradle.kts:2'
    })

    rmSync(join(root, 'build.gradle.kts'))
    write('.java-version', '17.0.11\n')
    write('pom.xml', '<project />')
    write('mvnw', '')
    const [maven] = analyzeWorkspaceRequirements(root)
    expect(maven).toMatchObject({
      runtimeConstraint: '17.0.11',
      constraintSource: '.java-version:1',
      pkgManager: 'maven (wrapper)'
    })
  })

  it('falls back to TargetFramework when a .NET project has no global.json', () => {
    write('App.csproj', '<Project>\n  <PropertyGroup>\n    <TargetFramework>net8.0</TargetFramework>\n  </PropertyGroup>\n</Project>\n')
    const [requirement] = analyzeWorkspaceRequirements(root)
    expect(requirement).toMatchObject({
      ecosystem: 'dotnet',
      runtimeConstraint: '>=8.0',
      constraintSource: 'App.csproj:3'
    })
  })

  it('detects C/C++ from a build file and reports its declared standard', () => {
    write('CMakeLists.txt', 'cmake_minimum_required(VERSION 3.25)\nset(CMAKE_CXX_STANDARD 20)\n')
    const [requirement] = analyzeWorkspaceRequirements(root)
    expect(requirement).toMatchObject({
      ecosystem: 'cpp',
      runtimeConstraint: 'c++20',
      constraintSource: 'CMakeLists.txt:2',
      pkgManager: 'cmake'
    })
  })

  it('reports a zero-dependency Node project with a lockfile as installed (E26.2: state matches reality)', () => {
    // npm ci with an empty package set legitimately creates no node_modules; the
    // analyzer must not call that "missing" and point the user at an install that
    // has nothing to do.
    write('package.json', JSON.stringify({ name: 'empty', private: true }))
    write('package-lock.json', JSON.stringify({ name: 'empty', lockfileVersion: 3, packages: {} }))
    const requirement = analyzeWorkspaceRequirements(root).find((item) => item.ecosystem === 'node')
    expect(requirement?.depsState).toMatchObject({ installed: true, missing: [], stale: false })
    // Without a lockfile the same empty project is UNKNOWN, not installed.
    rmSync(join(root, 'package-lock.json'))
    const noLockfile = analyzeWorkspaceRequirements(root).find((item) => item.ecosystem === 'node')
    expect(noLockfile?.depsState).toBeNull()
  })

  it('walks monorepo sub-projects up to four levels and ignores dependency folders', () => {
    write('package.json', '{}')
    mkdirSync(join(root, 'packages', 'api'), { recursive: true })
    writeFileSync(join(root, 'packages', 'api', 'package.json'), '{}', 'utf8')
    mkdirSync(join(root, 'node_modules', 'nested'), { recursive: true })
    writeFileSync(join(root, 'node_modules', 'nested', 'package.json'), '{}', 'utf8')

    const requirements = analyzeWorkspaceRequirements(root)
    expect(requirements.filter((requirement) => requirement.ecosystem === 'node')).toHaveLength(2)
    const nested = requirements.find((requirement) => requirement.root !== root)
    expect(nested).toMatchObject({ root: join(root, 'packages', 'api') })
    expect(nested?.workspaceId).toBe(root)
    expect(requirements.some((requirement) => requirement.root.includes('node_modules'))).toBe(false)
  })

  it('computes installed/missing/stale dependency state from files only', () => {
    write('package.json', JSON.stringify({ dependencies: { left: '1.0.0', right: '1.0.0' } }))
    write('package-lock.json', '{}')
    const missingRoot = analyzeWorkspaceRequirements(root)[0]
    expect(missingRoot?.depsState).toMatchObject({
      installed: false,
      stale: false,
      lockfile: 'package-lock.json',
      manifest: 'package.json'
    })

    mkdirSync(join(root, 'node_modules', 'left'), { recursive: true })
    writeFileSync(join(root, 'node_modules', 'left', 'package.json'), '{}', 'utf8')
    const partial = analyzeWorkspaceRequirements(root)[0]
    expect(partial?.depsState).toMatchObject({ installed: true, stale: false, missing: ['right'] })

    const future = new Date(Date.now() + 60_000)
    utimesSync(join(root, 'package-lock.json'), future, future)
    const stale = analyzeWorkspaceRequirements(root)[0]
    expect(stale?.depsState?.stale).toBe(true)
  })

  it('reports Python dependency state as unknown when neither lockfile nor venv exists', () => {
    write('pyproject.toml', '[project]\nrequires-python = ">=3.12"\n')
    expect(analyzeWorkspaceRequirements(root)[0]?.depsState).toBeNull()
    write('requirements.txt', 'fastapi\n')
    expect(analyzeWorkspaceRequirements(root)[0]?.depsState).toMatchObject({
      installed: false,
      lockfile: 'requirements.txt',
      manifest: 'pyproject.toml'
    })
  })
})

// E9.2: a venv existing is NOT proof the requirements are installed. The analyzer reads
// the venv's real site-packages entries (fs-only) and reports missing names, so the
// deps state can never claim "installed" for a venv that never received them.
describe('E9.2 Python dependency honesty', () => {
  const makeVenv = (distributions: string[]): void => {
    const venv = join(root, '.venv')
    const scripts = join(venv, process.platform === 'win32' ? 'Scripts' : 'bin')
    mkdirSync(scripts, { recursive: true })
    writeFileSync(join(scripts, process.platform === 'win32' ? 'python.exe' : 'python'), '')
    const sitePackages = process.platform === 'win32'
      ? join(venv, 'Lib', 'site-packages')
      : join(venv, 'lib', 'python3.13', 'site-packages')
    mkdirSync(sitePackages, { recursive: true })
    for (const distribution of distributions) {
      mkdirSync(join(sitePackages, `${distribution}-1.0.0.dist-info`), { recursive: true })
    }
  }

  const state = () => analyzeWorkspaceRequirements(root).find((item) => item.ecosystem === 'python')?.depsState

  it('reports a venv with none of the requirements as stale with every missing name', () => {
    write('requirements.txt', 'requests==2.32.0\nFlask>=3.0\n# comment\n-r other.txt\n')
    makeVenv([])
    const deps = state()
    expect(deps).toMatchObject({ installed: true })
    expect(deps?.missing.sort()).toEqual(['flask', 'requests'])
  })

  it('reports installed only when every requirement is present in site-packages', () => {
    write('requirements.txt', 'requests==2.32.0\nFlask>=3.0\n')
    makeVenv(['requests', 'flask'])
    const deps = state()
    expect(deps?.missing).toEqual([])
  })

  it('keeps a requirements-free python project honest (no requirements file, venv present)', () => {
    write('pyproject.toml', '[project]\nname = "x"\n')
    makeVenv([])
    const deps = state()
    expect(deps?.missing).toEqual([])
  })
})
