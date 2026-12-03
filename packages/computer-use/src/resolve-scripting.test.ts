import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ExecOutcome, ExecVector } from './adapters-real'
import {
  RESOLVE_OPERATIONS,
  chooseResolveInterpreter,
  describeResolveInstall,
  discoverResolveInstall,
  listScriptingModules,
  parseResolveEdition,
  preflightPython,
  probeResolveConnection,
  resolveCapabilities,
  resolveScriptingCandidates,
  resolveScriptingEnvironment,
  type ResolveConnectionResult,
  type ResolveInstall,
  type ResolvePaths
} from './resolve-scripting'

interface ExecCall {
  readonly command: string
  readonly args: readonly string[]
}

/** Fake exec returning a JSON payload as stdout; optionally records each call. */
const jsonExec = (payload: unknown, calls?: ExecCall[]): ExecVector =>
  (command, args) => {
    calls?.push({ command, args })
    return Promise.resolve({ code: 0, stdout: JSON.stringify(payload), stderr: '' } satisfies ExecOutcome)
  }

/** Fake exec returning raw stdout verbatim (for malformed / multi-line cases). */
const rawExec = (stdout: string, code = 0, stderr = ''): ExecVector =>
  () => Promise.resolve({ code, stdout, stderr })

/** Fake exec that always rejects, simulating a launch failure / missing binary. */
const rejectingExec = (message: string): ExecVector =>
  () => Promise.reject(new Error(message))

/** Route each command to its own JSON payload, or omit it to simulate absence. */
const routedExec = (routes: Record<string, unknown>): ExecVector =>
  (command) => {
    const route = routes[command]
    if (route === undefined) return Promise.reject(new Error(`${command} not found`))
    return Promise.resolve({ code: 0, stdout: JSON.stringify(route), stderr: '' } satisfies ExecOutcome)
  }

const install = (overrides: Partial<ResolveInstall> = {}): ResolveInstall => ({
  exePath: 'C:\\Program Files\\Blackmagic Design\\DaVinci Resolve\\Resolve.exe',
  edition: 'studio',
  version: '19.0.1',
  productName: 'DaVinci Resolve Studio',
  scriptingDir: 'C:\\ProgramData\\Blackmagic Design\\DaVinci Resolve\\Support\\Developer\\Scripting',
  libraryPath: null,
  ...overrides
})

const connection = (overrides: Partial<ResolveConnectionResult> = {}): ResolveConnectionResult => ({
  connected: true,
  productName: 'DaVinci Resolve Studio',
  edition: 'studio',
  version: '19.0.1',
  page: 'edit',
  hint: null,
  raw: '',
  ...overrides
})

const scriptingPaths = (overrides: Partial<ResolvePaths> = {}): ResolvePaths => ({
  scriptingDir: '/scripting',
  modulesDir: '/scripting/Modules',
  libraryPath: '/scripting/libs/fusionscript.so',
  ...overrides
})

describe('parseResolveEdition', () => {
  it('reads the paid build as studio and the free build as free', () => {
    expect(parseResolveEdition('DaVinci Resolve Studio')).toBe('studio')
    expect(parseResolveEdition('DaVinci Resolve')).toBe('free')
  })

  it('matches case-insensitively', () => {
    expect(parseResolveEdition('davinci resolve studio')).toBe('studio')
    expect(parseResolveEdition('DAVINCI RESOLVE')).toBe('free')
  })

  it('checks studio before free, so any studio build reads as studio', () => {
    expect(parseResolveEdition('Blackmagic Fusion Studio')).toBe('studio')
  })

  it('never rounds an unreadable name up to a real edition', () => {
    expect(parseResolveEdition('')).toBe('unknown')
    expect(parseResolveEdition('Some Other Product')).toBe('unknown')
  })
})

describe('RESOLVE_OPERATIONS', () => {
  it('is a curated set with unique ids', () => {
    expect(RESOLVE_OPERATIONS.length).toBe(10)
    expect(new Set(RESOLVE_OPERATIONS.map((operation) => operation.id)).size).toBe(RESOLVE_OPERATIONS.length)
  })

  it('flags exactly the Studio-only operations', () => {
    const studioOnly = RESOLVE_OPERATIONS.filter((operation) => operation.studioOnly).map((operation) => operation.id)
    expect(studioOnly).toEqual(['timeline.subtitles', 'fusion.comp', 'collab.multiUser'])
  })
})

