import { mkdtemp, rm } from 'node:fs/promises'
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ExecOutcome, ExecVector } from './adapters-real'
import type { AdobeHostApp } from './scripting-gates'
import {
  discoverAdobeHosts,
  extendScriptTarget,
  inspectAdobeHost,
  inspectPluginDeployment,
  probeExtendScriptEntryPoints,
  wrapExtendScript,
  type DiscoveredHost
} from './adobe-scripting'

interface ExecCall {
  readonly command: string
  readonly args: readonly string[]
  readonly timeoutMs: number | undefined
}

/** Fake exec returning a JSON payload as stdout; optionally records each call. */
const jsonExec = (payload: unknown, calls?: ExecCall[]): ExecVector =>
  (command, args, options) => {
    calls?.push({ command, args, timeoutMs: options?.timeoutMs })
    return Promise.resolve({ code: 0, stdout: JSON.stringify(payload), stderr: '' } satisfies ExecOutcome)
  }

/** Fake exec returning a fixed exit code and stderr, never touching the filesystem. */
const failingExec = (code = 1, stderr = 'boom'): ExecVector =>
  () => Promise.resolve({ code, stdout: '', stderr } satisfies ExecOutcome)

/** Fake exec returning raw stdout verbatim (for registry-shape output). */
const rawExec = (stdout: string, code = 0, stderr = ''): ExecVector =>
  () => Promise.resolve({ code, stdout, stderr } satisfies ExecOutcome)

/** Fake exec that always rejects, simulating a launch failure / missing binary. */
const rejectingExec = (message: string): ExecVector =>
  () => Promise.reject(new Error(message))

/** Fake exec that writes the sentinel (as a real host run would) when args match. */
const sentinelExec = (
  sentinelPath: string,
  when: (args: readonly string[]) => boolean,
  content = `ok:${Date.now()}`,
  calls?: ExecCall[]
): ExecVector =>
  (command, args, options) => {
    calls?.push({ command, args, timeoutMs: options?.timeoutMs })
    if (when(args)) writeFileSync(sentinelPath, content)
    return Promise.resolve({ code: 0, stdout: '', stderr: '' } satisfies ExecOutcome)
  }

const discovered = (overrides: Partial<DiscoveredHost> = {}): DiscoveredHost => ({
  app: 'photoshop',
  version: '25.5.0',
  productName: 'Adobe Photoshop 2024',
  exePath: 'C:\\Program Files\\Adobe\\Adobe Photoshop 2024\\Photoshop.exe',
  folderName: 'Adobe Photoshop 2024',
  versionUnread: false,
  ...overrides
})

describe('extendScriptTarget', () => {
  it('maps each host to its ExtendScript #target name', () => {
    const cases: ReadonlyArray<readonly [AdobeHostApp, string]> = [
      ['photoshop', 'photoshop'],
      ['premiere-pro', 'premierepro'],
      ['after-effects', 'aftereffects'],
      ['illustrator', 'illustrator'],
      ['indesign', 'indesign']
    ]
    for (const [app, target] of cases) expect(extendScriptTarget(app)).toBe(target)
  })

  it('collapses the hyphenated app ids into single-word targets', () => {
    expect(extendScriptTarget('premiere-pro')).toBe('premierepro')
    expect(extendScriptTarget('after-effects')).toBe('aftereffects')
  })
})

describe('wrapExtendScript', () => {
  it('targets Photoshop by default and wraps the body in a try/catch', () => {
    const script = wrapExtendScript('app.doThing();', 'C:\\tmp\\s.txt')
    expect(script.startsWith('#target photoshop')).toBe(true)
    expect(script).toContain('app.doThing();')
    expect(script).toContain('try {')
    expect(script).toContain('} catch (e) {')
  })

  it('honours an explicit target', () => {
    const script = wrapExtendScript('x', 'C:\\s.txt', 'aftereffects')
    expect(script.startsWith('#target aftereffects')).toBe(true)
  })

  it('doubles backslashes in the sentinel path so the JSX string literal stays valid', () => {
    const path = 'C:\\tmp\\s.txt'
    const escaped = path.replace(/\\/g, '\\\\')
    const script = wrapExtendScript('x', path)
    expect(script).toContain(`new File("${escaped}")`)
    expect(script).toContain(`new File("${escaped}.err")`)
  })

  it('writes the ok sentinel on success and an .err file on failure', () => {
    const script = wrapExtendScript('x', 'C:\\s.txt')
    expect(script).toContain('__sentinel.encoding = "UTF-8";')
    expect(script).toContain('__sentinel.write("ok:" + (new Date()).getTime());')
    expect(script).toContain('__err.write(String(e));')
  })
})

