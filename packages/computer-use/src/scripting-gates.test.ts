import { describe, expect, it } from 'vitest'
import {
  ADOBE_BACKEND_FLOORS,
  PREMIERE_EXTENDSCRIPT_REPORTED_EOS,
  chooseScriptingBackend,
  compareVersions,
  describeBackendVerdict,
  isYearStyleVersion,
  parseVersion,
  type AdobeHostApp,
  type AdobeHostInfo,
  type BackendOption,
  type BackendVerdict,
  type ScriptingBackend
} from './scripting-gates'

const APPS: readonly AdobeHostApp[] = [
  'photoshop',
  'premiere-pro',
  'after-effects',
  'illustrator',
  'indesign'
]

function def<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`expected ${what} to be defined`)
  return value
}

interface HostOverrides {
  version?: string
  installed?: boolean
  uxpPluginDeployed?: boolean
  cepEnabled?: boolean
  cepPanelInstalled?: boolean
  cliScriptProbed?: boolean
}
function hostInfo(app: AdobeHostApp, o: HostOverrides = {}): AdobeHostInfo {
  const base = {
    app,
    version: o.version ?? '26.0',
    installed: o.installed ?? true,
    uxpPluginDeployed: o.uxpPluginDeployed ?? false,
    cepEnabled: o.cepEnabled ?? false,
    cepPanelInstalled: o.cepPanelInstalled ?? false
  }
  return o.cliScriptProbed === undefined
    ? base
    : { ...base, cliScriptProbed: o.cliScriptProbed }
}

function optionFor(verdict: BackendVerdict, backend: ScriptingBackend): BackendOption {
  return def(
    verdict.considered.find((entry) => entry.backend === backend),
    `considered option ${backend}`
  )
}

describe('parseVersion', () => {
  it('parses a dotted numeric version into ordered parts', () => {
    expect(parseVersion('26.5.0')).toEqual([26, 5, 0])
    expect(parseVersion('22.0')).toEqual([22, 0])
  })

  it('parses a single segment', () => {
    expect(parseVersion('2024')).toEqual([2024])
  })

  it('returns null for empty or whitespace-only input', () => {
    expect(parseVersion('')).toBeNull()
    expect(parseVersion('   ')).toBeNull()
  })

  it('returns null when the first segment has no leading digits', () => {
    expect(parseVersion('abc')).toBeNull()
    expect(parseVersion('v25')).toBeNull()
    expect(parseVersion('.5')).toBeNull()
  })
  it('stops at the first non-numeric segment and keeps the numeric prefix', () => {
    expect(parseVersion('25.x')).toEqual([25])
    expect(parseVersion('26.')).toEqual([26])
  })

  it('takes the leading digits of a segment that starts numeric', () => {
    expect(parseVersion('26.5.0-beta')).toEqual([26, 5, 0])
    expect(parseVersion('1.2beta')).toEqual([1, 2])
  })
})

describe('compareVersions', () => {
  it('returns 0 for equal versions', () => {
    expect(compareVersions('22.0', '22.0')).toBe(0)
  })

  it('returns 1 when the left version is greater', () => {
    expect(compareVersions('23.0', '22.0')).toBe(1)
    expect(compareVersions('22.1', '22')).toBe(1)
  })

  it('returns -1 when the left version is smaller', () => {
    expect(compareVersions('21.5', '22.0')).toBe(-1)
  })

  it('pads missing trailing parts with zero', () => {
    expect(compareVersions('22', '22.0')).toBe(0)
    expect(compareVersions('22.0.1', '22')).toBe(1)
  })

  it('returns null when either side is unparseable', () => {
    expect(compareVersions('x', '22')).toBeNull()
    expect(compareVersions('22', '')).toBeNull()
  })
})
describe('isYearStyleVersion', () => {
  it('is true for a year-style build string', () => {
    expect(isYearStyleVersion('2024')).toBe(true)
    expect(isYearStyleVersion('2000')).toBe(true)
  })

  it('is false for a numeric product version below 2000', () => {
    expect(isYearStyleVersion('26.5')).toBe(false)
    expect(isYearStyleVersion('22.0')).toBe(false)
    expect(isYearStyleVersion('1999')).toBe(false)
  })

  it('is false for an unparseable version', () => {
    expect(isYearStyleVersion('')).toBe(false)
    expect(isYearStyleVersion('abc')).toBe(false)
  })
})