describe('resolveCapabilities', () => {
  it('marks every operation unavailable when not connected', () => {
    const reports = resolveCapabilities('studio', false)
    expect(reports.length).toBe(RESOLVE_OPERATIONS.length)
    expect(reports.every((report) => !report.available)).toBe(true)
    expect(reports.every((report) => report.reason === 'Not connected to a running Resolve instance.')).toBe(true)
  })

  it('grants every operation to a connected Studio install', () => {
    const reports = resolveCapabilities('studio', true)
    expect(reports.every((report) => report.available)).toBe(true)
  })

  it('withholds Studio-only operations from the free edition with a free-specific reason', () => {
    const reports = resolveCapabilities('free', true)
    const subtitles = reports.find((report) => report.operation.id === 'timeline.subtitles')
    const listProjects = reports.find((report) => report.operation.id === 'project.list')
    expect(subtitles?.available).toBe(false)
    expect(subtitles?.reason).toContain('free edition')
    expect(listProjects?.available).toBe(true)
  })

  it('never rounds an unknown edition up to Studio', () => {
    const reports = resolveCapabilities('unknown', true)
    const fusion = reports.find((report) => report.operation.id === 'fusion.comp')
    expect(fusion?.available).toBe(false)
    expect(fusion?.reason).toContain('could not be determined')
  })

  it('honours a custom operation list', () => {
    const reports = resolveCapabilities('free', true, [{ id: 'x', label: 'X', studioOnly: true, note: 'n' }])
    expect(reports.length).toBe(1)
    expect(reports[0]?.available).toBe(false)
  })
})

describe('describeResolveInstall', () => {
  it('reports a missing install', () => {
    expect(describeResolveInstall(null, null)).toBe('DaVinci Resolve is not installed at any known location.')
  })

  it('reports an unprobed install with unknown edition and version', () => {
    const text = describeResolveInstall(install({ edition: 'unknown', version: '' }), null)
    expect(text).toBe('Resolve found (edition unknown, version unknown) but the scripting API was not probed.')
  })

  it('names the edition and version when the API was not probed', () => {
    const text = describeResolveInstall(install({ edition: 'studio', version: '19.0.1' }), null)
    expect(text).toBe('Resolve found (studio edition, 19.0.1) but the scripting API was not probed.')
  })

  it('surfaces the raw failure when found but not accepting scripts', () => {
    const text = describeResolveInstall(install(), connection({ connected: false, raw: 'scriptapp returned None' }))
    expect(text).toBe('Resolve found (studio edition) but is not accepting scripts: scriptapp returned None')
  })

  it('describes a live connection, falling back for an empty name and page', () => {
    const text = describeResolveInstall(install(), connection({ productName: '', page: '', version: '19.0' }))
    expect(text).toBe('Resolve connected: unnamed build 19.0, on the unknown page.')
  })
})

describe('resolveScriptingEnvironment', () => {
  const sep = process.platform === 'win32' ? ';' : ':'

  it('sets the SDK variables and seeds PYTHONPATH when none exists', () => {
    const env = resolveScriptingEnvironment(scriptingPaths(), {})
    expect(env.RESOLVE_SCRIPT_API).toBe('/scripting')
    expect(env.RESOLVE_SCRIPT_LIB).toBe('/scripting/libs/fusionscript.so')
    expect(env.PYTHONPATH).toBe('/scripting/Modules')
  })

  it('prepends the modules dir to an existing PYTHONPATH with the platform separator', () => {
    const env = resolveScriptingEnvironment(scriptingPaths(), { PYTHONPATH: '/existing' })
    expect(env.PYTHONPATH).toBe(`/scripting/Modules${sep}/existing`)
  })
})

describe('resolveScriptingCandidates', () => {
  const originalProgramData = process.env.ProgramData

  afterEach(() => {
    if (originalProgramData === undefined) delete process.env.ProgramData
    else process.env.ProgramData = originalProgramData
  })

  it('returns a Windows, macOS and Linux location', () => {
    const candidates = resolveScriptingCandidates()
    expect(candidates.length).toBe(3)
    expect(candidates[1]?.scriptingDir).toBe('/Library/Application Support/Blackmagic Design/DaVinci Resolve/Developer/Scripting')
    expect(candidates[2]?.scriptingDir).toBe('/opt/resolve/Developer/Scripting')
  })

  it('roots the Windows location at ProgramData and nests a Modules dir', () => {
    process.env.ProgramData = 'D:\\PD'
    const windows = resolveScriptingCandidates()[0]
    expect(windows?.scriptingDir.startsWith('D:\\PD')).toBe(true)
    expect(windows?.modulesDir).toBe(
      join('D:\\PD', 'Blackmagic Design', 'DaVinci Resolve', 'Support', 'Developer', 'Scripting', 'Modules')
    )
  })

  it('falls back to C:\\ProgramData when the variable is unset', () => {
    delete process.env.ProgramData
    expect(resolveScriptingCandidates()[0]?.scriptingDir.startsWith('C:\\ProgramData')).toBe(true)
  })
})

