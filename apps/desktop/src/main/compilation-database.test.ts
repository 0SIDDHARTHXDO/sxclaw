import fs from 'node:fs'
import childProcess from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cmakeBuildDirectory } from './cmake-file-api'
import { defaultDevelopmentPreferences } from './development-preferences'
import {
  COMPILATION_DATABASE_LIMITS as limits, CompilationDatabaseError,
  chooseCppCompilationDatabase, compilerDbForCmake, readCompilationDatabase,
  type CompilationDatabasePreferences
} from './compilation-database'

// These are syntax, confinement, selection, and metadata tests. None is evidence
// of clangd diagnostics/completion acceptance, including the real CMake fixture.
const roots: string[] = []
const root = (): string => { const path = fs.realpathSync.native(fs.mkdtempSync(join(tmpdir(), 'sxclaw-t-compdb-'))); roots.push(path); return path }
const posix = (path: string): string => path.split(sep).join('/')
function put(workspace: string, path: string, value: string | Buffer): string {
  const absolute = resolve(workspace, path)
  fs.mkdirSync(dirname(absolute), { recursive: true }); fs.writeFileSync(absolute, value)
  return absolute
}
function writeDatabase(workspace: string, entries: unknown, path = 'build/compile_commands.json'): string {
  return put(workspace, path, JSON.stringify(entries))
}
const preferences = (overrides: Partial<CompilationDatabasePreferences> = {}): CompilationDatabasePreferences => ({ generator: 'Ninja', configuration: 'Debug', ...overrides })
function fixture(workspace = root(), project = '', prefs = preferences()) {
  const source = resolve(workspace, project)
  put(source, 'CMakeLists.txt', 'cmake_minimum_required(VERSION 3.20)\nproject(Compdb LANGUAGES CXX)\nadd_executable(app main.cpp)\n')
  const file = put(source, 'main.cpp', 'int main() { return 0; }\n')
  const build = resolve(workspace, cmakeBuildDirectory(project, prefs))
  const cache = put(build, 'CMakeCache.txt', `CMAKE_GENERATOR:INTERNAL=${prefs.generator === 'auto' ? 'Ninja' : prefs.generator}\nCMAKE_HOME_DIRECTORY:INTERNAL=${posix(source)}\n${prefs.generator === 'Ninja Multi-Config' ? 'CMAKE_CONFIGURATION_TYPES:STRING=Debug;Release' : `CMAKE_BUILD_TYPE:STRING=${prefs.configuration}`}\n`)
  const entry = { directory: build, file, arguments: ['cl.exe', '/nologo', '/c', file], output: 'CMakeFiles/app.dir/main.cpp.obj' }
  const database = writeDatabase(workspace, [entry], join(build, 'compile_commands.json'))
  return { root: workspace, project, source, file, build, cache, entry, database, preferences: prefs }
}
function errorCode(action: () => unknown): string {
  try { action(); throw new Error('Expected a compilation database failure') }
  catch (error) { expect(error).toBeInstanceOf(CompilationDatabaseError); return (error as CompilationDatabaseError).code }
}
function junction(target: string, path: string): void { fs.symlinkSync(target, path, process.platform === 'win32' ? 'junction' : 'dir') }
afterEach(() => {
  vi.restoreAllMocks(); syncBuiltinESMExports()
  for (const path of roots.splice(0)) fs.rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

describe('compilation database syntax/metadata (not clangd acceptance)', () => {
  test('returns the stable record shape with canonical paths and exact arguments/command/output', () => {
    const workspace = root(); const file = put(workspace, 'src/with space ü.cpp', 'int n;')
    const build = join(workspace, 'build'); fs.mkdirSync(build)
    const args = ['C:\\Program Files\\MSVC\\cl.exe', '', '/DNAME=A B', '/Ipath with spaces', 'C:\\trailing\\']
    const command = '"C:\\Program Files\\MSVC\\cl.exe" /DNAME=\\"A B\\" /c "../src/with space ü.cpp"'
    const path = writeDatabase(workspace, [{ directory: join(build, '.'), file: '../src/with space ü.cpp', arguments: args, command, output: 'objects/ü.obj', ignored: true }])
    const result = readCompilationDatabase(workspace, path)
    expect(result).toEqual({
      path: 'build/compile_commands.json', directory: fs.realpathSync.native(build), fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/u), notes: [expect.stringContaining('without splitting')], truncated: false,
      entries: [{ file: posix(relative(workspace, file)), directory: fs.realpathSync.native(build), arguments: args, command, compiler: args[0], output: 'objects/ü.obj' }]
    })
    expect(fs.existsSync(join(build, 'objects'))).toBe(false)
  })

  test.each([
    '"C:\\Program Files\\MSVC\\cl.exe" /DVALUE=\\"quoted\\" /c "source with spaces.cpp"',
    'cmd.exe /d /s /c "cl.exe /c main.cpp && echo untouched"',
    'env CXX=clang++ ccache clang++ -DNAME="a b" -c main.cpp',
    'cl.exe\t/c\tmain.cpp'
  ])('keeps opaque command text without any Windows/POSIX splitting: %s', (command) => {
    const f = fixture(); writeDatabase(f.root, [{ directory: f.build, file: f.file, command }], f.database)
    const entry = readCompilationDatabase(f.root, f.database).entries[0]!
    expect(entry.command).toBe(command); expect(entry.arguments).toBeNull(); expect(entry.compiler).toBeNull(); expect(entry.output).toBeNull()
  })

  test('canonicalizes in-workspace junctions without changing argv/output spelling', () => {
    const f = fixture(); junction(f.source, join(f.root, 'source-alias')); junction(f.build, join(f.root, 'build-alias'))
    const entry = { directory: join(f.root, 'build-alias'), file: join(f.root, 'source-alias/main.cpp'), arguments: ['ccache', 'cl.exe', '/c', 'source-alias/main.cpp'], output: 'not-built/y.obj' }
    writeDatabase(f.root, [entry], f.database)
    const result = readCompilationDatabase(f.root, 'build-alias/compile_commands.json')
    expect(result.path).toBe(posix(relative(f.root, f.database)))
    expect(result.entries[0]).toEqual({ ...entry, file: 'main.cpp', directory: fs.realpathSync.native(f.build), compiler: 'ccache', command: null })
  })

  test.each(['{', '{}', 'null', '[false]', '[[]]', '[null]', '[1]', '[{"file":1}]'])('rejects malformed document/entry shape %s', (text) => {
    const f = fixture(); fs.writeFileSync(f.database, text)
    expect(() => readCompilationDatabase(f.root, f.database)).toThrow(CompilationDatabaseError)
  })

  test('rejects invalid UTF-8 rather than replacing bytes', () => {
    const f = fixture(); fs.writeFileSync(f.database, Buffer.from([0x5b, 0x22, 0xc3, 0x28, 0x22, 0x5d]))
    expect(errorCode(() => readCompilationDatabase(f.root, f.database))).toBe('E-COMPDB-INVALID')
  })

  test.each([
    { arguments: null }, { arguments: [] }, { arguments: [''] }, { arguments: ['cl.exe', 3] },
    { arguments: ['cl.exe', '\u0000'] }, { command: null }, { command: '' }, { command: 'cl.exe\n/c main.cpp' },
    { command: 'cl.exe\u001b/c main.cpp' }, { file: null }, { file: '' }, { directory: '.' },
    { directory: null }, { output: null }, { output: '../escape\u0000.obj' }
  ])('rejects invalid or control-bearing entry fields %j', (change) => {
    const f = fixture(); writeDatabase(f.root, [{ ...f.entry, ...change }], f.database)
    expect(() => readCompilationDatabase(f.root, f.database)).toThrow(CompilationDatabaseError)
  })

  test('requires command or argv and does not silently discard a bad field when both are present', () => {
    const f = fixture(); writeDatabase(f.root, [{ directory: f.build, file: f.file }], f.database)
    expect(() => readCompilationDatabase(f.root, f.database)).toThrow(/neither/u)
    writeDatabase(f.root, [{ ...f.entry, command: 42 }], f.database)
    expect(() => readCompilationDatabase(f.root, f.database)).toThrow(/command/u)
  })

  test('rejects unsafe/missing/nonregular file, directory, database and output paths', () => {
    const f = fixture(); const outside = root(); const external = put(outside, 'outside.cpp', 'int outside;')
    for (const change of [{ file: external }, { file: outside }, { file: join(f.root, 'missing.cpp') }, { file: f.build }, { directory: outside }, { directory: f.file }, { output: external }]) {
      writeDatabase(f.root, [{ ...f.entry, ...change }], f.database)
      expect(() => readCompilationDatabase(f.root, f.database)).toThrow(CompilationDatabaseError)
    }
    expect(errorCode(() => readCompilationDatabase(f.root, f.build))).toBe('E-COMPDB-INVALID')
    expect(errorCode(() => readCompilationDatabase(f.root, external))).toBe('E-COMPDB-PATH')
    expect(errorCode(() => readCompilationDatabase(f.root, 'missing.json'))).toBe('E-COMPDB-MISSING')
  })

  test.each(['file', 'directory', 'database', 'output'] as const)('rejects an escaping symlink/junction in %s', (field) => {
    const f = fixture(); const outside = root(); const external = put(outside, 'outside.cpp', 'int n;')
    writeDatabase(outside, [{ ...f.entry, file: external }], 'compile_commands.json')
    junction(outside, join(f.root, 'outside-link'))
    const entry = { ...f.entry, ...(field === 'file' ? { file: join(f.root, 'outside-link/outside.cpp') } : field === 'directory' ? { directory: join(f.root, 'outside-link') } : field === 'output' ? { output: join(f.root, 'outside-link/missing.obj') } : {}) }
    writeDatabase(f.root, [entry], f.database)
    expect(errorCode(() => readCompilationDatabase(f.root, field === 'database' ? 'outside-link/compile_commands.json' : f.database))).toBe('E-COMPDB-PATH')
  })

  test('rejects dangling junctions instead of treating them as safe missing outputs', () => {
    const f = fixture(); const target = join(f.root, 'removed'); fs.mkdirSync(target); junction(target, join(f.root, 'dangling')); fs.rmdirSync(target)
    writeDatabase(f.root, [{ ...f.entry, output: join(f.root, 'dangling/x.obj') }], f.database)
    expect(() => readCompilationDatabase(f.root, f.database)).toThrow(CompilationDatabaseError)
  })

  test.skipIf(process.platform !== 'win32').each(['C:main.cpp', '\\main.cpp', '\\\\?\\C:\\main.cpp', 'NUL', 'con.cpp', 'main.cpp:secret', 'main.cpp.', 'main.cpp '])('rejects unsafe Windows path syntax %s', (file) => {
    const f = fixture(); writeDatabase(f.root, [{ ...f.entry, file }], f.database)
    expect(errorCode(() => readCompilationDatabase(f.root, f.database))).toBe('E-COMPDB-PATH')
  })

  test.each([
    { file: 'a'.repeat(limits.maxPathBytes + 1) },
    { directory: 'a'.repeat(limits.maxPathBytes + 1) },
    { command: 'x'.repeat(limits.maxCommandBytes + 1) },
    { command: 'é'.repeat(limits.maxCommandBytes / 2 + 1) },
    { arguments: ['cl.exe', 'x'.repeat(limits.maxArgumentBytes + 1)] },
    { arguments: ['cl.exe', ...Array<string>(limits.maxArgumentsPerEntry).fill('')] },
    { arguments: ['cl.exe', ...Array<string>(9).fill('x'.repeat(limits.maxArgumentBytes))] }
  ])('rejects per-field/entry bounds (%#)', (change) => {
    const f = fixture(); writeDatabase(f.root, [{ ...f.entry, ...change }], f.database)
    expect(() => readCompilationDatabase(f.root, f.database)).toThrow(CompilationDatabaseError)
  })

  test('rejects an oversized database before reading its content', () => {
    const f = fixture(); const fd = fs.openSync(f.database, 'r+'); fs.ftruncateSync(fd, limits.maxBytes + 1); fs.closeSync(fd)
    const read = vi.spyOn(fs, 'readSync'); syncBuiltinESMExports()
    expect(errorCode(() => readCompilationDatabase(f.root, f.database))).toBe('E-COMPDB-TOO-LARGE')
    expect(read).not.toHaveBeenCalled()
  })

  test('does not write, create queries, or execute even shell-looking recorded commands', () => {
    const f = fixture(); const marker = join(f.root, 'must-not-exist')
    const command = `node -e "require('fs').writeFileSync('${posix(marker)}','bad')"`
    writeDatabase(f.root, [{ directory: f.build, file: f.file, command }], f.database)
    const before = fs.readFileSync(f.database)
    const write = vi.spyOn(fs, 'writeFileSync'); const mkdir = vi.spyOn(fs, 'mkdirSync'); const spawn = vi.spyOn(childProcess, 'spawn'); const exec = vi.spyOn(childProcess, 'execSync'); syncBuiltinESMExports()
    expect(readCompilationDatabase(f.root, f.database).entries[0]?.command).toBe(command)
    expect(write).not.toHaveBeenCalled(); expect(mkdir).not.toHaveBeenCalled(); expect(spawn).not.toHaveBeenCalled(); expect(exec).not.toHaveBeenCalled()
    expect(fs.existsSync(marker)).toBe(false); expect(fs.existsSync(join(f.build, '.cmake'))).toBe(false); expect(fs.readFileSync(f.database)).toEqual(before)
  })

  test('entry cap returns a documented prefix; uninspected records are not certified', () => {
    const f = fixture(); writeDatabase(f.root, [...Array.from({ length: limits.maxEntries }, () => f.entry), null], f.database)
    const result = readCompilationDatabase(f.root, f.database)
    expect(result.entries).toHaveLength(limits.maxEntries); expect(result.truncated).toBe(true)
    expect(result.notes.join(' ')).toContain('Unretained entries are not validated')
    expect(compilerDbForCmake(f.root, '', f.preferences, f.file).status).toBe('invalid')
  })

  test('aggregate argument count is bounded even when every individual entry is small', () => {
    const f = fixture(); const entry = { ...f.entry, arguments: ['cl.exe', ...Array<string>(limits.maxArgumentsPerEntry - 1).fill('')] }
    writeDatabase(f.root, Array.from({ length: 55 }, () => entry), f.database)
    const result = readCompilationDatabase(f.root, f.database)
    expect(result.truncated).toBe(true); expect(result.entries).toHaveLength(Math.floor(limits.maxTotalArguments / limits.maxArgumentsPerEntry))
    expect(result.notes.join(' ')).toContain('Aggregate retention budget')
  })

  test('aggregate retained string bytes have a separate cap below the JSON byte cap', () => {
    const f = fixture(); const command = 'x'.repeat(limits.maxCommandBytes)
    writeDatabase(f.root, Array.from({ length: 70 }, () => ({ directory: f.build, file: f.file, command })), f.database)
    expect(fs.statSync(f.database).size).toBeLessThan(limits.maxBytes)
    const result = readCompilationDatabase(f.root, f.database)
    expect(result.truncated).toBe(true); expect(result.entries.length).toBeGreaterThan(0); expect(result.entries.length).toBeLessThan(70)
    expect(result.notes.length).toBeLessThanOrEqual(limits.maxNotes); expect(result.notes.join(' ')).toContain('Aggregate retention budget')
  })

  test('bad inspected entries fail the whole read instead of hiding behind valid neighbours', () => {
    const f = fixture(); writeDatabase(f.root, [f.entry, { ...f.entry, file: '../outside.cpp' }, f.entry], f.database)
    expect(() => readCompilationDatabase(f.root, f.database)).toThrow(CompilationDatabaseError)
  })

  test('fingerprints are repeatable and change with same-size/same-mtime command edits', () => {
    const f = fixture(); const first = readCompilationDatabase(f.root, f.database)
    expect(readCompilationDatabase(f.root, f.database).fingerprint).toBe(first.fingerprint)
    const before = fs.statSync(f.database)
    fs.writeFileSync(f.database, fs.readFileSync(f.database, 'utf8').replace('/nologo', '/NOLOGO'))
    fs.utimesSync(f.database, before.atime, before.mtime)
    expect(fs.statSync(f.database).size).toBe(before.size)
    expect(readCompilationDatabase(f.root, f.database).fingerprint).not.toBe(first.fingerprint)
    fs.rmSync(f.file)
    expect(() => readCompilationDatabase(f.root, f.database)).toThrow(CompilationDatabaseError)
  })

  test('retargeted in-workspace source junctions invalidate the fingerprint', () => {
    const f = fixture(); put(f.root, 'a/main.cpp', 'int a;'); put(f.root, 'b/main.cpp', 'int b;')
    const alias = join(f.root, 'alias'); junction(join(f.root, 'a'), alias)
    writeDatabase(f.root, [{ ...f.entry, file: join(alias, 'main.cpp') }], f.database)
    const before = readCompilationDatabase(f.root, f.database)
    fs.rmSync(alias); junction(join(f.root, 'b'), alias)
    const after = readCompilationDatabase(f.root, f.database)
    expect(before.entries[0]?.file).toBe('a/main.cpp'); expect(after.entries[0]?.file).toBe('b/main.cpp'); expect(after.fingerprint).not.toBe(before.fingerprint)
  })

  test('refuses a rewrite between path inspection and descriptor opening', () => {
    const f = fixture(); const original = fs.openSync
    vi.spyOn(fs, 'openSync').mockImplementationOnce((path, flags, mode) => { fs.appendFileSync(f.database, ' '); return original(path, flags, mode) }); syncBuiltinESMExports()
    expect(errorCode(() => readCompilationDatabase(f.root, f.database))).toBe('E-COMPDB-STALE')
  })
})

describe('CMake owning-database selection (metadata, not clangd acceptance)', () => {
  test('ready exposes a unique entry and the stable selection shape', () => {
    const f = fixture(); const result = chooseCppCompilationDatabase(f.root, 'main.cpp', { projectPreferences: () => f.preferences })
    expect(result).toEqual({ status: 'ready', project: '', buildDirectory: f.build, generator: 'Ninja', configuration: 'Debug', database: expect.objectContaining({ truncated: false }), entry: expect.objectContaining({ file: 'main.cpp', arguments: f.entry.arguments }), fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/u), notes: expect.any(Array) })
    expect(compilerDbForCmake(f.root, '', f.preferences).status).toBe('ready')
    expect(compilerDbForCmake(f.root, '', f.preferences).entry).toBeNull()
    expect(fs.existsSync(join(f.build, '.cmake/api/v1/query'))).toBe(false)
  })

  test('uses only the nearest project and never falls back to a parent matching database', () => {
    const parent = fixture(); const child = fixture(parent.root, 'nested')
    writeDatabase(parent.root, [{ ...parent.entry, file: child.file }], parent.database)
    const seen: string[] = []
    const options = { projectPreferences: (project: string) => { seen.push(project); return child.preferences } }
    const result = chooseCppCompilationDatabase(parent.root, child.file, options)
    expect(result.status).toBe('ready'); expect(result.project).toBe('nested'); expect(result.buildDirectory).toBe(child.build); expect(seen).toEqual(['nested'])
    fs.rmSync(child.database)
    expect(chooseCppCompilationDatabase(parent.root, child.file, options)).toMatchObject({ status: 'missing', project: 'nested', database: null })
  })

  test('does not inherit workspace-root or another configuration database', () => {
    const f = fixture(); writeDatabase(f.root, [f.entry], 'compile_commands.json')
    expect(compilerDbForCmake(f.root, '', preferences({ configuration: 'Release' }), f.file).status).toBe('missing')
    fs.rmSync(f.cache)
    expect(compilerDbForCmake(f.root, '', f.preferences, f.file).status).toBe('missing')
    expect(fs.existsSync(resolve(f.root, cmakeBuildDirectory('', preferences({ configuration: 'Release' }))))).toBe(false)
  })

  test('distinguishes absent project, malformed database and no matching source/header', () => {
    const workspace = root(); put(workspace, 'lone.cpp', 'int n;')
    expect(chooseCppCompilationDatabase(workspace, 'lone.cpp', { projectPreferences: () => preferences() }).status).toBe('missing')
    const f = fixture(); const header = put(f.root, 'header.h', '#pragma once\n')
    expect(compilerDbForCmake(f.root, '', f.preferences, header).status).toBe('no-matching-entry')
    writeDatabase(f.root, [], f.database)
    expect(compilerDbForCmake(f.root, '', f.preferences, f.file).status).toBe('no-matching-entry')
    fs.writeFileSync(f.database, '{')
    expect(compilerDbForCmake(f.root, '', f.preferences, f.file).status).toBe('invalid')
  })

  test('explicit or cached Visual Studio generators are unsupported even beside a database', () => {
    const f = fixture()
    const explicit = compilerDbForCmake(f.root, '', preferences({ generator: 'Visual Studio 17 2022' }), f.file)
    expect(explicit.status).toBe('unsupported-generator'); expect(explicit.notes.join(' ')).toContain('Visual Studio')
    const auto = fixture(root(), '', preferences({ generator: 'auto' }))
    fs.writeFileSync(auto.cache, fs.readFileSync(auto.cache, 'utf8').replace('CMAKE_GENERATOR:INTERNAL=Ninja', 'CMAKE_GENERATOR:INTERNAL=Visual Studio 17 2022'))
    expect(compilerDbForCmake(auto.root, '', auto.preferences, auto.file).status).toBe('unsupported-generator')
  })

  test.each([
    ['CMAKE_BUILD_TYPE:STRING=Debug', 'CMAKE_BUILD_TYPE:STRING=Release'],
    ['CMAKE_BUILD_TYPE:STRING=Debug', 'CMAKE_BUILD_TYPE:STRING='],
    ['CMAKE_GENERATOR:INTERNAL=Ninja', 'CMAKE_GENERATOR:INTERNAL=Unix Makefiles'],
    ['CMAKE_GENERATOR:INTERNAL=Ninja', 'CMAKE_GENERATOR:INTERNAL=Ninja\nCMAKE_GENERATOR:INTERNAL=Ninja']
  ])('refuses configuration/generator identity mismatches (%#)', (from, to) => {
    const f = fixture(); fs.writeFileSync(f.cache, fs.readFileSync(f.cache, 'utf8').replace(from, to))
    expect(compilerDbForCmake(f.root, '', f.preferences, f.file).status).toBe('invalid')
  })

  test('requires cache source ownership and never trusts a copied cache', () => {
    const f = fixture(); const other = join(f.root, 'other'); fs.mkdirSync(other)
    fs.writeFileSync(f.cache, fs.readFileSync(f.cache, 'utf8').replace(posix(f.source), posix(other)))
    expect(compilerDbForCmake(f.root, '', f.preferences, f.file).status).toBe('invalid')
  })

  test('identical duplicate entries and different outputs are both ambiguous', () => {
    const f = fixture()
    for (const other of [f.entry, { ...f.entry, output: 'other/main.obj' }]) {
      writeDatabase(f.root, [f.entry, other], f.database)
      expect(compilerDbForCmake(f.root, '', f.preferences, f.file)).toMatchObject({ status: 'ambiguous', entry: null })
    }
  })

  test('does not guess configurations from Ninja Multi-Config command flags/output names', () => {
    const f = fixture(root(), '', preferences({ generator: 'Ninja Multi-Config' }))
    expect(compilerDbForCmake(f.root, '', f.preferences, f.file)).toMatchObject({ status: 'ambiguous', entry: null })
    fs.writeFileSync(f.cache, fs.readFileSync(f.cache, 'utf8').replace('Debug;Release', 'Debug'))
    writeDatabase(f.root, [f.entry], f.database)
    expect(compilerDbForCmake(f.root, '', f.preferences, f.file).status).toBe('ready')
  })

  test('requires database, working directory, and output to stay in the selected build', () => {
    const f = fixture(); const other = fixture(f.root, 'other')
    for (const change of [{ directory: other.build }, { output: join(other.build, 'x.obj') }]) {
      writeDatabase(f.root, [{ ...f.entry, ...change }], f.database)
      expect(compilerDbForCmake(f.root, '', f.preferences, f.file).status).toBe('invalid')
    }
    fs.rmSync(f.build, { recursive: true, force: true }); junction(other.build, f.build)
    // Even a linked build has to prove the same project ownership.
    expect(compilerDbForCmake(f.root, '', f.preferences, f.file).status).toBe('invalid')
  })

  test.each([
    ['@flags.rsp'], ['-fplugin=plugin.dll'], ['-fpass-plugin=plugin.dll'], ['-Xclang', '-load', 'plugin.dll'],
    ['-load', 'plugin.dll'], ['--plugin=example'], ['-ivfsoverlay', 'overlay.yaml'], ['-vfsoverlay=overlay.yaml'],
    ['-Xpreprocessor', '-include', 'secret.h'], ['--config=flags.cfg'], ['-specs=other.specs'],
    ['-fmodule-file=outside.pcm'], ['-include-pch', 'outside.pch'], ['/analyze:plugin', 'plugin.dll'],
    ['/reference', 'outside.ifc'], ['/clang:-Xclang', '/clang:-load'], ['-DNAME=user@example']
  ].map((args) => ({ args })))('raw reader preserves but semantic helper denies unsafe argv $args', ({ args }) => {
    const f = fixture(); const arguments_ = ['cl.exe', ...args, '/c', f.file]
    writeDatabase(f.root, [{ ...f.entry, arguments: arguments_ }], f.database)
    expect(readCompilationDatabase(f.root, f.database).entries[0]?.arguments).toEqual(arguments_)
    const choice = compilerDbForCmake(f.root, '', f.preferences, f.file)
    expect(choice.status).toBe('invalid'); expect(choice.entry).toBeNull(); expect(choice.notes.join(' ')).toMatch(/semantic-server consumption/u)
  })

  test.each(['cl.exe @flags.rsp /c main.cpp', 'cl.exe -Xclang -load plugin.dll /c main.cpp', 'cl.exe -f"plu"gin=x.dll /c main.cpp', 'cl.exe -ivfsoverlay=overlay.yaml /c main.cpp', 'cl.exe /c main.cpp && unsafe.exe', 'cl.exe /c %SOURCE%'])('conservative opaque-command deny scan never rewrites/splits %s', (command) => {
    const f = fixture(); writeDatabase(f.root, [{ directory: f.build, file: f.file, command }], f.database)
    expect(readCompilationDatabase(f.root, f.database).entries[0]?.command).toBe(command)
    expect(compilerDbForCmake(f.root, '', f.preferences, f.file).status).toBe('invalid')
  })

  test('one dangerous nonmatching row blocks the entire database handed to a semantic server', () => {
    const f = fixture(); const other = put(f.root, 'other.cpp', 'int n;')
    writeDatabase(f.root, [f.entry, { ...f.entry, file: other, arguments: ['cl.exe', '@uninspected.rsp'] }], f.database)
    expect(compilerDbForCmake(f.root, '', f.preferences, f.file).status).toBe('invalid')
  })

  test('aggregate File API directory and byte budgets fail closed', () => {
    const f = fixture(); const reply = join(f.build, '.cmake/api/v1/reply'); fs.mkdirSync(reply, { recursive: true })
    for (let i = 0; i <= limits.maxMetadataDirectoryEntries; i++) put(reply, `unused-${i}.txt`, '')
    const countChoice = compilerDbForCmake(f.root, '', f.preferences, f.file)
    expect(countChoice.status).toBe('invalid'); expect(countChoice.notes.join(' ')).toContain('entry budget')
    fs.rmSync(reply, { recursive: true, force: true })
    for (let i = 0; i < 3; i++) put(reply, `data-${i}.json`, '{}' + ' '.repeat(3 * 1024 * 1024))
    const bytesChoice = compilerDbForCmake(f.root, '', f.preferences, f.file)
    expect(bytesChoice.status).toBe('invalid'); expect(bytesChoice.notes.join(' ')).toContain('byte budget')
  })

  test('repeated File API references cannot multiply an individually safe JSON file beyond the aggregate budget', () => {
    const f = fixture(); const reply = '.cmake/api/v1/reply'
    put(f.build, `${reply}/index-1.json`, JSON.stringify({ objects: [{ kind: 'codemodel', version: { major: 2 }, jsonFile: 'model.json' }] }))
    put(f.build, `${reply}/model.json`, JSON.stringify({ paths: { source: f.source, build: f.build }, configurations: [{ name: 'Debug', targets: Array.from({ length: 20 }, () => ({ jsonFile: 'target.json' })) }] }))
    put(f.build, `${reply}/target.json`, JSON.stringify({ name: 'app', id: 'app-id', type: 'EXECUTABLE' }) + ' '.repeat(512 * 1024))
    const choice = compilerDbForCmake(f.root, '', f.preferences, f.file)
    expect(choice.status).toBe('invalid'); expect(choice.notes.join(' ')).toContain('reference fan-out')
  })

  test.each(['CMakeLists.txt', 'cache'] as const)('newer %s invalidates a previously ready database without execution', (metadata) => {
    const f = fixture(); expect(compilerDbForCmake(f.root, '', f.preferences, f.file).status).toBe('ready')
    const file = metadata === 'cache' ? f.cache : join(f.source, metadata)
    const future = new Date(fs.statSync(f.database).mtimeMs + 10000); fs.utimesSync(file, future, future)
    const choice = compilerDbForCmake(f.root, '', f.preferences, f.file)
    expect(choice.status).toBe('invalid'); expect(choice.entry).toBeNull(); expect(choice.notes.join(' ')).toContain('E-COMPDB-STALE')
  })

  test('reuses File API identity checks and rejects forged reply references', () => {
    const f = fixture()
    put(f.build, '.cmake/api/v1/reply/index-1.json', JSON.stringify({ objects: [{ kind: 'codemodel', version: { major: 2 }, jsonFile: '../outside.json' }] }))
    const choice = compilerDbForCmake(f.root, '', f.preferences, f.file)
    expect(choice.status).toBe('invalid'); expect(choice.notes.join(' ')).toContain('unsafe JSON')
  })

  test('selection fingerprints include preferences and manifest/cache bytes, not just database mtime', () => {
    const f = fixture(root(), '', preferences({ generator: 'auto' }))
    const first = compilerDbForCmake(f.root, '', f.preferences, f.file)
    expect(first.status).toBe('ready'); expect(compilerDbForCmake(f.root, '', f.preferences, f.file).fingerprint).toBe(first.fingerprint)
    const manifest = join(f.source, 'CMakeLists.txt'); const manifestTimes = fs.statSync(manifest)
    fs.appendFileSync(manifest, '# configuration changed\n'); fs.utimesSync(manifest, manifestTimes.atime, new Date(manifestTimes.mtimeMs - 10))
    const afterManifest = compilerDbForCmake(f.root, '', f.preferences, f.file)
    expect(afterManifest.status).toBe('ready'); expect(afterManifest.fingerprint).not.toBe(first.fingerprint); expect(afterManifest.database?.fingerprint).toBe(first.database?.fingerprint)
    const cacheTimes = fs.statSync(f.cache)
    fs.appendFileSync(f.cache, 'SOME_FLAG:STRING=changed\n'); fs.utimesSync(f.cache, cacheTimes.atime, new Date(cacheTimes.mtimeMs - 10))
    const afterCache = compilerDbForCmake(f.root, '', f.preferences, f.file)
    expect(afterCache.status).toBe('ready'); expect(afterCache.fingerprint).not.toBe(afterManifest.fingerprint)
    expect(compilerDbForCmake(f.root, '', { ...f.preferences, configuration: 'Release' }, f.file).status).toBe('invalid')
  })

  test('nearest ancestor search is bounded and passive, and unsafe caller paths fail closed', () => {
    const workspace = root(); const deep = Array<string>(limits.maxAncestorDirectories + 1).fill('x').join('/')
    const file = put(workspace, `${deep}/main.cpp`, 'int n;')
    expect(chooseCppCompilationDatabase(workspace, file, { projectPreferences: () => preferences() }).status).toBe('invalid')
    expect(chooseCppCompilationDatabase(workspace, join(root(), 'foreign.cpp'), { projectPreferences: () => preferences() }).status).toBe('invalid')
    expect(fs.existsSync(join(workspace, 'build'))).toBe(false)
  })
})