describe('ADOBE_BACKEND_FLOORS register', () => {
  it('ships an ExtendScript floor for every host app', () => {
    for (const app of APPS) {
      const hasExtendScript = ADOBE_BACKEND_FLOORS.some(
        (floor) => floor.app === app && floor.backend === 'extendscript'
      )
      expect(hasExtendScript).toBe(true)
    }
  })

  it('records the documented Photoshop UXP floor and floorless reported Premiere UXP', () => {
    const psUxp = def(
      ADOBE_BACKEND_FLOORS.find((f) => f.app === 'photoshop' && f.backend === 'uxp'),
      'photoshop uxp floor'
    )
    expect(psUxp.minVersion).toBe('22.0')
    expect(psUxp.confidence).toBe('documented')

    const prUxp = def(
      ADOBE_BACKEND_FLOORS.find((f) => f.app === 'premiere-pro' && f.backend === 'uxp'),
      'premiere uxp floor'
    )
    expect(prUxp.minVersion).toBeNull()
    expect(prUxp.confidence).toBe('reported')

    expect(PREMIERE_EXTENDSCRIPT_REPORTED_EOS).toBe('2026-09')
  })
})
describe('chooseScriptingBackend — host not installed', () => {
  it('selects no backend and routes to the visual path', () => {
    const verdict = chooseScriptingBackend(hostInfo('photoshop', { installed: false }))
    expect(verdict.backend).toBe('none')
    expect(verdict.invocation).toBe('unavailable')
    expect(verdict.unattended).toBe(false)
    expect(verdict.deprecationWarning).toBeNull()
    expect(verdict.reason).toContain('is not installed')
    expect(verdict.reason).toContain('generic visual path')
    expect(verdict.considered).toHaveLength(3)
  })

  it('marks every considered backend unavailable with documented confidence', () => {
    const verdict = chooseScriptingBackend(hostInfo('illustrator', { installed: false }))
    for (const backend of ['uxp', 'cep', 'extendscript'] as const) {
      const opt = optionFor(verdict, backend)
      expect(opt.usable).toBe(false)
      expect(opt.invocation).toBe('unavailable')
      expect(opt.confidence).toBe('documented')
      expect(opt.reason).toBe('Host is not installed.')
    }
  })
})

describe('chooseScriptingBackend — ExtendScript wins on any installed host', () => {
  it('prefers the ExtendScript CLI for a default Photoshop install', () => {
    const verdict = chooseScriptingBackend(hostInfo('photoshop'))
    expect(verdict.backend).toBe('extendscript')
    expect(verdict.invocation).toBe('cli-script')
    expect(verdict.unattended).toBe(true)
    expect(verdict.deprecationWarning).toBeNull()
    expect(optionFor(verdict, 'extendscript').confidence).toBe('documented')
    expect(verdict.reason).toContain('has not been probed on this install yet')
  })

  it('reflects a successful CLI probe in the reason', () => {
    const verdict = chooseScriptingBackend(hostInfo('photoshop', { cliScriptProbed: true }))
    expect(verdict.backend).toBe('extendscript')
    expect(verdict.reason).toBe('The host accepted a script from the command line in a live probe.')
  })

  it('still selects ExtendScript even after a failed CLI probe', () => {
    const verdict = chooseScriptingBackend(hostInfo('after-effects', { cliScriptProbed: false }))
    expect(verdict.backend).toBe('extendscript')
    expect(verdict.unattended).toBe(true)
    expect(verdict.reason).toContain('did not run the script')
  })
  it('resolves to ExtendScript for every installed host app', () => {
    for (const app of APPS) {
      const verdict = chooseScriptingBackend(hostInfo(app))
      expect(verdict.backend).toBe('extendscript')
      expect(verdict.invocation).toBe('cli-script')
      expect(verdict.unattended).toBe(true)
    }
  })

  it('prefers the CLI even when UXP and CEP are both fully available', () => {
    const verdict = chooseScriptingBackend(
      hostInfo('photoshop', {
        version: '26.0',
        uxpPluginDeployed: true,
        cepEnabled: true,
        cepPanelInstalled: true
      })
    )
    expect(verdict.backend).toBe('extendscript')
    expect(optionFor(verdict, 'uxp').usable).toBe(true)
    expect(optionFor(verdict, 'cep').usable).toBe(true)
  })
})