describe('preflightPython', () => {
  it('reports version, major, minor and the imported module path on success', async () => {
    const probe = await preflightPython(
      { command: 'py', args: ['-3'] },
      '/mods',
      jsonExec({ version: '3.12.1', imported: true, detail: '/mods/DaVinciResolveScript.py' })
    )
    expect(probe.version).toBe('3.12.1')
    expect(probe.major).toBe(3)
    expect(probe.minor).toBe(12)
    expect(probe.moduleImported).toBe(true)
    expect(probe.detail).toBe('/mods/DaVinciResolveScript.py')
    expect(probe.command).toBe('py')
    expect(probe.args).toEqual(['-3'])
  })

  it('injects the modules dir onto sys.path only when one is given', async () => {
    const withDir: ExecCall[] = []
    await preflightPython({ command: 'py', args: [] }, '/mods', jsonExec({ version: '3.12.0', imported: true, detail: 'x' }, withDir))
    const withoutDir: ExecCall[] = []
    await preflightPython({ command: 'py', args: [] }, null, jsonExec({ version: '3.12.0', imported: true, detail: 'x' }, withoutDir))
    expect(String(withDir[0]?.args.at(-1))).toContain("sys.path.insert(0, r'''/mods'''")
    expect(String(withoutDir[0]?.args.at(-1))).not.toContain('sys.path.insert')
  })

  it('treats a false imported flag as not importable', async () => {
    const probe = await preflightPython({ command: 'python3', args: [] }, '/mods', jsonExec({ version: '3.6.9', imported: false, detail: 'ImportError: no module' }))
    expect(probe.moduleImported).toBe(false)
    expect(probe.detail).toBe('ImportError: no module')
  })

  it('falls back to a diagnostic detail when the interpreter cannot launch', async () => {
    const probe = await preflightPython({ command: 'py', args: [] }, null, rejectingExec('spawn ENOENT'))
    expect(probe.version).toBe('')
    expect(probe.moduleImported).toBe(false)
    expect(probe.detail).toContain('Interpreter did not respond')
    expect(probe.detail).toContain('spawn ENOENT')
  })

  it('degrades to version 0.0 on malformed output and reads the last stdout line', async () => {
    const bad = await preflightPython({ command: 'py', args: [] }, null, rawExec('not json at all'))
    expect(bad.version).toBe('')
    expect(bad.major).toBe(0)
    expect(bad.minor).toBe(0)
    const noisy = await preflightPython({ command: 'py', args: [] }, null, rawExec(`warning\n${JSON.stringify({ version: '3', imported: true, detail: 'd' })}`))
    expect(noisy.version).toBe('3')
    expect(noisy.major).toBe(3)
    expect(noisy.minor).toBe(0)
  })
})

describe('chooseResolveInterpreter', () => {
  const imported = (version: string) => ({ version, imported: true, detail: `/mods (${version})` })

  it('chooses the first interpreter that imports the module', async () => {
    const choice = await chooseResolveInterpreter('/mods', routedExec({ py: imported('3.12.1') }), [{ command: 'py', args: ['-3'] }])
    expect(choice.chosen?.version).toBe('3.12.1')
    expect(choice.reason).toContain('imported DaVinciResolveScript')
  })

  it('skips interpreters that are not installed', async () => {
    const choice = await chooseResolveInterpreter('/mods', routedExec({ python3: imported('3.11.0') }), [
      { command: 'py', args: ['-3'] },
      { command: 'python3', args: [] }
    ])
    expect(choice.chosen?.command).toBe('python3')
    expect(choice.all.every((probe) => probe.version.length > 0)).toBe(true)
  })

  it('says plainly when a working interpreter is outside the documented range', async () => {
    const choice = await chooseResolveInterpreter('/mods', routedExec({ py: imported('3.12.1') }), [{ command: 'py', args: ['-3'] }])
    expect(choice.reason).toContain('outside the documented 2.7/3.6 range')
  })

  it('does not add the caveat for an in-range interpreter', async () => {
    const choice = await chooseResolveInterpreter('/mods', routedExec({ py: imported('3.6.9') }), [{ command: 'py', args: [] }])
    expect(choice.chosen?.moduleImported).toBe(true)
    expect(choice.reason).not.toContain('outside the documented')
  })

  it('returns no choice but lists installed interpreters when none can import', async () => {
    const choice = await chooseResolveInterpreter('/mods', routedExec({ py: { version: '3.12.1', imported: false, detail: 'ImportError' } }), [{ command: 'py', args: [] }])
    expect(choice.chosen).toBeNull()
    expect(choice.reason).toContain('No interpreter could import')
    expect(choice.reason).toContain('3.12.1')
  })

  it('reports an empty PATH when nothing is installed', async () => {
    const choice = await chooseResolveInterpreter('/mods', routedExec({}), [{ command: 'py', args: [] }])
    expect(choice.chosen).toBeNull()
    expect(choice.reason).toBe('No Python 3 interpreter was found on PATH.')
  })
})