const vs = 'C:/Program Files (x86)/Microsoft Visual Studio/2022/BuildTools'
const realToolsAvailable = process.platform === 'win32' && process.arch === 'x64' && ['VC/Tools/MSVC', 'Common7/IDE/CommonExtensions/Microsoft/CMake/CMake/bin/cmake.exe', 'Common7/IDE/CommonExtensions/Microsoft/CMake/Ninja/ninja.exe'].every((part) => fs.existsSync(join(vs, part)))
test.skipIf(!realToolsAvailable)('real MSVC + Ninja generated compile_commands via managed configure only (metadata, NOT clangd acceptance)', async () => {
  const { ToolchainSelections } = await import('./toolchain-selections')
  const { CodeTaskService } = await import('./code-task-service')
  const { developmentCommand } = await import('./development-workspace')
  const { prepareCmakeQuery } = await import('./cmake-file-api')
  const workspace = root(); const data = new Map<string, unknown>()
  const settings = { get: <T>(key: string, schema: { parse(value: unknown): T }): T | undefined => data.has(key) ? schema.parse(data.get(key)) : undefined, set: (key: string, value: unknown): void => { data.set(key, structuredClone(value)) } }
  const selections = new ToolchainSelections(settings)
  await selections.select('msvc', 'workspace', workspace, vs)
  const environment = selections.compose(workspace, Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)))
  put(workspace, 'CMakeLists.txt', 'cmake_minimum_required(VERSION 3.20)\nproject(RealCompdb LANGUAGES CXX)\nadd_executable(answer main.cpp)\ntarget_compile_definitions(answer PRIVATE REAL_DATABASE=1)\n')
  put(workspace, 'main.cpp', 'int main() { return REAL_DATABASE - 1; }\n')
  const prefs = { ...defaultDevelopmentPreferences(), generator: 'Ninja' as const, configuration: 'Debug' as const }
  // Fixture setup/configure is explicit execution through the existing runner;
  // the APIs under test below remain synchronous read-only metadata inspection.
  prepareCmakeQuery(workspace, '', prefs)
  const runner = new CodeTaskService({ getWorkspaceRoot: () => workspace, getWorkspaceTrust: () => 'trusted', getChildEnv: () => environment, getTaskBudget: () => ({ maxConcurrentTasks: 1, queueLimit: 1 }), runTimeoutMs: 60000, onEvent: () => undefined })
  try {
    const command = await developmentCommand(workspace, { kind: 'cmake', project: '', action: 'configure', generator: 'Ninja', configuration: 'Debug' }, environment)
    const completion = await runner.runDevelopmentToCompletion(command)
    expect(completion.run.state, completion.output).toBe('passed')
    const choice = chooseCppCompilationDatabase(workspace, 'main.cpp', { projectPreferences: () => prefs })
    expect(choice.status, choice.notes.join('\n')).toBe('ready')
    expect(choice.generator).toBe('Ninja'); expect(choice.database?.truncated).toBe(false)
    const raw = JSON.parse(fs.readFileSync(join(workspace, choice.database!.path), 'utf8')) as Array<{ command: string }>
    expect(choice.entry?.file).toBe('main.cpp'); expect(choice.entry?.command).toBe(raw[0]?.command)
    expect(choice.entry?.command).toMatch(/cl\.exe/iu); expect(choice.entry?.command).toContain('REAL_DATABASE=1')
    expect(choice.entry?.compiler).toBeNull(); expect(choice.entry?.arguments).toBeNull()
    expect(fs.existsSync(join(choice.buildDirectory!, 'answer.exe'))).toBe(false)
  } finally { await runner.shutdown() }
}, 90000)