describe('discoverAdobeHosts', () => {
  let tempRoot: string
  const saved = {
    pf: process.env.ProgramFiles,
    x86: process.env['ProgramFiles(x86)'],
    w64: process.env.ProgramW6432
  }

  const makeHost = (folder: string, exeName: string, nested = false): string => {
    const dir = nested ? join(tempRoot, 'Adobe', folder, 'Support Files') : join(tempRoot, 'Adobe', folder)
    mkdirSync(dir, { recursive: true })
    const exe = join(dir, exeName)
    writeFileSync(exe, 'x')
    return exe
  }

  beforeEach(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'adobe-discover-'))
    process.env.ProgramFiles = tempRoot
    delete process.env['ProgramFiles(x86)']
    delete process.env.ProgramW6432
  })

  afterEach(async () => {
    if (saved.pf === undefined) delete process.env.ProgramFiles
    else process.env.ProgramFiles = saved.pf
    if (saved.x86 === undefined) delete process.env['ProgramFiles(x86)']
    else process.env['ProgramFiles(x86)'] = saved.x86
    if (saved.w64 === undefined) delete process.env.ProgramW6432
    else process.env.ProgramW6432 = saved.w64
    await rm(tempRoot, { recursive: true, force: true })
  })

  it('reads the version off the executable, not the folder name', async () => {
    const exe = makeHost('Adobe Photoshop 2024', 'Photoshop.exe')
    const hosts = await discoverAdobeHosts(jsonExec({ ProductName: 'Adobe Photoshop 2024', ProductVersion: '25.5.0' }))
    const ps = hosts.find((host) => host.app === 'photoshop')
    expect(ps?.exePath).toBe(exe)
    expect(ps?.version).toBe('25.5.0')
    expect(ps?.productName).toBe('Adobe Photoshop 2024')
    expect(ps?.versionUnread).toBe(false)
  })

  it('finds After Effects one level down in Support Files', async () => {
    const exe = makeHost('Adobe After Effects 2024', 'AfterFX.exe', true)
    const hosts = await discoverAdobeHosts(jsonExec({ ProductName: 'AE', ProductVersion: '24.2' }))
    expect(hosts.find((host) => host.app === 'after-effects')?.exePath).toBe(exe)
  })

  it('marks versionUnread and falls back to the folder name when resources cannot be read', async () => {
    makeHost('Adobe Illustrator 2024', 'Illustrator.exe')
    const hosts = await discoverAdobeHosts(failingExec())
    const ai = hosts.find((host) => host.app === 'illustrator')
    expect(ai?.versionUnread).toBe(true)
    expect(ai?.version).toBe('')
    expect(ai?.productName).toBe('Adobe Illustrator 2024')
  })

  it('discovers multiple hosts under one Adobe root', async () => {
    makeHost('Adobe Photoshop 2024', 'Photoshop.exe')
    makeHost('Adobe InDesign 2024', 'InDesign.exe')
    const hosts = await discoverAdobeHosts(jsonExec({ ProductName: 'x', ProductVersion: '1.0' }))
    expect(new Set(hosts.map((host) => host.app))).toEqual(new Set(['photoshop', 'indesign']))
  })

  it('returns nothing when the Adobe directory is absent', async () => {
    const hosts = await discoverAdobeHosts(jsonExec({ ProductName: 'x', ProductVersion: '1' }))
    expect(hosts).toEqual([])
  })
})

describe('inspectPluginDeployment', () => {
  // A prefix no real plugin folder starts with, so the folder scan is deterministic.
  const prefix = 'sxclaw-fence-nonexistent-'

  it('reports nothing deployed when no folder matches our prefix and CEP debug is off', async () => {
    const state = await inspectPluginDeployment(prefix, failingExec())
    expect(state.uxpDeployed).toBe(false)
    expect(state.uxpPluginIds).toEqual([])
    expect(state.cepInstalled).toBe(false)
    expect(state.cepExtensionIds).toEqual([])
    expect(state.cepDebugOn).toBe(false)
  })

  it('reads CEP PlayerDebugMode from the registry when it is enabled', async () => {
    const state = await inspectPluginDeployment(prefix, rawExec('    PlayerDebugMode    REG_SZ    1\r\n'))
    expect(state.cepDebugOn).toBe(true)
  })

  it('treats a disabled PlayerDebugMode value as CEP debug off', async () => {
    const state = await inspectPluginDeployment(prefix, rawExec('    PlayerDebugMode    REG_SZ    0\r\n'))
    expect(state.cepDebugOn).toBe(false)
  })

  it('treats a registry-query failure as CEP debug off', async () => {
    const state = await inspectPluginDeployment(prefix, rejectingExec('reg missing'))
    expect(state.cepDebugOn).toBe(false)
  })
})

