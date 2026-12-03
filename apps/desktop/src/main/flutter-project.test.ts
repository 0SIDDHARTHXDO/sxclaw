import * as fs from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { flutterProjectSummarySchema } from '@openassist/shared-contracts'
import { FLUTTER_MODEL_LIMITS, discoverFlutterProjects, readFlutterProject } from './flutter-project'

const roots: string[] = []
afterEach(() => {
  for (const path of roots.splice(0).reverse()) fs.rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
})
const root = (): string => { const path = fs.mkdtempSync(join(tmpdir(), 'sxclaw-flutter-model-')); roots.push(path); return path }
const file = (base: string, path: string, content = ''): string => {
  const absolute = join(base, path); fs.mkdirSync(dirname(absolute), { recursive: true }); fs.writeFileSync(absolute, content); return absolute
}
const app = (base: string, prefix = ''): void => {
  file(base, `${prefix}pubspec.yaml`, [
    'name: sample_app', 'description: A bounded sample', 'version: 1.2.3',
    'environment:', '  sdk: ">=3.0.0 <4.0.0"', '  flutter: ">=3.24.0"',
    'dependencies:', '  flutter:', '    sdk: flutter', '  provider: ^6.1.0', '  local_helper:', '    path: packages/helper',
    'dev_dependencies:', '  flutter_test:', '    sdk: flutter',
    'flutter:', '  uses-material-design: true', '  assets:', '    - assets/images/', '  fonts:', '    - family: Sample'
  ].join('\n'))
  file(base, `${prefix}pubspec.lock`, 'packages:\n  provider:\n    source: hosted\nsdks:\n  dart: ">=3.0.0 <4.0.0"\n  flutter: ">=3.24.0"\n')
  file(base, `${prefix}.dart_tool/package_config.json`, JSON.stringify({
    configVersion: 2,
    packages: [
      { name: 'provider', rootUri: '../hosted/pub.dev/provider-6.1.0' },
      { name: 'local_helper', rootUri: '../packages/helper' }
    ]
  }))
  fs.mkdirSync(join(base, prefix, 'hosted/pub.dev/provider-6.1.0'), { recursive: true })
  fs.mkdirSync(join(base, prefix, 'packages/helper'), { recursive: true })
  file(base, `${prefix}.metadata`, 'project_type: app\nplatforms: true\nandroid: true\nweb: true\nwindows: true\n')
  file(base, `${prefix}analysis_options.yaml`, 'include: package:flutter_lints/flutter.yaml\n')
  file(base, `${prefix}lib/main.dart`, "void main() { print('app'); }\n")
  file(base, `${prefix}test/widget_test.dart`, 'import \'package:flutter_test/flutter_test.dart\';\n')
  file(base, `${prefix}integration_test/app_test.dart`, 'import \'package:integration_test/integration_test.dart\';\n')
  for (const platform of ['android', 'web', 'windows']) file(base, `${prefix}${platform}/placeholder.txt`, '')
}

