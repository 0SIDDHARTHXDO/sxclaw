import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { cmakePresetCatalogSchema } from '@openassist/shared-contracts'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { existsSync as exists } from 'node:fs'
import {
  CmakePresetError, parseCmakeListPresets, planCmakePresetExecution, publicCmakePresetCatalog,
  readCmakePresets, resolveCmakePreset, selectedConfigurePreset, verifyConfiguredPreset
} from './cmake-presets'
import { defaultDevelopmentPreferences } from './development-preferences'

const roots: string[] = []
const workspace = (): string => { const root = mkdtempSync(join(tmpdir(), 'sxclaw-u-preset-')); roots.push(root); return root }
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) })
const put = (root: string, name: string, value: unknown): void => { writeFileSync(join(root, name), JSON.stringify(value)) }
const code = (action: () => unknown): string => {
  try { action(); throw new Error('expected a typed preset failure') }
  catch (error) { expect(error).toBeInstanceOf(CmakePresetError); return (error as CmakePresetError).code }
}
const base = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  version: 6,
  configurePresets: [{ name: 'dev', displayName: 'Development', generator: 'Ninja', binaryDir: '${sourceDir}/build/${presetName}', cacheVariables: { CMAKE_BUILD_TYPE: 'Debug', SECRET_SHAPED_VALUE: 'do-not-expose' } }],
  ...overrides
})

