import * as fs from 'node:fs'
import { linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve as absolute } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  parseDotnetVersion, parseGlobalJson, parseSdkInstallations,
  readDotnetRestoreState, readGlobalJsonForProject, resolveDotnetSdk
} from './dotnet-sdk'

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return { ...actual, openSync: vi.fn(actual.openSync), readSync: vi.fn(actual.readSync), lstatSync: vi.fn(actual.lstatSync) }
})
const roots: string[] = []
afterEach(() => {
  vi.clearAllMocks()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
})

function workspace(): string {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'sxclaw-w-dotnet-sdk-'))
  roots.push(root)
  mkdirSync(join(root, 'src', 'App'), { recursive: true })
  writeFileSync(join(root, 'src', 'App', 'App.csproj'), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net9.0</TargetFramework></PropertyGroup></Project>')
  return root
}

const sdk = (version: string, path = `C:/dotnet/sdk/${version}`): { version: string; path: string } => ({ version, path })

describe('SDK list and global.json parsing', () => {
  test('parses the real dotnet --list-sdks shape and ignores noise', () => {
    expect(parseSdkInstallations([
      '9.0.101 [C:\\Program Files\\dotnet\\sdk]',
      '8.0.404 [C:\\Program Files\\dotnet\\sdk]',
      '9.0.101 [C:\\Program Files\\dotnet\\sdk]',
      'No SDKs were found.',
      ''
    ].join('\n'))).toEqual([
      { version: '9.0.101', path: 'C:\\Program Files\\dotnet\\sdk' },
      { version: '8.0.404', path: 'C:\\Program Files\\dotnet\\sdk' }
    ])
  })

  test('parses stable and prerelease versions', () => {
    expect(parseDotnetVersion('9.0.100')).toMatchObject({ major: 9, minor: 0, patch: 100, prerelease: null })
    expect(parseDotnetVersion('10.0.100-preview.3.25201.16')).toMatchObject({ major: 10, minor: 0, patch: 100, prerelease: 'preview.3.25201.16' })
    expect(parseDotnetVersion('9.0')).toBeNull()
    expect(parseDotnetVersion('latest')).toBeNull()
  })

  test('reads a bounded global.json and refuses malformed or unsupported fields', () => {
    expect(parseGlobalJson(JSON.stringify({ sdk: { version: '9.0.100', rollForward: 'latestFeature', allowPrerelease: true } }), 'global.json')).toEqual({
      value: { file: 'global.json', version: '9.0.100', rollForward: 'latestFeature', allowPrerelease: true },
      error: null
    })
    expect(parseGlobalJson('{', 'global.json').error).toContain('not valid JSON')
    expect(parseGlobalJson(JSON.stringify({ sdk: { version: 'latest' } }), 'global.json').error).toContain('not a valid SDK version')
    expect(parseGlobalJson(JSON.stringify({ sdk: { version: '9.0.100', rollForward: 'sometimes' } }), 'global.json').error).toContain('rollForward')
    expect(parseGlobalJson(JSON.stringify({ sdk: { version: '9.0.100', allowPrerelease: 'yes' } }), 'global.json').error).toContain('boolean')
  })

  test('rejects unsupported config fields and duplicate properties without echoing their contents', () => {
    const marker = 'private-feed-secret-marker'
    const cases = [
      JSON.stringify({ sdk: { version: '9.0.100', paths: [marker] } }),
      JSON.stringify({ sdk: { version: '9.0.100', [marker]: true } }),
      JSON.stringify({ sdk: { version: '9.0.100' }, 'msbuild-sdks': { [marker]: '1.0.0' } }),
      JSON.stringify({ sdk: { allowPrerelease: false } }),
      '{"sdk":{"version":"9.0.100","version":"10.0.100"}}',
      '{"sdk":{"version":"9.0.100","ver\\u0073ion":"10.0.100"}}',
      '{"sdk":{"version":"9.0.100"},"sdk":{"version":"10.0.100"}}'
    ]
    for (const text of cases) {
      const result = parseGlobalJson(text, 'global.json')
      expect(result.value).toBeNull()
      expect(result.error).toMatch(/unsupported/)
      expect(JSON.stringify(result)).not.toContain(marker)
    }
  })

  test('accepts case-insensitive policy names and rejects malformed SDK identifiers', () => {
    expect(parseGlobalJson('{"sdk":{"version":"9.0.100","rollForward":"LATESTFEATURE"}}', 'global.json').value).toMatchObject({ rollForward: 'latestFeature', allowPrerelease: true })
    for (const version of ['09.0.100', '9.00.100', '9.0.0100', '9.0.100-preview..1', '9.0.100-preview.01']) expect(parseDotnetVersion(version)).toBeNull()
  })

  test('finds the nearest global.json from project directory up to workspace root', () => {
    const root = workspace()
    writeFileSync(join(root, 'global.json'), JSON.stringify({ sdk: { version: '9.0.100' } }))
    const found = readGlobalJsonForProject(root, 'src/App/App.csproj')
    expect(found.file).toBe('global.json')
    expect(found.globalJson?.version).toBe('9.0.100')
    const nested = readGlobalJsonForProject(root, 'src')
    expect(nested.file).toBe('global.json')
    writeFileSync(join(root, 'src', 'global.json'), JSON.stringify({ sdk: { version: '8.0.400', rollForward: 'feature' } }))
    expect(readGlobalJsonForProject(root, 'src/App/App.csproj').globalJson?.version).toBe('8.0.400')
    expect(readGlobalJsonForProject(root, 'src/App/App.csproj').file).toBe('src/global.json')
  })
})