describe('bounded Flutter/Dart project metadata', () => {
  it.each(['{', '[]', '{}', '{"configVersion":2}', '{"configVersion":2,"packages":{}}', '{"configVersion":1,"packages":[]}'])('does not report malformed package configuration as ready: %s', (contents) => {
    const base = root()
    file(base, 'pubspec.yaml', 'name: app\ndependencies:\n  flutter:\n    sdk: flutter\n')
    file(base, '.dart_tool/package_config.json', contents)
    expect(readFlutterProject(base, '')!.packageConfig).toMatchObject({ present: true, parsed: false, packages: 0 })
  })

  it('recognizes real local SDK/cache file URIs without reading external package contents', () => {
    const base = root(); const cache = root(); app(base)
    const provider = join(cache, 'provider'); fs.mkdirSync(provider)
    file(base, '.dart_tool/package_config.json', JSON.stringify({ configVersion: 2, packages: [
      { name: 'provider', rootUri: pathToFileURL(provider).href },
      { name: 'local_helper', rootUri: '../packages/helper' }
    ] }))
    expect(readFlutterProject(base, '')!.packageConfig).toMatchObject({ packages: 2, unavailableRoots: 0, missingPackages: [] })
    fs.symlinkSync(provider, join(cache, 'linked'), process.platform === 'win32' ? 'junction' : 'dir')
    file(base, '.dart_tool/package_config.json', JSON.stringify({ configVersion: 2, packages: [
      { name: 'provider', rootUri: pathToFileURL(join(cache, 'linked')).href },
      { name: 'local_helper', rootUri: 'file://remote-server/share/package' },
      { name: 'web', rootUri: 'https://example.invalid/package' }
    ] }))
    expect(readFlutterProject(base, '')!.packageConfig).toMatchObject({ packages: 0, unavailableRoots: 3, missingPackages: ['local_helper', 'provider'] })
  })

  it('classifies a Flutter application and separates lockfile state from package-config roots', () => {
    const base = root(); app(base)
    const parsed = readFlutterProject(base, '')!
    if (process.env.SXCLAW_FLUTTER_DEBUG === '1') console.log('FLUTTER_APP_PARSED', JSON.stringify(parsed, null, 2))
    expect(flutterProjectSummarySchema.safeParse(parsed).success).toBe(true)
    expect(parsed).toMatchObject({
      kind: 'flutter-application', state: 'static', name: 'sample_app', version: '1.2.3',
      environment: { dart: '>=3.0.0 <4.0.0', flutter: '>=3.24.0' },
      lock: { present: true, parsed: true, packages: 1, dartSdk: '>=3.0.0 <4.0.0', flutterSdk: '>=3.24.0' },
      packageConfig: { present: true, parsed: true, version: 2, packages: 2, missingPackages: [], unavailableRoots: 0 },
      platforms: ['android', 'web', 'windows'],
      sourceRoots: ['lib', 'test', 'integration_test'], entryCandidates: ['lib/main.dart'],
      metadata: { present: true, parsed: true, projectType: 'app', platforms: ['android', 'web', 'windows'] },
      analysisOptions: { present: true, parsed: true, includes: ['package:flutter_lints/flutter.yaml'] }
    })
    expect(parsed.dependencies.find((entry) => entry.name === 'flutter')).toMatchObject({ scope: 'regular', source: 'sdk' })
    expect(parsed.dependencies.find((entry) => entry.name === 'provider')).toMatchObject({ source: 'hosted', version: '^6.1.0' })
    expect(parsed.dependencies.find((entry) => entry.name === 'local_helper')).toMatchObject({ source: 'path', path: 'packages/helper' })
    expect(parsed.dependencies.find((entry) => entry.name === 'flutter_test')).toMatchObject({ scope: 'dev', source: 'sdk' })
    expect(parsed.assets).toEqual(['assets/images/']); expect(parsed.fonts).toEqual(['Sample'])
    expect(parsed.dartFiles).toEqual(['lib/main.dart', 'test/widget_test.dart', 'integration_test/app_test.dart'])
    expect(parsed.notes.join(' ')).toContain('Passive pubspec/package metadata')
  })

  it('distinguishes plugin, package and standalone Dart projects without inventing an entry point', () => {
    const base = root()
    file(base, 'plugin/pubspec.yaml', 'name: sample_plugin\nenvironment:\n  sdk: ">=3.0.0 <4.0.0"\nflutter:\n  plugin:\n    platforms:\n      android:\n        package: com.example\n')
    file(base, 'plain/pubspec.yaml', 'name: plain_package\nenvironment:\n  sdk: ">=3.0.0 <4.0.0"\n')
    file(base, 'console/pubspec.yaml', 'name: console_package\nenvironment:\n  sdk: ">=3.0.0 <4.0.0"\nexecutables:\n  cli:\n')
    file(base, 'console/bin/cli.dart', 'void main() {}\n')
    expect(readFlutterProject(base, 'plugin')!.kind).toBe('flutter-plugin')
    expect(readFlutterProject(base, 'plugin')!.pluginPlatforms).toEqual(['android'])
    expect(readFlutterProject(base, 'plain')!.kind).toBe('dart-package')
    const consoleProject = readFlutterProject(base, 'console')!
    expect(consoleProject.kind).toBe('dart-console-package'); expect(consoleProject.entryCandidates).toEqual(['bin/cli.dart'])
  })

  it('reports malformed YAML and unsafe/unavailable dependency state without executing or exposing paths', () => {
    const base = root()
    file(base, 'pubspec.yaml', 'name: broken\n\ndependencies: [unclosed\n  sdk: flutter')
    file(base, 'pubspec.lock', 'packages: [unclosed')
    file(base, '.dart_tool/package_config.json', '{"configVersion":2,"packages":[{"name":"provider","rootUri":"../../outside"}]}')
    const parsed = readFlutterProject(base, '')!
    expect(parsed.kind).toBe('dart-package'); expect(parsed.state).toBe('invalid')
    expect(parsed.dependencies).toEqual([])
    expect(parsed.lock).toMatchObject({ present: true, parsed: false })
    expect(parsed.packageConfig).toMatchObject({ present: true, parsed: true, unavailableRoots: 1, missingPackages: [] })
    expect(parsed.notes.join(' ')).toContain('invalid YAML')
  })

  it('refuses escaping/symlinked metadata and identifies missing package roots', async () => {
    const base = root(); const outside = root(); app(base); app(outside)
    fs.symlinkSync(outside, join(base, 'linked'), process.platform === 'win32' ? 'junction' : 'dir')
    expect(readFlutterProject(base, 'linked')).toBeNull()
    file(base, 'pubspec.yaml', 'name: app\nenvironment:\n  sdk: ">=3.0.0 <4.0.0"\ndependencies:\n  provider: ^6.1.0\n  outside:\n    path: ../outside\n')
    file(base, '.dart_tool/package_config.json', JSON.stringify({ configVersion: 2, packages: [{ name: 'provider', rootUri: '../hosted/missing' }] }))
    const parsed = readFlutterProject(base, '')!
    expect(parsed.packageConfig).toMatchObject({ packages: 0, missingPackages: ['outside', 'provider'], unavailableRoots: 1 })
    expect(parsed.dependencies.find((entry) => entry.name === 'outside')!.path).toBeNull()
    expect(parsed.notes.join(' ')).toContain('unsafe, outside or linked path declaration')
  })

  it('bounds discovery and source lists; malformed projects remain discoverable diagnostics', () => {
    const base = root(); app(base, 'flutter_app/')
    file(base, 'plain/pubspec.yaml', 'name: plain_package\nenvironment:\n  sdk: ">=3.0.0 <4.0.0"\n')
    file(base, 'broken/pubspec.yaml', 'name: broken\n  invalid: [')
    file(base, 'node_modules/hidden/pubspec.yaml', 'name: hidden\n')
    expect(discoverFlutterProjects(base)).toEqual(['broken', 'flutter_app', 'plain'])
    const many = root()
    for (let index = 0; index < FLUTTER_MODEL_LIMITS.projects + 3; index += 1) file(many, `p${index}/pubspec.yaml`, 'name: many\n')
    expect(discoverFlutterProjects(many)).toHaveLength(FLUTTER_MODEL_LIMITS.projects)
  })

  it('marks oversized or over-enumerated metadata partial without truncating silently', () => {
    const base = root()
    file(base, 'pubspec.yaml', `name: large\nenvironment:\n  sdk: ">=3.0.0 <4.0.0"\nflutter:\n  assets:\n${Array.from({ length: FLUTTER_MODEL_LIMITS.assets + 10 }, (_, index) => `    - assets/${index}/`).join('\n')}\n`)
    const parsed = readFlutterProject(base, '')!
    expect(parsed.assets).toHaveLength(FLUTTER_MODEL_LIMITS.assets)
    expect(parsed.state).toBe('partial')
    expect(parsed.notes.join(' ')).toContain('asset declaration limit')
  })
})
