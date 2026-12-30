import { describe, expect, it } from 'vitest'
import { sxclawProjectMetadataSchema } from '@openassist/shared-contracts'
import { projectTemplateFiles, androidPackageFor, dartPackageFor, type TemplateFile } from './code-project-templates'
import { parseAndroidManifest, parseGradleModel } from './android-project'

/**
 * projectTemplateFiles lays down the "New Project" scaffold (FR-CODE-004) as a
 * fixed, in-memory file set — pure and deterministic, so it is fenced here.
 *
 * Two properties matter enough to lock:
 *  1) THE esm-shim BUILD HAZARD ([[electron-vite-esm-shim-data-hazard]]): the
 *     template BOILERPLATE literals are bundled into the main-process chunk, and
 *     a bare `import` substring there corrupts electron-vite's vite:esm-shim
 *     splice and fails the build with a misleading "Unterminated string literal".
 *     The invariant test below uses NEUTRAL project names (no "import" in them)
 *     so any `import` it catches came from the author's boilerplate — the actual
 *     regression. (Runtime-interpolated names are written to disk, never bundled,
 *     so a project literally named "import-tool" is NOT a build hazard and is
 *     out of scope for that invariant.)
 *  2) NAME-INJECTION SAFETY: code files embed the name via JSON.stringify, so a
 *     name with quotes/backslashes/newlines can never break the generated source.
 */

// `csharp-console` has no EMBEDDED source (the service runs `dotnet new`), but it still
// receives the standard metadata files, so it belongs to the invariant sweep.
const ALL_TEMPLATES = ['node-ts', 'python', 'csharp-console', 'csharp-framework', 'cpp-cmake', 'java-maven', 'android-kotlin', 'flutter-app', 'go-mod', 'rust-cargo', 'php-composer', 'ruby-bundler', 'web-static', 'web-fullstack', 'web-fair', 'web-records', 'empty'] as const

const STANDARD_FILES = ['.editorconfig', '.sxclaw/project.json'] as const

function contentAt(files: readonly TemplateFile[], path: string): string {
  const found = files.find((file) => file.path === path)
  if (found === undefined) throw new Error(`template did not emit ${path}`)
  return found.content
}

// Derive the npm-safe package name the way the module does, read back via package.json.
function packageName(projectName: string): string {
  return (JSON.parse(contentAt(projectTemplateFiles('node-ts', projectName), 'package.json')) as { name: string }).name
}