describe('SDK selection', () => {
  const resolve = (root: string, installed: readonly { version: string; path: string }[]) => resolveDotnetSdk({
    workspaceRoot: root,
    project: 'src/App/App.csproj',
    dotnetPath: 'C:/Program Files/dotnet/dotnet.exe',
    launcherVersion: '9.0.101',
    installedSdks: installed,
    runtimeCount: 1
  })

  test('a runtime-only installation is never SDK-ready', () => {
    const root = workspace()
    const result = resolve(root, [])
    expect(result.state).toBe('runtime-only')
    expect(result.buildReady).toBe(false)
    expect(result.runReady).toBe(true)
  })

  test('without global.json chooses the highest installed SDK', () => {
    const root = workspace()
    const result = resolve(root, [sdk('8.0.404'), sdk('9.0.101'), sdk('9.0.200')])
    expect(result.state).toBe('sdk-ready')
    expect(result.selectedSdk?.version).toBe('9.0.200')
    expect(result.selectedBy).toBe('latest-installed')
    expect(result.buildReady).toBe(true)
  })

  test('global.json default patch roll-forward stays in the requested feature band', () => {
    const root = workspace()
    writeFileSync(join(root, 'global.json'), JSON.stringify({ sdk: { version: '9.0.100' } }))
    const result = resolve(root, [sdk('9.0.101'), sdk('9.0.200'), sdk('8.0.404')])
    expect(result.state).toBe('sdk-ready')
    expect(result.selectedSdk?.version).toBe('9.0.101')
    expect(result.selectedBy).toBe('global-json')
  })

  test('non-latest policies prefer the nearest eligible band; latest policies prefer the highest', () => {
    const root = workspace()
    const cases = [
      ['patch', '9.0.100'], ['latestPatch', '9.0.109'], ['disable', '9.0.100'],
      ['feature', '9.0.109'], ['latestFeature', '9.0.309'],
      ['minor', '9.0.109'], ['latestMinor', '9.2.209'],
      ['major', '9.0.109'], ['latestMajor', '11.0.100']
    ] as const
    const installed = ['11.0.100', '9.2.209', '9.0.309', '9.0.200', '9.0.100', '9.0.109', '10.0.100'].map((version) => sdk(version))
    for (const [rollForward, expected] of cases) {
      writeFileSync(join(root, 'global.json'), JSON.stringify({ sdk: { version: '9.0.100', rollForward } }))
      const result = resolve(root, installed)
      expect(result.state).toBe('sdk-ready')
      expect(result.selectedSdk?.version, rollForward).toBe(expected)
    }
  })

  test('fallback advances to the nearest feature, minor and major and never rolls back', () => {
    const root = workspace()
    const cases = [
      { rollForward: 'patch', versions: ['9.0.199', '9.0.202'], expected: '9.0.202' },
      { rollForward: 'latestPatch', versions: ['9.0.200', '9.0.300'], expected: null },
      { rollForward: 'feature', versions: ['9.0.200', '9.0.300', '9.0.308', '9.0.405'], expected: '9.0.308' },
      { rollForward: 'minor', versions: ['9.0.200', '9.1.100', '9.1.109', '9.1.209', '9.2.100'], expected: '9.1.109' },
      { rollForward: 'major', versions: ['9.0.200', '10.0.100', '10.0.109', '10.1.100', '11.0.100'], expected: '10.0.109' },
      { rollForward: 'feature', versions: ['9.0.200', '9.1.100'], expected: null },
      { rollForward: 'minor', versions: ['9.0.200', '10.0.100'], expected: null }
    ]
    for (const { rollForward, versions, expected } of cases) {
      writeFileSync(join(root, 'global.json'), JSON.stringify({ sdk: { version: '9.0.201', rollForward } }))
      const result = resolve(root, versions.map((version) => sdk(version)))
      expect(result.selectedSdk?.version ?? null, rollForward).toBe(expected)
      expect(result.buildReady).toBe(expected !== null)
    }
  })

  test('disable requires the exact requested SDK and refuses rather than override', () => {
    const root = workspace()
    writeFileSync(join(root, 'global.json'), JSON.stringify({ sdk: { version: '9.0.100', rollForward: 'disable' } }))
    const result = resolve(root, [sdk('9.0.101')])
    expect(result.state).toBe('global-json-sdk-missing')
    expect(result.buildReady).toBe(false)
    expect(result.reason).toContain('does not override')
  })

  test('CLI defaults to prereleases and honors false for stable requests', () => {
    const root = workspace()
    const installed = [sdk('9.0.100'), sdk('10.0.100-preview.1.1')]
    writeFileSync(join(root, 'global.json'), JSON.stringify({ sdk: { version: '9.0.100', rollForward: 'latestMajor' } }))
    expect(resolve(root, installed).selectedSdk?.version).toBe('10.0.100-preview.1.1')
    writeFileSync(join(root, 'global.json'), JSON.stringify({ sdk: { version: '9.0.100', rollForward: 'latestMajor', allowPrerelease: false } }))
    expect(resolve(root, installed).selectedSdk?.version).toBe('9.0.100')
    expect(resolve(root, [sdk('10.0.100-preview.1.1')]).state).toBe('global-json-sdk-missing')
  })

  test('an explicit preview request overrides allowPrerelease false exactly like hostfxr', () => {
    const root = workspace()
    // dotnet/runtime v9.0.7 sdk_resolver.cpp:174-177,349-352.
    writeFileSync(join(root, 'global.json'), JSON.stringify({ sdk: { version: '10.0.100-preview.1.1', allowPrerelease: false } }))
    const result = resolve(root, [sdk('10.0.100-preview.1.1')])
    expect(result.selectedSdk?.version).toBe('10.0.100-preview.1.1')
    expect(result.globalJson?.allowPrerelease).toBe(true)
  })

  test('prerelease identifiers use numeric and ASCII precedence, not locale ordering', () => {
    const root = workspace()
    writeFileSync(join(root, 'global.json'), JSON.stringify({ sdk: { version: '10.0.100-preview.1', rollForward: 'latestPatch' } }))
    expect(resolve(root, ['10.0.100-preview.2', '10.0.100-preview.10'].map((version) => sdk(version))).selectedSdk?.version).toBe('10.0.100-preview.10')
    writeFileSync(join(root, 'global.json'), JSON.stringify({ sdk: { version: '10.0.100-A', rollForward: 'latestPatch' } }))
    expect(resolve(root, ['10.0.100-Z', '10.0.100-a'].map((version) => sdk(version))).selectedSdk?.version).toBe('10.0.100-a')
    expect(resolve(root, ['10.0.100-preview.10', '10.0.100'].map((version) => sdk(version))).selectedSdk?.version).toBe('10.0.100')
  })

  test('SDK readiness refuses unsupported host-affecting fields instead of using installed defaults', () => {
    const root = workspace()
    writeFileSync(join(root, 'global.json'), '{"sdk":{"version":"9.0.100","paths":["private-sdk-path"]}}')
    const result = resolve(root, [sdk('9.0.100')])
    expect(result).toMatchObject({ state: 'global-json-invalid', buildReady: false, selectedSdk: null })
    expect(result.reason).toContain('unsupported sdk fields')
    expect(JSON.stringify(result)).not.toContain('private-sdk-path')
  })

  test('malformed global.json or missing launcher refuses with an exact state', () => {
    const root = workspace()
    writeFileSync(join(root, 'global.json'), '{')
    expect(resolve(root, [sdk('9.0.100')]).state).toBe('global-json-invalid')
    const missing = resolveDotnetSdk({ workspaceRoot: root, project: '', dotnetPath: null, launcherVersion: null, installedSdks: [], runtimeCount: 0 })
    expect(missing.state).toBe('launcher-missing')
    expect(missing.runReady).toBe(false)
  })
})