describe('CMake preset metadata subset (passive)', () => {
  it('discovers configure/build/test presets and user presets without executing anything', () => {
    const root = workspace(); put(root, 'CMakePresets.json', base({
      buildPresets: [{ name: 'dev-build', configurePreset: 'dev' }],
      testPresets: [{ name: 'dev-test', configurePreset: 'dev', output: { outputOnFailure: true } }]
    }))
    put(root, 'CMakeUserPresets.json', { version: 6, configurePresets: [{ name: 'local', inherits: 'dev', binaryDir: '${sourceDir}/build/local' }] })
    const model = readCmakePresets(root, '')
    expect(model.files).toEqual(['CMakePresets.json', 'CMakeUserPresets.json'])
    expect(model.configure.map((preset) => preset.name)).toEqual(['dev', 'local'])
    expect(model.build[0]?.configurePreset).toBe('dev')
    expect(model.test[0]?.name).toBe('dev-test')
    expect(publicCmakePresetCatalog(model).configure.find((preset) => preset.name === 'dev')?.configuration).toBe('Debug')
    expect(existsSync(join(root, 'build'))).toBe(false)
    const resolved = resolveCmakePreset(root, model, 'configure', 'local')
    expect(resolved.buildDirectoryRel).toBe('build/local')
    expect(resolved.generator).toBe('Ninja')
    expect(resolved.configuration).toBe('Debug')
  })

  it('merges a hidden base preset but refuses selecting the hidden preset directly', () => {
    const root = workspace(); put(root, 'CMakePresets.json', { version: 6, configurePresets: [
      { name: 'base', hidden: true, generator: 'Ninja', binaryDir: '${sourceDir}/build/base', cacheVariables: { CMAKE_BUILD_TYPE: 'Release' } },
      { name: 'child', inherits: 'base', binaryDir: '${sourceDir}/build/child' }
    ] })
    const model = readCmakePresets(root, '')
    expect(resolveCmakePreset(root, model, 'configure', 'child').configuration).toBe('Release')
    expect(code(() => resolveCmakePreset(root, model, 'configure', 'base'))).toBe('E-CMAKE-PRESET-HIDDEN')
  })

  it('refuses missing parents, cycles and excessive depth', () => {
    const missing = workspace(); put(missing, 'CMakePresets.json', { version: 6, configurePresets: [{ name: 'x', inherits: 'absent' }] })
    expect(code(() => resolveCmakePreset(missing, readCmakePresets(missing, ''), 'configure', 'x'))).toBe('E-CMAKE-PRESET-PARENT')
    const cycle = workspace(); put(cycle, 'CMakePresets.json', { version: 6, configurePresets: [{ name: 'a', inherits: 'b' }, { name: 'b', inherits: 'a' }] })
    expect(code(() => resolveCmakePreset(cycle, readCmakePresets(cycle, ''), 'configure', 'a'))).toBe('E-CMAKE-PRESET-CYCLE')
  })

  it('reports unsupported schema versions and unknown behavior fields instead of selecting them', () => {
    const newer = workspace(); put(newer, 'CMakePresets.json', { version: 11, configurePresets: [{ name: 'new', binaryDir: 'build/new' }] })
    const newerModel = readCmakePresets(newer, '')
    expect(newerModel.supported).toBe(false)
    expect(newerModel.configure[0]?.supported).toBe(false)
    expect(newerModel.notes.some((note) => /version 11/u.test(note))).toBe(true)
    expect(code(() => resolveCmakePreset(newer, newerModel, 'configure', 'new'))).toBe('E-CMAKE-PRESET-UNSUPPORTED')

    const unknown = workspace(); put(unknown, 'CMakePresets.json', { version: 6, configurePresets: [{ name: 'u', binaryDir: 'build/u', mysteryBuildFlag: true }] })
    const unknownModel = readCmakePresets(unknown, '')
    expect(unknownModel.configure[0]?.supported).toBe(false)
    expect(unknownModel.configure[0]?.notes.join(' ')).toContain('mysteryBuildFlag')
  })

  it('refuses environment-dependent build paths and escapes, while supporting verified macros', () => {
    const envMacro = workspace(); put(envMacro, 'CMakePresets.json', { version: 6, configurePresets: [{ name: 'env', binaryDir: '$penv{HOME}/build' }] })
    expect(code(() => resolveCmakePreset(envMacro, readCmakePresets(envMacro, ''), 'configure', 'env'))).toBe('E-CMAKE-PRESET-MACRO')
    const escape = workspace(); put(escape, 'CMakePresets.json', { version: 6, configurePresets: [{ name: 'out', binaryDir: '${sourceDir}/../outside' }] })
    expect(code(() => resolveCmakePreset(escape, readCmakePresets(escape, ''), 'configure', 'out'))).toBe('E-CMAKE-PRESET-PATH')
    const normal = workspace(); put(normal, 'CMakePresets.json', { version: 6, configurePresets: [{ name: 'p', binaryDir: '${sourceDir}/build/${presetName}' }] })
    expect(resolveCmakePreset(normal, readCmakePresets(normal, ''), 'configure', 'p').buildDirectoryRel).toBe('build/p')
  })

  it('keeps duplicate project/user names ambiguous and never overwrites a preset file', () => {
    const root = workspace(); put(root, 'CMakePresets.json', base())
    put(root, 'CMakeUserPresets.json', base())
    const before = readFileSync(join(root, 'CMakePresets.json'), 'utf8')
    const model = readCmakePresets(root, '')
    expect(model.configure.every((preset) => !preset.supported)).toBe(true)
    expect(model.notes.join(' ')).toContain('Duplicate configure preset')
    expect(code(() => resolveCmakePreset(root, model, 'configure', 'dev'))).toBe('E-CMAKE-PRESET-DUPLICATE')
    expect(readFileSync(join(root, 'CMakePresets.json'), 'utf8')).toBe(before)
  })

  it('exposes no environment or arbitrary cache values through the IPC catalog', () => {
    const root = workspace(); put(root, 'CMakePresets.json', { version: 6, configurePresets: [{
      name: 'dev', binaryDir: 'build/dev', environment: { TOKEN_VALUE: 'must-not-leak' },
      cacheVariables: { CMAKE_BUILD_TYPE: 'Debug', PRIVATE_PASSWORD: 'must-not-leak' }
    }] })
    const catalog = publicCmakePresetCatalog(readCmakePresets(root, ''))
    expect(JSON.stringify(catalog)).not.toContain('must-not-leak')
    expect(catalog.configure[0]?.environmentKeys).toBe(1)
    expect(catalog.configure[0]?.cacheVariableNames).toContain('CMAKE_BUILD_TYPE')
    expect(catalog.configure[0]?.cacheVariableNames).toContain('PRIVATE_PASSWORD')
  })

  it('refuses a build preset bound to a different configure preset and a compiler conflicting with the selected kit', () => {
    const root = workspace(); put(root, 'CMakePresets.json', { version: 6,
      configurePresets: [
        { name: 'dev', generator: 'Ninja', binaryDir: 'build/dev', cacheVariables: { CMAKE_BUILD_TYPE: 'Debug' } },
        { name: 'other', generator: 'Ninja', binaryDir: 'build/other', cacheVariables: { CMAKE_BUILD_TYPE: 'Debug' } },
        { name: 'pinned', generator: 'Ninja', binaryDir: 'build/pinned', cacheVariables: { CMAKE_BUILD_TYPE: 'Debug', CMAKE_CXX_COMPILER: 'C:/not-the-selected-kit/cl.exe' } }
      ],
      buildPresets: [{ name: 'other-build', configurePreset: 'other' }]
    })
    const model = readCmakePresets(root, '')
    const preferences = { ...defaultDevelopmentPreferences(), configurePreset: 'dev', buildPreset: 'other-build' }
    expect(code(() => planCmakePresetExecution(root, model, preferences, {}, 'build'))).toBe('E-CMAKE-PRESET-CONFLICT')
    const pinned = { ...defaultDevelopmentPreferences(), configurePreset: 'pinned', kit: 'msvc' as const }
    expect(code(() => planCmakePresetExecution(root, model, pinned, { CC: 'C:/selected/cl.exe', CXX: 'C:/selected/cl.exe' }, 'configure'))).toBe('E-CMAKE-PRESET-KIT')
    expect(selectedConfigurePreset(root, model, defaultDevelopmentPreferences())).toBeNull()
  })

  it('parses authoritative CMake --list-presets output and refuses malformed output', () => {
    expect(parseCmakeListPresets('configure', JSON.stringify({ configurePresets: ['a', 'b'] }))).toEqual(['a', 'b'])
    expect(parseCmakeListPresets('configure', 'Available configure presets:\n\n  "dev"\n  "release"\n')).toEqual(['dev', 'release'])
    expect(parseCmakeListPresets('build', JSON.stringify(['x']))).toEqual(['x'])
    expect(() => parseCmakeListPresets('test', '{}')).toThrow(CmakePresetError)
    expect(() => parseCmakeListPresets('configure', JSON.stringify({ configurePresets: ['has space'] }))).toThrow(CmakePresetError)
  })

  it('does not create a build directory merely by reading presets', () => {
    const root = workspace(); put(root, 'CMakePresets.json', base()); mkdirSync(join(root, 'src'))
    readCmakePresets(root, '')
    expect(existsSync(join(root, 'build'))).toBe(false)
  })

  it('rejects a cache owned by another source and a compiler that contradicts the selected kit', () => {
    const root = workspace(); put(root, 'CMakePresets.json', base())
    const model = readCmakePresets(root, '')
    const preset = resolveCmakePreset(root, model, 'configure', 'dev')
    mkdirSync(preset.buildDirectory, { recursive: true })
    const cache = (home: string, compiler = ''): string => [
      `CMAKE_HOME_DIRECTORY:INTERNAL=${home.replace(/\\/gu, '/')}`,
      'CMAKE_GENERATOR:INTERNAL=Ninja',
      'CMAKE_BUILD_TYPE:STRING=Debug',
      ...(compiler === '' ? [] : [`CMAKE_CXX_COMPILER:FILEPATH=${compiler}`])
    ].join('\n')
    writeFileSync(join(preset.buildDirectory, 'CMakeCache.txt'), cache('C:/other/source'))
    let caught: unknown
    try { verifyConfiguredPreset(root, preset, defaultDevelopmentPreferences(), {}, model.sourcePath) } catch (error) { caught = error }
    expect(caught).toBeInstanceOf(CmakePresetError)
    expect((caught as CmakePresetError).code).toBe('E-CMAKE-PRESET-STALE')

    writeFileSync(join(preset.buildDirectory, 'CMakeCache.txt'), cache(root, 'C:/other/cl.exe'))
    caught = undefined
    const preferences = { ...defaultDevelopmentPreferences(), kit: 'msvc' as const }
    try { verifyConfiguredPreset(root, preset, preferences, { CC: 'C:/selected/cl.exe', CXX: 'C:/selected/cl.exe' }, model.sourcePath) } catch (error) { caught = error }
    expect(caught).toBeInstanceOf(CmakePresetError)
    expect((caught as CmakePresetError).code).toBe('E-CMAKE-PRESET-KIT')
  })
})