describe('projectTemplateFiles', () => {
  it('emits a non-empty file set for every template', () => {
    for (const template of ALL_TEMPLATES) {
      expect(projectTemplateFiles(template, 'Demo').length).toBeGreaterThan(0)
    }
  })

  it('lays down the exact node-ts file set in write order', () => {
    expect(projectTemplateFiles('node-ts', 'Demo').map((f) => f.path)).toEqual([
      'package.json',
      'tsconfig.json',
      'src/index.ts',
      'README.md',
      '.gitignore',
      ...STANDARD_FILES
    ])
  })

  it('lays down the exact python and empty file sets', () => {
    expect(projectTemplateFiles('python', 'Demo').map((f) => f.path)).toEqual([
      'main.py',
      'requirements.txt',
      'README.md',
      '.gitignore',
      ...STANDARD_FILES
    ])
    expect(projectTemplateFiles('empty', 'Demo').map((f) => f.path)).toEqual(['README.md', '.gitignore', ...STANDARD_FILES])
  })

  it('every emitted path is workspace-relative POSIX with non-empty content', () => {
    for (const template of ALL_TEMPLATES) {
      for (const file of projectTemplateFiles(template, 'Demo')) {
        expect(file.path.startsWith('/')).toBe(false)
        expect(file.path.includes('\\')).toBe(false)
        expect(file.path.split('/')).not.toContain('..')
        expect(file.content.length).toBeGreaterThan(0)
      }
    }
  })

  it('node-ts package.json and tsconfig.json are valid JSON with the expected shape', () => {
    const files = projectTemplateFiles('node-ts', 'Demo')
    const pkg = JSON.parse(contentAt(files, 'package.json')) as { type: string; private: boolean }
    expect(pkg.type).toBe('module')
    expect(pkg.private).toBe(true)
    const tsconfig = JSON.parse(contentAt(files, 'tsconfig.json')) as {
      compilerOptions: { strict: boolean; target: string }
      include: string[]
    }
    expect(tsconfig.compilerOptions.strict).toBe(true)
    expect(tsconfig.compilerOptions.target).toBe('ES2022')
    expect(tsconfig.include).toEqual(['src'])
  })


  it('gives the SDK-generated C# template the standard files but no embedded source', () => {
    expect(projectTemplateFiles('csharp-console', 'Demo').map((file) => file.path)).toEqual([
      'README.md',
      '.gitignore',
      ...STANDARD_FILES
    ])
    expect(projectTemplateFiles('csharp-console', 'Demo').some((file) => file.path.endsWith('.cs'))).toBe(false)
  })

  it('writes the standard metadata for EVERY template, with a valid schema (PRD §9.1/PRJ-009)', () => {
    for (const template of ALL_TEMPLATES) {
      const files = projectTemplateFiles(template, 'Demo')
      for (const required of ['README.md', '.gitignore', ...STANDARD_FILES]) {
        expect(files.map((file) => file.path), `${template} is missing ${required}`).toContain(required)
      }
      const metadata = sxclawProjectMetadataSchema.parse(JSON.parse(contentAt(files, '.sxclaw/project.json')))
      expect(metadata.template.id).toBe(template)
      expect(metadata.project.name).toBe('Demo')
      // Portable metadata must not leak machine paths or secrets.
      const raw = contentAt(files, '.sxclaw/project.json')
      expect(raw).not.toMatch(/[A-Za-z]:\\|\/Users\/|\/home\//u)
      expect(raw).not.toMatch(/token|secret|password|key/iu)
      expect(contentAt(files, '.editorconfig')).toContain('root = true')
    }
  })

  it('lays down the compiled-language scaffolds with valid manifests', () => {
    expect(projectTemplateFiles('cpp-cmake', 'Demo').map((f) => f.path)).toEqual([
      'CMakeLists.txt', 'src/main.cpp', 'src/sxclaw_windows.hpp', 'src/sxclaw_trace.hpp', 'README.md', '.gitignore', ...STANDARD_FILES
    ])
    expect(contentAt(projectTemplateFiles('cpp-cmake', 'Demo'), 'CMakeLists.txt')).toContain('project(demo LANGUAGES CXX)')
    expect(contentAt(projectTemplateFiles('java-maven', 'Demo'), 'pom.xml')).toContain('<mainClass>com.example.App</mainClass>')
    expect(projectTemplateFiles('java-maven', 'Demo').map((f) => f.path)).toEqual([
      'pom.xml', 'src/main/java/com/example/App.java', 'README.md', '.gitignore', ...STANDARD_FILES
    ])
    expect(JSON.parse(contentAt(projectTemplateFiles('php-composer', 'Demo'), 'composer.json'))).toMatchObject({
      name: 'example/demo',
      require: { php: '^8.1' }
    })
    expect(contentAt(projectTemplateFiles('go-mod', 'Demo'), 'go.mod')).toContain('module demo')
    expect(contentAt(projectTemplateFiles('rust-cargo', 'Demo'), 'Cargo.toml')).toContain('edition = "2021"')
    expect(projectTemplateFiles('ruby-bundler', 'Demo').map((f) => f.path)).toEqual([
      'Gemfile', 'lib/app.rb', 'README.md', '.gitignore', ...STANDARD_FILES
    ])
  })

  it('lays down the Android Kotlin scaffold with a Gradle model and a launcher activity', () => {
    const files = projectTemplateFiles('android-kotlin', 'Demo')
    expect(files.map((file) => file.path)).toEqual([
      'settings.gradle.kts',
      'build.gradle.kts',
      'gradle.properties',
      'app/build.gradle.kts',
      'app/src/main/AndroidManifest.xml',
      'app/src/main/java/com/sxclaw/demo/MainActivity.kt',
      'app/src/main/res/layout/activity_main.xml',
      'app/src/main/res/values/strings.xml',
      'README.md',
      '.gitignore',
      ...STANDARD_FILES
    ])
    const model = parseGradleModel(contentAt(files, 'app/build.gradle.kts'))
    expect(model).toMatchObject({
      isAndroid: true,
      application: true,
      library: false,
      kotlin: true,
      namespace: 'com.sxclaw.demo',
      applicationId: 'com.sxclaw.demo',
      compileSdk: 35,
      minSdk: 24,
      targetSdk: 35,
      variants: ['debug', 'release']
    })
    expect(parseAndroidManifest(contentAt(files, 'app/src/main/AndroidManifest.xml'), model.applicationId)).toEqual({
      packageName: 'com.sxclaw.demo',
      launcherActivity: 'com.sxclaw.demo.MainActivity'
    })
    // Wrapper repair is an explicit reviewed action, never performed while scaffolding.
    expect(files.some((file) => file.path.includes('gradle-wrapper'))).toBe(false)
    expect(contentAt(files, 'README.md')).toContain('Project setup')
    expect(contentAt(files, 'README.md')).toContain('Build-Tools 34.0.0')
    expect(contentAt(files, 'build.gradle.kts')).toContain('version "8.7.3"')
  })

  it('derives a valid Android package from awkward project names', () => {
    expect(androidPackageFor('Demo')).toBe('com.sxclaw.demo')
    expect(androidPackageFor('My Cool App!')).toBe('com.sxclaw.mycoolapp')
    expect(androidPackageFor('123')).toBe('com.sxclaw.app123')
    expect(androidPackageFor('!!!')).toBe('com.sxclaw.app')
  })

  it('never embeds the module-statement keyword in template boilerplate (esm-shim hazard)', () => {
    for (const template of ALL_TEMPLATES) {
      // The Go and Dart templates assemble required language statements at runtime.
      if (template === 'flutter-app') continue
      for (const file of projectTemplateFiles(template, 'Demo')) {
        if (template === 'go-mod' && file.path === 'main_test.go') expect(file.content.replace('import "testing"','')).not.toContain('import')
        else expect(file.content).not.toContain('import')
      }
    }
  })

  it('lays down a real Flutter scaffold whose Dart files contain the required import', () => {
    const files = projectTemplateFiles('flutter-app', 'Demo')
    expect(files.map((file) => file.path)).toEqual([
      'pubspec.yaml',
      'analysis_options.yaml',
      'lib/main.dart',
      'test/widget_test.dart',
      'README.md',
      '.gitignore',
      ...STANDARD_FILES
    ])
    const pubspec = contentAt(files, 'pubspec.yaml')
    expect(pubspec).toContain('name: demo')
    expect(pubspec).toContain('sdk: flutter')
    const description = pubspec.split('\n').find(line => line.startsWith('description: '))!
    expect(JSON.parse(description.slice('description: '.length))).toBe('Demo — a Flutter app scaffolded by SXCLAW.')
    const main = contentAt(files, 'lib/main.dart')
    expect(main).toContain("import 'package:flutter/material.dart';")
    expect(main).toContain('class SxclawApp extends StatelessWidget')
    expect(contentAt(files, 'test/widget_test.dart')).toContain("import 'package:flutter_test/flutter_test.dart';")
    expect(contentAt(files, 'README.md')).toContain('Flutter SDK')
    expect(dartPackageFor('Demo')).toBe('demo')
    expect(dartPackageFor('My Cool App!')).toBe('my_cool_app')
    expect(dartPackageFor('123')).toBe('app_123')
    expect(dartPackageFor('---')).toBe('sxclaw_app')
  })

  it('emits a linked, dependency-free static site', () => {
    const files = projectTemplateFiles('web-static', 'Demo')
    expect(files.map((f) => f.path)).toEqual(['index.html', 'styles.css', 'src/main.js', 'README.md', '.gitignore', ...STANDARD_FILES])
    const html = contentAt(files, 'index.html')
    expect(html).toContain('href="./styles.css"')
    expect(html).toContain('src="./src/main.js"')
    expect(html).toContain('id="menu-button"')
    expect(html).toContain('aria-expanded="false"')
    expect(contentAt(files, 'src/main.js')).toContain('addEventListener')
    expect(contentAt(files, 'README.md')).toContain('index.html')
  })

  it('derives an npm-safe package name from the project name', () => {
    expect(packageName('My Cool App')).toBe('my-cool-app')
    expect(packageName('  Spaced  ')).toBe('spaced')
    expect(packageName('UPPER')).toBe('upper')
    expect(packageName('a@b#c')).toBe('a-b-c')
    expect(packageName('---leading')).toBe('leading')
    expect(packageName('trailing...')).toBe('trailing')
    expect(packageName('ok.name_1-2')).toBe('ok.name_1-2')
  })

  it('falls back to "app" when the name has no npm-safe characters', () => {
    expect(packageName('!!!')).toBe('app')
    expect(packageName('')).toBe('app')
    expect(packageName('   ')).toBe('app')
  })

  it('caps the derived package name at 214 characters', () => {
    expect(packageName('a'.repeat(300))).toHaveLength(214)
  })

  it('embeds the project name via JSON.stringify so quotes/backslashes/newlines cannot break source', () => {
    for (const name of ['a"b\\c', 'x\ny', 'plain']) {
      const nodeFiles = projectTemplateFiles('node-ts', name)
      // package.json stays valid JSON regardless of the name.
      expect(() => JSON.parse(contentAt(nodeFiles, 'package.json'))).not.toThrow()
      // The generated code embeds the name as a JSON string literal, never raw.
      expect(contentAt(nodeFiles, 'src/index.ts')).toContain(`console.log(greet(${JSON.stringify(name)}))`)
      expect(contentAt(projectTemplateFiles('python', name), 'main.py')).toContain(`print(greet(${JSON.stringify(name)}))`)
    }
  })

  it('never emits the substring "import" in template boilerplate (esm-shim build hazard fence)', () => {
    // Neutral names (no "import") → any hit came from the author's bundled boilerplate.
    // Dart imports and Go's testing package are required language statements.
    for (const name of ['Demo', 'sample-app', 'My Project', 'x']) {
      for (const template of ALL_TEMPLATES) {
        for (const file of projectTemplateFiles(template, name)) {
          expect(file.path.includes('import')).toBe(false)
          if (template === 'go-mod' && file.path === 'main_test.go') expect(file.content).toContain('import "testing"')
          else if (template !== 'flutter-app') expect(file.content.includes('import')).toBe(false)
        }
      }
    }
  })

  it('writes a C# 5 project for the built-in .NET Framework compiler', () => {
    const files = projectTemplateFiles('csharp-framework', 'hello-cs')
    expect(files.map((file) => file.path)).toEqual(['Program.cs', 'README.md', '.gitignore', ...STANDARD_FILES])
    const program = files.find((file) => file.path === 'Program.cs')?.content ?? ''
    expect(program).toContain('using System;')
    expect(program).toContain('namespace hello_cs')
    expect(program).toContain('private static void Main(string[] args)')
    // csc 4.8 reports language version 5: no interpolation, no top-level statements.
    expect(program).not.toContain('$"')
    expect(program.trimStart().startsWith('using System;')).toBe(true)
    expect(files.find((file) => file.path === '.gitignore')?.content).toContain('*.exe')
  })
})
