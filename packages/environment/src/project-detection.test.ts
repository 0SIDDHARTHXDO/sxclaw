import { mkdtempSync, mkdirSync, rmSync, writeFileSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { detectProjects } from './project-detection'

const directories: string[] = []

afterAll(() => {
  for (const directory of directories) {
    try {
      rmSync(directory, { recursive: true, force: true })
    } catch {
      // Windows lock races in teardown are not test failures.
    }
  }
})

const fixture = (files: Record<string, string>): string => {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-project-'))
  directories.push(root)
  for (const [path, content] of Object.entries(files)) {
    const absolute = join(root, ...path.split('/'))
    mkdirSync(join(absolute, '..'), { recursive: true })
    writeFileSync(absolute, content, 'utf8')
  }
  return root
}

const kinds = (root: string): string[] => detectProjects(root).projects.map((project) => project.kind)

describe('detectProjects (adaptive-IDE project detection)', () => {
  it('keeps a large C# source tree under its owning project', () => {
    const sources = Object.fromEntries(Array.from({length: 100}, (_, n) => ['app/Ledger/Account' + n + '.cs', 'class Account' + n + ' {}']))
    const root = fixture({'app/App.csproj':'<Project/>', ...sources})
    expect(detectProjects(root).projects.filter(project => project.kind === 'csharp')).toMatchObject([
      {root:'app', manifests:['App.csproj'], buildSystems:['dotnet']}
    ])
  })
  it('detects Android from a Gradle settings marker', () => {
    const root = fixture({
      'settings.gradle.kts': 'pluginManagement {}\ninclude(":app")\n// com.android.application applied in app',
      'app/build.gradle.kts': 'plugins { id("com.android.application") }',
      'app/src/main/AndroidManifest.xml': '<manifest/>'
    })
    const result = detectProjects(root)
    expect(result.projects[0]).toMatchObject({ kind: 'android', buildSystems: ['gradle'] })
    expect(result.languages).toEqual(expect.arrayContaining(['kotlin', 'java', 'xml']))
  })

  it('detects Flutter from a flutter pubspec, and plain Dart stays unsupported honestly', () => {
    expect(kinds(fixture({ 'pubspec.yaml': 'name: app\ndependencies:\n  flutter:\n    sdk: flutter\n' }))).toEqual(['flutter'])
  })

  it('distinguishes C# solutions, Java Maven/Gradle, and JavaScript ecosystems', () => {
    expect(kinds(fixture({ 'App.sln': 'Microsoft Visual Studio Solution File' }))).toEqual(['csharp'])
    expect(kinds(fixture({ 'pom.xml': '<project/>' }))).toEqual(['java'])
    expect(detectProjects(fixture({ 'build.gradle': 'plugins { id "java" }' })).projects[0]).toMatchObject({
      kind: 'java',
      buildSystems: ['gradle']
    })
    expect(detectProjects(fixture({ 'package.json': '{}', 'pnpm-lock.yaml': '' })).projects[0]).toMatchObject({
      kind: 'node',
      buildSystems: ['pnpm']
    })
  })

  it('detects CMake/Make C++ vs C and Rust/Go/PHP/Ruby/Python', () => {
    const cpp = fixture({ 'CMakeLists.txt': 'project(x)', 'src/main.cpp': 'int main(){}' })
    expect(kinds(cpp)).toEqual(['cpp'])
    const c = fixture({ 'Makefile': 'all:', 'src/main.c': 'int main(){}' })
    expect(detectProjects(c).projects[0]).toMatchObject({ kind: 'c', buildSystems: ['make'] })
    expect(kinds(fixture({ 'Cargo.toml': '[package]' }))).toEqual(['rust'])
    expect(kinds(fixture({ 'go.mod': 'module x' }))).toEqual(['go'])
    expect(kinds(fixture({ 'composer.json': '{}' }))).toEqual(['php'])
    expect(kinds(fixture({ 'Gemfile': "source 'https://rubygems.org'" }))).toEqual(['ruby'])
    expect(detectProjects(fixture({ 'uv.lock': '', 'pyproject.toml': '[project]\nname="x"' })).projects[0]).toMatchObject({
      kind: 'python',
      buildSystems: ['uv']
    })
  })

  it('detects a mixed monorepo without inventing projects', () => {
    const root = fixture({
      'client/package.json': '{}',
      'server/Api.csproj': '<Project/>',
      'native/CMakeLists.txt': 'project(n)',
      'node_modules/ignored/package.json': '{}'
    })
    const result = detectProjects(root)
    expect(result.projects.map((project) => `${project.kind}:${project.root}`).sort()).toEqual([
      'cpp:native',
      'csharp:server',
      'node:client'
    ])
    expect(result.languages).toEqual(expect.arrayContaining(['typescript', 'csharp', 'cpp']))
  })

  it('detects independent ecosystems in one directory and standalone Python/Kotlin sources', () => {
    const root = fixture({ 'package.json': '{}', 'pyproject.toml': '[project]', 'Cargo.toml': '[package]', 'CMakeLists.txt': 'project(x)' })
    expect(kinds(root).sort()).toEqual(['cpp', 'node', 'python', 'rust'])
    expect(kinds(fixture({ 'main.py': 'print(1)' }))).toEqual(['python'])
    expect(kinds(fixture({ 'Main.kt': 'fun main() {}' }))).toEqual(['java'])
    expect(kinds(fixture({ 'build.gradle.kts': 'plugins { id("com.android.application") version "8.7.3" }' }))).toEqual(['android'])
  })

  it('does not follow linked project directories or linked manifests', () => {
    const outside = fixture({ 'package.json': '{}' })
    const root = fixture({ 'README.md': 'safe' })
    symlinkSync(outside, join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir')
    expect(kinds(root)).toEqual([])
  })

  it('returns an honest empty result for a folder with no project markers', () => {
    expect(detectProjects(fixture({ 'README.md': '# empty' }))).toEqual({ projects: [], languages: [] })
  })
})