describe('workspace preset includes',()=>{
  function nested(){
    const root=workspace()
    mkdirSync(join(root,'presets'))
    put(root,'presets/common.json',{version:10,configurePresets:[{
      name:'common',hidden:true,generator:'Visual Studio 17 2022',binaryDir:'${sourceDir}/out/${presetName}'
    }]})
    put(root,'presets/debug.json',{version:10,include:['common.json'],configurePresets:[{name:'local',inherits:'common'}]})
    put(root,'CMakePresets.json',{version:10,$comment:'UI fixture',include:['presets/debug.json','presets/common.json'],
      buildPresets:[{name:'compile',configurePreset:'local',configuration:'Debug',targets:['orders']}],
      testPresets:[{name:'check',configurePreset:'local',configuration:'Debug'}]})
    return root
  }
  it('resolves nested relative paths and de-duplicates a shared ancestor',()=>{
    const root=nested()
    const catalog=readCmakePresets(root,'')
    expect(cmakePresetCatalogSchema.parse(publicCmakePresetCatalog(catalog)).files).toHaveLength(3)
    expect(resolveCmakePreset(root,catalog,'configure','local').buildDirectoryRel).toBe('out/local')
    expect(resolveCmakePreset(root,catalog,'build','compile').configuration).toBe('Debug')
    expect(resolveCmakePreset(root,catalog,'test','check').configurePreset).toBe('local')
  })
  it('keeps earlier parents authoritative and never mutates their declared order',()=>{
    const root=workspace()
    put(root,'CMakePresets.json',{version:10,configurePresets:[
      {name:'a',hidden:true,binaryDir:'out/a'},{name:'b',hidden:true,binaryDir:'out/b'},
      {name:'app',inherits:['a','b']}
    ]})
    const catalog=readCmakePresets(root,'')
    expect(resolveCmakePreset(root,catalog,'configure','app').buildDirectoryRel).toBe('out/a')
    expect(catalog.configure.at(-1)?.inherits).toEqual(['a','b'])
  })
  it('rejects cycles, external paths, dynamic inputs and invisible base presets',()=>{
    const root=nested()
    put(root,'presets/common.json',{version:10,include:['../CMakePresets.json']})
    expect(code(()=>readCmakePresets(root,''))).toBe('E-CMAKE-PRESET-CYCLE')
    put(root,'CMakePresets.json',{version:10,include:['../outside.json']})
    expect(code(()=>readCmakePresets(root,''))).toBe('E-CMAKE-PRESET-PATH')
    put(root,'CMakePresets.json',{version:10,include:['$penv{USER}/private.json']})
    expect(code(()=>readCmakePresets(root,''))).toBe('E-CMAKE-PRESET-INCLUDE')
    put(root,'CMakePresets.json',{version:10,configurePresets:[{name:'project',inherits:'private'}]})
    put(root,'CMakeUserPresets.json',{version:10,configurePresets:[{name:'private',binaryDir:'out/private'}]})
    expect(code(()=>resolveCmakePreset(root,readCmakePresets(root,''),'configure','project'))).toBe('E-CMAKE-PRESET-PARENT')
  })
  it.runIf(process.env.SXCLAW_REAL_MSVC==='1')('compiles a multi-file MSVC project and tests the executable with CTest',()=>{
    const root=nested()
    writeFileSync(join(root,'CMakeLists.txt'),'cmake_minimum_required(VERSION 3.23)\nproject(OrderBook LANGUAGES CXX)\nadd_library(ledger ledger.cpp)\nadd_executable(orders main.cpp)\ntarget_link_libraries(orders PRIVATE ledger)\nenable_testing()\nadd_test(NAME aggregate COMMAND orders)\n')
    writeFileSync(join(root,'ledger.cpp'),'long total(int n){long s=0;for(int i=1;i<=n;i++) s+=i;return s;}')
    writeFileSync(join(root,'main.cpp'),'#include <iostream>\nlong total(int);int main(){auto x=total(10000);std::cout<<x;return x==50005000?0:1;}')
    const catalog=readCmakePresets(root,'')
    const options={cwd:root,windowsHide:true,timeout:120000,encoding:'utf8'} as const
    const conf=resolveCmakePreset(root,catalog,'configure','local')
    const build=resolveCmakePreset(root,catalog,'build','compile')
    const check=resolveCmakePreset(root,catalog,'test','check')
    execFileSync('cmake.exe',['--preset',conf.name],options)
    execFileSync('cmake.exe',['--build','--preset',build.name],options)
    expect(execFileSync(join(conf.buildDirectory,'Debug','orders.exe'),[],options)).toBe('50005000')
    expect(execFileSync('ctest.exe',['--preset',check.name,'--no-tests=error'],options)).toContain('100% tests passed')
  },300000)
})