describe('chooseScriptingBackend — Premiere ExtendScript deprecation', () => {
  it('attaches the reported end-of-support warning for Premiere', () => {
    const verdict = chooseScriptingBackend(hostInfo('premiere-pro'))
    expect(verdict.backend).toBe('extendscript')
    const warning = def(verdict.deprecationWarning, 'premiere deprecation warning')
    expect(warning).toContain('2026-09')
    expect(warning).toContain('reported, not confirmed')
    expect(warning).toContain('must not be quoted as a commitment')
    expect(optionFor(verdict, 'extendscript').confidence).toBe('reported')
  })

  it('does not warn for a host without a reported sunset', () => {
    const verdict = chooseScriptingBackend(hostInfo('photoshop'))
    expect(verdict.deprecationWarning).toBeNull()
  })
})
describe('chooseScriptingBackend — UXP option reasoning', () => {
  it('rejects UXP when no plugin is deployed', () => {
    const opt = optionFor(chooseScriptingBackend(hostInfo('photoshop')), 'uxp')
    expect(opt.usable).toBe(false)
    expect(opt.invocation).toBe('host-panel')
    expect(opt.confidence).toBe('documented')
    expect(opt.reason).toContain('No UXP plugin of ours is deployed')
  })

  it('accepts UXP when a plugin is deployed and the floor is met', () => {
    const opt = optionFor(
      chooseScriptingBackend(hostInfo('photoshop', { version: '22.0', uxpPluginDeployed: true })),
      'uxp'
    )
    expect(opt.usable).toBe(true)
    expect(opt.reason).toBe('A UXP plugin is deployed and the host meets the UXP floor.')
  })

  it('rejects UXP when the host version predates the floor', () => {
    const opt = optionFor(
      chooseScriptingBackend(hostInfo('photoshop', { version: '21.0', uxpPluginDeployed: true })),
      'uxp'
    )
    expect(opt.usable).toBe(false)
    expect(opt.reason).toContain('predates the UXP floor 22.0')
  })

  it('declines Premiere UXP as reported beta-only even with a plugin deployed', () => {
    const opt = optionFor(
      chooseScriptingBackend(hostInfo('premiere-pro', { uxpPluginDeployed: true })),
      'uxp'
    )
    expect(opt.usable).toBe(false)
    expect(opt.confidence).toBe('reported')
    expect(opt.reason).toContain('reported beta-only')
  })

  it('treats a year-style version as usable but flags the floor as unproven', () => {
    const opt = optionFor(
      chooseScriptingBackend(hostInfo('photoshop', { version: '2024', uxpPluginDeployed: true })),
      'uxp'
    )
    expect(opt.usable).toBe(true)
    expect(opt.reason).toContain('cannot be compared to the UXP floor')
    expect(opt.reason).toContain('unproven')
  })
})
describe('chooseScriptingBackend — CEP option reasoning', () => {
  it('rejects CEP when no panel is installed', () => {
    const opt = optionFor(chooseScriptingBackend(hostInfo('photoshop')), 'cep')
    expect(opt.usable).toBe(false)
    expect(opt.confidence).toBe('reported')
    expect(opt.reason).toBe('No CEP panel of ours is installed.')
  })

  it('rejects CEP when the panel is installed but CEP is disabled', () => {
    const opt = optionFor(
      chooseScriptingBackend(hostInfo('photoshop', { cepPanelInstalled: true })),
      'cep'
    )
    expect(opt.usable).toBe(false)
    expect(opt.reason).toContain('CEP is disabled in the host')
  })

  it('accepts CEP when the panel is installed and CEP is enabled', () => {
    const opt = optionFor(
      chooseScriptingBackend(
        hostInfo('photoshop', { version: '26.0', cepPanelInstalled: true, cepEnabled: true })
      ),
      'cep'
    )
    expect(opt.usable).toBe(true)
    expect(opt.reason).toBe('A CEP panel is installed and CEP is enabled.')
  })

  it('rejects CEP below the version floor', () => {
    const opt = optionFor(
      chooseScriptingBackend(
        hostInfo('photoshop', { version: '14.0', cepPanelInstalled: true, cepEnabled: true })
      ),
      'cep'
    )
    expect(opt.usable).toBe(false)
    expect(opt.reason).toContain('predates the CEP floor 15.0')
  })

  it('reports CEP as undocumented for hosts without a CEP floor', () => {
    const opt = optionFor(chooseScriptingBackend(hostInfo('after-effects')), 'cep')
    expect(opt.usable).toBe(false)
    expect(opt.confidence).toBe('unknown')
    expect(opt.reason).toBe('CEP is not a documented surface for after-effects.')
  })
})
describe('describeBackendVerdict', () => {
  it('summarises an unattended verdict without a warning', () => {
    const line = describeBackendVerdict(chooseScriptingBackend(hostInfo('photoshop')))
    expect(line).toContain('photoshop: extendscript')
    expect(line).toContain('runs unattended')
    expect(line).not.toContain('Warning:')
  })

  it('includes the deprecation warning for Premiere', () => {
    const line = describeBackendVerdict(chooseScriptingBackend(hostInfo('premiere-pro')))
    expect(line).toContain('runs unattended')
    expect(line).toContain('Warning:')
    expect(line).toContain('2026-09')
  })

  it('describes a not-installed host as needing the UI', () => {
    const line = describeBackendVerdict(
      chooseScriptingBackend(hostInfo('indesign', { installed: false }))
    )
    expect(line).toContain('indesign: none')
    expect(line).toContain('needs the host UI')
  })
})