describe('probeResolveConnection', () => {
  const paths = scriptingPaths()

  it('reports a live connection with no hint', async () => {
    const result = await probeResolveConnection({ command: 'py', args: [] }, paths, jsonExec({
      connected: true,
      productName: 'DaVinci Resolve Studio',
      version: '19.0.1',
      page: 'edit'
    }))
    expect(result.connected).toBe(true)
    expect(result.edition).toBe('studio')
    expect(result.version).toBe('19.0.1')
    expect(result.page).toBe('edit')
    expect(result.hint).toBeNull()
  })

  it('turns a refused connection into an actionable preferences hint', async () => {
    const result = await probeResolveConnection({ command: 'py', args: [] }, paths, jsonExec({
      connected: false,
      raw: 'scriptapp returned None'
    }))
    expect(result.connected).toBe(false)
    expect(result.edition).toBe('unknown')
    expect(result.hint).toContain('External scripting using')
    expect(result.raw).toBe('scriptapp returned None')
  })

  it('carries a diagnostic raw string when the interpreter cannot launch', async () => {
    const result = await probeResolveConnection({ command: 'py', args: [] }, paths, rejectingExec('spawn ENOENT'))
    expect(result.connected).toBe(false)
    expect(result.hint).not.toBeNull()
    expect(result.raw).toContain('exit=none')
  })

  it('stays disconnected on malformed output', async () => {
    const result = await probeResolveConnection({ command: 'py', args: [] }, paths, rawExec('garbage'))
    expect(result.connected).toBe(false)
    expect(result.productName).toBe('')
    expect(result.hint).not.toBeNull()
  })
})

describe('filesystem-backed discovery', () => {
  let tempRoot: string

  beforeEach(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'resolve-scripting-'))
  })

  afterEach(async () => {
    await rm(tempRoot, { recursive: true, force: true })
  })

  it('lists the module files present in a real modules directory', async () => {
    const modulesDir = join(tempRoot, 'Modules')
    await mkdir(modulesDir)
    await writeFile(join(modulesDir, 'DaVinciResolveScript.py'), 'x')
    await writeFile(join(modulesDir, 'fusionscript.pyi'), 'x')
    const names = listScriptingModules(scriptingPaths({ modulesDir }))
    expect([...names].sort()).toEqual(['DaVinciResolveScript.py', 'fusionscript.pyi'])
  })

  it('returns an empty list when the modules directory is absent', () => {
    expect(listScriptingModules(scriptingPaths({ modulesDir: join(tempRoot, 'nope') }))).toEqual([])
  })

  it('returns an empty list when the modules path is a file, not a directory', async () => {
    const asFile = join(tempRoot, 'not-a-dir')
    await writeFile(asFile, 'x')
    expect(listScriptingModules(scriptingPaths({ modulesDir: asFile }))).toEqual([])
  })

  it('finds nothing when no candidate executable exists', async () => {
    const found = await discoverResolveInstall(jsonExec({}), [join(tempRoot, 'ghost.exe')])
    expect(found).toBeNull()
  })

  it('returns the first existing executable as the install', async () => {
    const exe = join(tempRoot, 'Resolve.exe')
    await writeFile(exe, 'x')
    const found = await discoverResolveInstall(
      jsonExec({ ProductName: 'DaVinci Resolve Studio', ProductVersion: '19.0.1' }),
      [exe]
    )
    expect(found?.exePath).toBe(exe)
    if (process.platform === 'win32') {
      expect(found?.edition).toBe('studio')
      expect(found?.version).toBe('19.0.1')
    } else {
      expect(found?.edition).toBe('unknown')
    }
  })
})