describe('probeExtendScriptEntryPoints', () => {
  let tempRoot: string
  let sentinel: string
  const exe = 'C:\\Adobe\\Photoshop.exe'
  const script = 'C:\\tmp\\probe.jsx'

  beforeEach(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'adobe-probe-'))
    sentinel = join(tempRoot, 'sentinel.txt')
  })

  afterEach(async () => {
    await rm(tempRoot, { recursive: true, force: true })
  })

  it('accepts the first candidate when it writes the sentinel', async () => {
    const calls: ExecCall[] = []
    const result = await probeExtendScriptEntryPoints(exe, script, sentinel, sentinelExec(sentinel, (args) => args[0] === '-r', undefined, calls))
    expect(result.anyVerified).toBe(true)
    expect(result.working).toEqual(['-r <script>'])
    expect(result.attempts.length).toBe(1)
    expect(result.attempts[0]?.sentinelWritten).toBe(true)
    expect(result.attempts[0]?.exitCode).toBe(0)
    expect(result.attempts[0]?.detail).toBe('Script ran and wrote its sentinel.')
    expect(calls.length).toBe(1)
  })

  it('falls through to the -script candidate and records the failed first attempt', async () => {
    const result = await probeExtendScriptEntryPoints(exe, script, sentinel, sentinelExec(sentinel, (args) => args[0] === '-script'))
    expect(result.working).toEqual(['-script <script>'])
    expect(result.attempts.length).toBe(2)
    expect(result.attempts[0]?.sentinelWritten).toBe(false)
    expect(result.attempts[0]?.detail).toContain('No sentinel. exit=0')
    expect(result.attempts[1]?.sentinelWritten).toBe(true)
    expect(result.anyVerified).toBe(true)
  })

  it('tries the bare-script vector last', async () => {
    const result = await probeExtendScriptEntryPoints(exe, script, sentinel, sentinelExec(sentinel, (args) => args.length === 1))
    expect(result.working).toEqual(['<script>'])
    expect(result.attempts.length).toBe(3)
  })
})

describe('probeExtendScriptEntryPoints — failure and timeout handling', () => {
  let tempRoot: string
  let sentinel: string
  const exe = 'C:\\Adobe\\Photoshop.exe'
  const script = 'C:\\tmp\\probe.jsx'

  beforeEach(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'adobe-probe2-'))
    sentinel = join(tempRoot, 'sentinel.txt')
  })

  afterEach(async () => {
    await rm(tempRoot, { recursive: true, force: true })
  })

  it('records no working vector when the sentinel is never written', async () => {
    const result = await probeExtendScriptEntryPoints(exe, script, sentinel, failingExec(0, 'noop'))
    expect(result.anyVerified).toBe(false)
    expect(result.working).toEqual([])
    expect(result.attempts.length).toBe(3)
    expect(result.attempts.every((attempt) => !attempt.sentinelWritten)).toBe(true)
    expect(result.attempts[0]?.detail).toContain('exit=0')
  })

  it('carries a launch failure into the attempt as exit=none with a null exit code', async () => {
    const result = await probeExtendScriptEntryPoints(exe, script, sentinel, rejectingExec('spawn ENOENT'))
    expect(result.anyVerified).toBe(false)
    expect(result.attempts.length).toBe(3)
    expect(result.attempts[0]?.exitCode).toBeNull()
    expect(result.attempts[0]?.detail).toContain('exit=none')
    expect(result.attempts[0]?.detail).toContain('spawn ENOENT')
  })

  it('does not accept a sentinel whose contents are not the ok marker', async () => {
    const result = await probeExtendScriptEntryPoints(exe, script, sentinel, sentinelExec(sentinel, () => true, 'garbage-not-ok'))
    expect(result.anyVerified).toBe(false)
    expect(result.attempts.every((attempt) => !attempt.sentinelWritten)).toBe(true)
  })

  it('passes a bounded default timeout to the launcher, overridable via options', async () => {
    const calls: ExecCall[] = []
    await probeExtendScriptEntryPoints(exe, script, sentinel, sentinelExec(sentinel, () => false, undefined, calls))
    expect(calls[0]?.timeoutMs).toBe(120_000)
    const custom: ExecCall[] = []
    await probeExtendScriptEntryPoints(exe, script, sentinel, sentinelExec(sentinel, () => false, undefined, custom), { timeoutMs: 5_000 })
    expect(custom[0]?.timeoutMs).toBe(5_000)
  })
})