describe('canonical bounded metadata reads', () => {
  test('refuses an outside ancestor global.json without reading it; a nearer config wins', () => {
    const parent = workspace()
    const root = join(parent, 'child')
    mkdirSync(root)
    writeFileSync(join(root, 'App.csproj'), '<Project/>')
    writeFileSync(join(parent, 'global.json'), 'external-secret-not-json')
    vi.mocked(fs.openSync).mockClear()
    const result = resolveDotnetSdk({ workspaceRoot: root, project: 'App.csproj', dotnetPath: 'dotnet', launcherVersion: '9.0.7', installedSdks: [sdk('9.0.100')], runtimeCount: 1 })
    expect(result.state).toBe('global-json-invalid')
    expect(result.buildReady).toBe(false)
    expect(result.reason).toContain('ancestor global.json outside the workspace')
    expect(JSON.stringify(result)).not.toContain('external-secret')
    expect(fs.openSync).not.toHaveBeenCalled()
    writeFileSync(join(root, 'global.json'), '{"sdk":{"version":"9.0.100"}}')
    expect(readGlobalJsonForProject(root, 'App.csproj').globalJson?.version).toBe('9.0.100')
    expect(vi.mocked(fs.openSync).mock.calls.every(([path]) => absolute(String(path)) === absolute(join(root, 'global.json')))).toBe(true)
  })

  test('access-denied ancestor lookup refuses readiness without exposing OS error details', () => {
    const root = workspace()
    const original = vi.mocked(fs.lstatSync).getMockImplementation()!
    vi.mocked(fs.lstatSync).mockImplementation(((...args: Parameters<typeof fs.lstatSync>) => {
      if (absolute(String(args[0])) === absolute(join(root, '..', 'global.json'))) {
        throw Object.assign(new Error('private-system-error'), { code: 'EACCES' })
      }
      return Reflect.apply(original, undefined, args)
    }) as typeof fs.lstatSync)
    try {
      expect(readGlobalJsonForProject(root, '')).toMatchObject({ globalJson: null, error: 'Metadata could not be inspected safely.' })
      expect(fs.openSync).not.toHaveBeenCalled()
    } finally { vi.mocked(fs.lstatSync).mockImplementation(original) }
  })

  test('refuses malformed UTF-8 and absolute path forms', () => {
    const root = workspace()
    writeFileSync(join(root, 'global.json'), Buffer.from([0xc3, 0x28]))
    expect(readGlobalJsonForProject(root, '').error).toContain('valid UTF-8')
    for (const path of ['/', '\\\\', 'C:/', '../src/App/App.csproj', 'src/App/file.csproj:stream', 'src/App./App.csproj']) {
      expect(readGlobalJsonForProject(root, path).error).toContain('workspace-relative')
      expect(readDotnetRestoreState(root, path).assetsPresent).toBe(false)
    }
  })

  test('rejects junctions in project/metadata ancestors and linked workspace roots', () => {
    const root = workspace()
    const outside = workspace()
    writeFileSync(join(outside, 'global.json'), '{"sdk":{"version":"9.0.100"}}')
    symlinkSync(outside, join(root, 'linked'), 'junction')
    expect(readGlobalJsonForProject(root, 'linked/src/App/App.csproj').error).toMatch(/symbolic link\/junction/)
    expect(readGlobalJsonForProject(join(root, 'linked'), 'src/App/App.csproj').error).toMatch(/canonical|symbolic/)
    expect(readDotnetRestoreState(root, 'linked/src/App/App.csproj').assetsPresent).toBe(false)
    symlinkSync(outside, join(root, 'global.json'), 'junction')
    expect(readGlobalJsonForProject(root, 'src/App/App.csproj').error).toMatch(/symbolic link\/junction/)
    expect(fs.openSync).not.toHaveBeenCalled()
  })

  test('rejects hard-linked metadata and non-files before opening', () => {
    const root = workspace()
    const outside = workspace()
    const source = join(outside, 'private.json')
    writeFileSync(source, '{"sdk":{"version":"9.0.100"}}')
    linkSync(source, join(root, 'global.json'))
    expect(readGlobalJsonForProject(root, '').error).toMatch(/Hard-linked/)
    mkdirSync(join(root, 'src', 'App', 'NuGet.config'))
    const restore = readDotnetRestoreState(root, 'src/App/App.csproj')
    expect(restore.workspaceNugetConfig).toBeNull()
    expect(restore.notes.join(' ')).toContain('regular file')
    expect(fs.openSync).not.toHaveBeenCalled()
  })

  test('rejects oversized global and NuGet files without opening or leaking contents', () => {
    const root = workspace()
    const text = 'SECRET'.repeat(24_000)
    writeFileSync(join(root, 'global.json'), text)
    writeFileSync(join(root, 'src', 'App', 'NuGet.config'), text)
    expect(readGlobalJsonForProject(root, '').error).toContain('128 KiB')
    const restore = readDotnetRestoreState(root, 'src/App/App.csproj')
    expect(restore.notes.join(' ')).toContain('128 KiB')
    expect(JSON.stringify(restore)).not.toContain('SECRET')
    expect(fs.openSync).not.toHaveBeenCalled()
  })

  test('refuses linked restore assets/config and missing project ancestors safely', () => {
    const root = workspace()
    const outside = workspace()
    const project = 'src/App/App.csproj'
    writeFileSync(join(outside, 'project.assets.json'), '{}')
    symlinkSync(outside, join(root, 'src', 'App', 'obj'), 'junction')
    symlinkSync(outside, join(root, 'src', 'App', 'NuGet.config'), 'junction')
    expect(readDotnetRestoreState(root, project)).toMatchObject({ assetsPresent: false, workspaceNugetConfig: null, localSourceCount: 0, remoteSourceCount: 0 })
    expect(readGlobalJsonForProject(root, 'missing/App.csproj').error).toContain('does not exist')
    expect(readGlobalJsonForProject(root, '../App.csproj').error).toContain('workspace-relative')
    expect(fs.openSync).not.toHaveBeenCalled()
  })

  test('detects a file replacement at open before reading its descriptor', () => {
    const root = workspace()
    const file = join(root, 'global.json')
    writeFileSync(file, '{"sdk":{"version":"9.0.100"}}')
    const actualOpen = vi.mocked(fs.openSync).getMockImplementation()!
    vi.mocked(fs.openSync).mockImplementationOnce(((path, flags, mode) => {
      rmSync(file)
      writeFileSync(file, '{"sdk":{"version":"10.0.100"}}')
      return actualOpen(path, flags, mode)
    }) as typeof fs.openSync)
    expect(readGlobalJsonForProject(root, '').error).toContain('changed while opening')
    expect(fs.readSync).not.toHaveBeenCalled()
  })

  test('detects growth during a bounded descriptor read and discards the result', () => {
    const root = workspace()
    const file = join(root, 'global.json')
    writeFileSync(file, '{"sdk":{"version":"9.0.100"}}')
    const actualRead = vi.mocked(fs.readSync).getMockImplementation()!
    vi.mocked(fs.readSync).mockImplementationOnce(((...args: Parameters<typeof fs.readSync>) => {
      const count = Reflect.apply(actualRead, undefined, args) as number
      writeFileSync(file, 'x'.repeat(200_000))
      return count
    }) as typeof fs.readSync)
    expect(readGlobalJsonForProject(root, '').error).toContain('changed while reading')
  })
})

describe('restore state', () => {
  test('counts only packageSources, excludes credentials/comments, and honors clear/remove', () => {
    const root = workspace()
    const path = join(root, 'src', 'App', 'NuGet.config')
    writeFileSync(path, `<configuration>
      <packageSources><add key="old" value="https://old.example"/><clear/>
        <add value='https://private.example/v3/index.json' key='private'/>
        <add key="local" value="C:\\packages"/><add key="deleted" value="https://deleted.example"/><remove key="deleted"/>
        <!-- <add key="commented" value="https://comment.example"/> -->
      </packageSources>
      <packageSourceCredentials><private><add key="Username" value="private-user"/><add key="ClearTextPassword" value="private-secret"/></private></packageSourceCredentials>
      <config><add key="globalPackagesFolder" value="C:\\cache"/></config>
    </configuration>`)
    const result = readDotnetRestoreState(root, 'src/App/App.csproj')
    expect(result).toMatchObject({ localSourceCount: 1, remoteSourceCount: 1 })
    for (const value of ['private-user', 'private-secret', 'private.example', 'C:\\packages', 'C:\\cache']) expect(JSON.stringify(result)).not.toContain(value)
    expect(result.notes.join(' ')).toContain('ancestor/user/global feeds are not evaluated')
  })

  test('does not resolve NuGet entities or read ancestor configuration', () => {
    const root = workspace()
    writeFileSync(join(root, 'NuGet.config'), '<configuration><packageSources><add key="external" value="https://external.example"/></packageSources></configuration>')
    expect(readDotnetRestoreState(root, 'src/App/App.csproj').remoteSourceCount).toBe(0)
    writeFileSync(join(root, 'src', 'App', 'NuGet.config'), '<!DOCTYPE configuration [<!ENTITY secret SYSTEM "file:///private">]><configuration/>')
    const result = readDotnetRestoreState(root, 'src/App/App.csproj')
    expect(result.notes.join(' ')).toContain('DTD/entity')
    expect(JSON.stringify(result)).not.toContain('file:///private')
    expect(result.remoteSourceCount).toBe(0)
  })

  test('distinguishes assets-present, restore-required and feed counts without returning URLs', () => {
    const root = workspace()
    const project = 'src/App/App.csproj'
    expect(readDotnetRestoreState(root, project, 2)).toMatchObject({
      assetsPresent: false,
      state: 'restore-required',
      localSourceCount: 0,
      remoteSourceCount: 0
    })
    mkdirSync(join(root, 'src', 'App', 'obj'), { recursive: true })
    writeFileSync(join(root, 'src', 'App', 'obj', 'project.assets.json'), '{}')
    writeFileSync(join(root, 'src', 'App', 'NuGet.config'), '<configuration><packageSources><add key="local" value="C:\\packages"/><add key="remote" value="https://api.nuget.org/v3/index.json"/></packageSources></configuration>')
    const withAssets = readDotnetRestoreState(root, project, 2)
    expect(withAssets).toMatchObject({
      assetsPresent: true,
      assetsPath: 'src/App/obj/project.assets.json',
      workspaceNugetConfig: 'src/App/NuGet.config',
      localSourceCount: 1,
      remoteSourceCount: 1,
      state: 'assets-present'
    })
    expect(JSON.stringify(withAssets)).not.toContain('api.nuget.org')
    expect(JSON.stringify(withAssets)).not.toContain('C:\\\\packages')
  })
})