describe('inspectAdobeHost', () => {
  const prefix = 'sxclaw-fence-nonexistent-'

  it('chooses ExtendScript for an installed host even without a live probe', async () => {
    const report = await inspectAdobeHost('photoshop', failingExec(), {
      pluginIdPrefix: prefix,
      hosts: [discovered({ app: 'photoshop', version: '25.5.0' })]
    })
    expect(report.host?.app).toBe('photoshop')
    expect(report.verdict.backend).toBe('extendscript')
    expect(report.verdict.unattended).toBe(true)
    expect(report.extendScriptVerified).toBe(false)
    expect(report.probe).toBeNull()
    expect(report.verdict.reason).toContain('has not been probed')
  })

  it('returns a none verdict when the host is not installed', async () => {
    const report = await inspectAdobeHost('photoshop', failingExec(), {
      pluginIdPrefix: prefix,
      hosts: []
    })
    expect(report.host).toBeNull()
    expect(report.verdict.backend).toBe('none')
    expect(report.verdict.unattended).toBe(false)
    expect(report.extendScriptVerified).toBe(false)
  })

  it('flags the reported Premiere ExtendScript deprecation on its verdict', async () => {
    const report = await inspectAdobeHost('premiere-pro', failingExec(), {
      pluginIdPrefix: prefix,
      hosts: [discovered({ app: 'premiere-pro', version: '24.0.0', productName: 'Adobe Premiere Pro 2024', exePath: 'C:\\x\\Adobe Premiere Pro.exe', folderName: 'Adobe Premiere Pro 2024' })]
    })
    expect(report.verdict.backend).toBe('extendscript')
    expect(report.verdict.deprecationWarning).not.toBeNull()
  })
})

describe('inspectAdobeHost — live ExtendScript probe', () => {
  const prefix = 'sxclaw-fence-nonexistent-'
  let tempRoot: string

  beforeEach(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'adobe-inspect-'))
  })

  afterEach(async () => {
    await rm(tempRoot, { recursive: true, force: true })
  })

  it('verifies ExtendScript through a live probe and feeds the result into the verdict', async () => {
    const sentinel = join(tempRoot, 'sentinel.txt')
    const host = discovered({ app: 'photoshop', version: '25.5.0', exePath: join(tempRoot, 'Photoshop.exe') })
    const exec: ExecVector = (command) => {
      if (command === host.exePath) {
        writeFileSync(sentinel, `ok:${Date.now()}`)
        return Promise.resolve({ code: 0, stdout: '', stderr: '' } satisfies ExecOutcome)
      }
      return Promise.resolve({ code: 1, stdout: '', stderr: '' } satisfies ExecOutcome)
    }
    const report = await inspectAdobeHost('photoshop', exec, {
      pluginIdPrefix: prefix,
      hosts: [host],
      probeScriptPath: join(tempRoot, 'probe.jsx'),
      probeSentinelPath: sentinel
    })
    expect(report.probe).not.toBeNull()
    expect(report.probe?.anyVerified).toBe(true)
    expect(report.extendScriptVerified).toBe(true)
    expect(report.verdict.reason).toContain('live probe')
  })

  it('skips the probe when the host version could not be read', async () => {
    const host = discovered({ app: 'photoshop', version: '', versionUnread: true, exePath: join(tempRoot, 'Photoshop.exe') })
    let launched = false
    const exec: ExecVector = (command) => {
      if (command === host.exePath) launched = true
      return Promise.resolve({ code: 1, stdout: '', stderr: '' } satisfies ExecOutcome)
    }
    const report = await inspectAdobeHost('photoshop', exec, {
      pluginIdPrefix: prefix,
      hosts: [host],
      probeScriptPath: join(tempRoot, 'probe.jsx'),
      probeSentinelPath: join(tempRoot, 'sentinel.txt')
    })
    expect(report.probe).toBeNull()
    expect(launched).toBe(false)
    expect(report.extendScriptVerified).toBe(false)
  })
})
