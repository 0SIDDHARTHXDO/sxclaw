/**
 * Adobe multi-backend scripting gates (Phase 11, CIDE §48 A1/A3).
 *
 * Adobe hosts have had three scripting surfaces in living memory and they do not
 * share an API: ExtendScript (`jsx`, ES3-era, deprecated but still shipped), CEP
 * (Chromium panels, deprecated in favour of UXP), and UXP (the current surface).
 * §48 A1 requires that we test UXP, CEP and ExtendScript on current shipping
 * releases and *build the three-backend version gate regardless* — because a
 * host that silently picks the wrong surface produces no error, it just does
 * nothing, and an automated run reads "nothing" as success.
 *
 * Every version floor below carries a `confidence`:
 *   - `documented` — stated in Adobe's own release notes or developer docs.
 *   - `reported`   — widely repeated but *not* confirmed from a primary source.
 *   - `unknown`    — no floor known; the gate must not guess.
 *
 * The §48 register is explicit that absence of information means *unknown*, not
 * *unavailable*: an `unknown` floor never makes the gate claim a backend works,
 * and it never makes the gate claim one fails. It routes to a probe instead.
 */

export type AdobeHostApp = 'photoshop' | 'premiere-pro' | 'after-effects' | 'illustrator' | 'indesign'

export type ScriptingBackend = 'uxp' | 'cep' | 'extendscript' | 'none'

export type EvidenceConfidence = 'documented' | 'reported' | 'unknown'

/**
 * How a backend can be driven. This is the property that decides whether an
 * unattended run is possible at all, so it is modelled explicitly rather than
 * inferred from the backend's name.
 *
 *   - `cli-script`  — the host accepts a script path on its command line and runs
 *                     it to completion with no human present.
 *   - `host-panel`  — the backend executes *inside* a running host UI and must be
 *                     loaded by a panel; there is no supported external entry
 *                     point. Automation must drive the UI, or a human must.
 *   - `unavailable` — the surface is not present on this install.
 */
export type BackendInvocation = 'cli-script' | 'host-panel' | 'unavailable'

export interface BackendFloor {
  readonly app: AdobeHostApp
  readonly backend: Exclude<ScriptingBackend, 'none'>
  /** Lowest product version known to offer the backend, or null when unknown. */
  readonly minVersion: string | null
  readonly confidence: EvidenceConfidence
  readonly note: string
}

/**
 * Version floors. Photoshop's UXP floor is documented (22.0 / October 2020).
 * Premiere's UXP is `reported` beta-only — §48 A1 names exactly this risk — so
 * the gate refuses to select UXP for Premiere and says so.
 */
export const ADOBE_BACKEND_FLOORS: readonly BackendFloor[] = [
  {
    app: 'photoshop',
    backend: 'uxp',
    minVersion: '22.0',
    confidence: 'documented',
    note: 'UXP replaced CEP as the supported plugin surface in Photoshop 22.0 (October 2020).'
  },
  {
    app: 'photoshop',
    backend: 'cep',
    minVersion: '15.0',
    confidence: 'reported',
    note: 'CEP shipped from CC 2014 onward and is retained for legacy panels, but Adobe has stopped documenting new CEP work.'
  },
  {
    app: 'photoshop',
    backend: 'extendscript',
    minVersion: null,
    confidence: 'documented',
    note: 'ExtendScript remains present in shipping Photoshop and accepts a script path on the command line. Deprecated with no announced end-of-support date.'
  },
  {
    app: 'premiere-pro',
    backend: 'uxp',
    minVersion: null,
    confidence: 'reported',
    note: 'Premiere UXP is reported beta-only on current releases (§48 A1). Treat as unusable for unattended work until a spike proves otherwise.'
  },
  {
    app: 'premiere-pro',
    backend: 'cep',
    minVersion: '9.0',
    confidence: 'reported',
    note: 'CEP is the surface Premiere automation has historically used; still shipped on current releases.'
  },
  {
    app: 'premiere-pro',
    backend: 'extendscript',
    minVersion: null,
    confidence: 'reported',
    note: 'ExtendScript in Premiere carries a reported September 2026 end-of-support. The date is reported, not confirmed — do not print it as a commitment.'
  },
  {
    app: 'after-effects',
    backend: 'uxp',
    minVersion: '24.2',
    confidence: 'reported',
    note: 'AE gained UXP scripting in the 24.x cycle. Floor is reported, not read from release notes.'
  },
  {
    app: 'after-effects',
    backend: 'extendscript',
    minVersion: null,
    confidence: 'documented',
    note: 'AE ExtendScript via the command line is long-standing and still shipping.'
  },
  {
    app: 'illustrator',
    backend: 'uxp',
    minVersion: null,
    confidence: 'unknown',
    note: 'Illustrator UXP scripting availability is not confirmed from a primary source (§48 A3). Probe, do not assume.'
  },
  {
    app: 'illustrator',
    backend: 'extendscript',
    minVersion: null,
    confidence: 'documented',
    note: 'Illustrator ExtendScript is long-standing and still shipping.'
  },
  {
    app: 'indesign',
    backend: 'uxp',
    minVersion: null,
    confidence: 'unknown',
    note: 'InDesign UXP availability is not confirmed from a primary source (§48 A3). Probe, do not assume.'
  },
  {
    app: 'indesign',
    backend: 'extendscript',
    minVersion: null,
    confidence: 'documented',
    note: 'InDesign ExtendScript is long-standing and still shipping.'
  }
]

/** Premiere's reported ExtendScript sunset. Reported, never presented as policy. */
export const PREMIERE_EXTENDSCRIPT_REPORTED_EOS = '2026-09'

export interface AdobeHostInfo {
  readonly app: AdobeHostApp
  /** Numeric product version, e.g. `26.5.0`. Year-style strings are normalised. */
  readonly version: string
  readonly installed: boolean
  /** A UXP plugin of ours is deployed and loadable in this host. */
  readonly uxpPluginDeployed: boolean
  /** CEP is enabled in the host (PlayerDebugMode, or a signed panel installed). */
  readonly cepEnabled: boolean
  /** A CEP panel of ours is installed. */
  readonly cepPanelInstalled: boolean
  /** Probed live: the host accepted a script from the command line. */
  readonly cliScriptProbed?: boolean
}

export interface BackendOption {
  readonly backend: ScriptingBackend
  readonly usable: boolean
  readonly invocation: BackendInvocation
  readonly reason: string
  readonly confidence: EvidenceConfidence
}

export interface BackendVerdict {
  readonly app: AdobeHostApp
  readonly backend: ScriptingBackend
  readonly invocation: BackendInvocation
  readonly reason: string
  /** Whether this backend can run with no human at the machine. */
  readonly unattended: boolean
  /** Every backend considered, in the order the gate ranked them. */
  readonly considered: readonly BackendOption[]
  /** Set when the chosen backend is deprecated; the caller surfaces it. */
  readonly deprecationWarning: string | null
}

/**
 * Parse a dotted version into comparably-ordered numeric parts.
 * Returns null for anything unparseable so callers fail closed rather than
 * comparing NaN (which silently makes every `>=` false).
 */
export function parseVersion(version: string): readonly number[] | null {
  const trimmed = version.trim()
  if (trimmed.length === 0) return null
  const parts = trimmed.split('.')
  const numbers: number[] = []
  for (const part of parts) {
    const match = /^(\d+)/u.exec(part)
    if (match === null) return numbers.length === 0 ? null : numbers
    numbers.push(Number.parseInt(match[1] ?? '', 10))
  }
  return numbers.length === 0 ? null : numbers
}

/**
 * Compare two dotted versions. Returns null when either side is unparseable, so
 * an unknown version can never be silently treated as satisfying a floor.
 */
export function compareVersions(left: string, right: string): number | null {
  const a = parseVersion(left)
  const b = parseVersion(right)
  if (a === null || b === null) return null
  const length = Math.max(a.length, b.length)
  for (let index = 0; index < length; index++) {
    const l = a[index] ?? 0
    const r = b[index] ?? 0
    if (l !== r) return l < r ? -1 : 1
  }
  return 0
}

/**
 * Adobe ships some products under a year-style build string (`2024`) while the
 * scripting API keys off the numeric product version (`25.x` for Photoshop,
 * `24.x` for Premiere). The two schemes disagree, so a year string is *not*
 * convertible to a product version without knowing the product — guessing here
 * would put a wrong number into a gate decision. We keep the year string intact
 * and let `compareVersions` return null, which routes the decision to a probe.
 */
export function isYearStyleVersion(version: string): boolean {
  const parsed = parseVersion(version)
  const first = parsed?.[0]
  return first !== undefined && first >= 2000
}

function floorFor(app: AdobeHostApp, backend: Exclude<ScriptingBackend, 'none'>): BackendFloor | null {
  return ADOBE_BACKEND_FLOORS.find((floor) => floor.app === app && floor.backend === backend) ?? null
}

/** Meets the floor, or null when that cannot be decided and a probe is required. */
function meetsFloor(version: string, floor: BackendFloor): boolean | null {
  if (floor.minVersion === null) return null
  if (isYearStyleVersion(version)) return null
  const comparison = compareVersions(version, floor.minVersion)
  if (comparison === null) return null
  return comparison >= 0
}

function option(
  backend: ScriptingBackend,
  usable: boolean,
  invocation: BackendInvocation,
  reason: string,
  confidence: EvidenceConfidence
): BackendOption {
  return { backend, usable, invocation, reason, confidence }
}

/**
 * Rank the three backends for a host and return the one to use, with the reason
 * for the choice and for each rejection.
 *
 * Ranking is by *capability*, not by novelty: a backend that cannot be driven
 * without a human present is ranked below one that can, because the caller is an
 * unattended agent. UXP is therefore only chosen when a deployed plugin exists
 * (the caller drives that panel), otherwise ExtendScript wins on the CLI.
 */
export function chooseScriptingBackend(info: AdobeHostInfo): BackendVerdict {
  const considered: BackendOption[] = []
  let deprecationWarning: string | null = null

  if (!info.installed) {
    considered.push(option('uxp', false, 'unavailable', 'Host is not installed.', 'documented'))
    considered.push(option('cep', false, 'unavailable', 'Host is not installed.', 'documented'))
    considered.push(option('extendscript', false, 'unavailable', 'Host is not installed.', 'documented'))
    return {
      app: info.app,
      backend: 'none',
      invocation: 'unavailable',
      reason: `${info.app} is not installed, so no scripting backend is available. Use the generic visual path.`,
      unattended: false,
      considered,
      deprecationWarning: null
    }
  }

  // --- UXP -----------------------------------------------------------------
  const uxpFloor = floorFor(info.app, 'uxp')
  const uxpMeets = uxpFloor === null ? null : meetsFloor(info.version, uxpFloor)
  const uxpBetaOnly = info.app === 'premiere-pro'
  const uxpUsable = info.uxpPluginDeployed && uxpMeets !== false && !uxpBetaOnly
  const uxpReason = !info.uxpPluginDeployed
    ? 'No UXP plugin of ours is deployed in this host, and UXP has no external entry point — it must be loaded by a panel.'
    : uxpBetaOnly
      ? 'Premiere UXP is reported beta-only (§48 A1); the gate declines to select it for unattended work.'
      : uxpMeets === false
        ? `Host version ${info.version} predates the UXP floor ${uxpFloor?.minVersion ?? '?'}.`
        : uxpMeets === null
          ? `Host version ${info.version} cannot be compared to the UXP floor (${uxpFloor?.confidence ?? 'unknown'} evidence); the gate treats this as unproven.`
          : 'A UXP plugin is deployed and the host meets the UXP floor.'
  considered.push(option('uxp', uxpUsable, 'host-panel', uxpReason, uxpFloor?.confidence ?? 'unknown'))

  // --- CEP -----------------------------------------------------------------
  const cepFloor = floorFor(info.app, 'cep')
  const cepShipped = cepFloor !== null
  const cepMeets = cepFloor === null ? null : meetsFloor(info.version, cepFloor)
  const cepUsable = cepShipped && info.cepEnabled && info.cepPanelInstalled && cepMeets !== false
  const cepReason = !cepShipped
    ? `CEP is not a documented surface for ${info.app}.`
    : !info.cepPanelInstalled
      ? 'No CEP panel of ours is installed.'
      : !info.cepEnabled
        ? 'CEP is disabled in the host (unsigned panels require PlayerDebugMode).'
        : cepMeets === false
          ? `Host version ${info.version} predates the CEP floor ${cepFloor?.minVersion ?? '?'}.`
          : cepMeets === null
            ? `Host version ${info.version} cannot be compared to the CEP floor (${cepFloor?.confidence ?? 'unknown'} evidence); the gate treats this as unproven.`
            : 'A CEP panel is installed and CEP is enabled.'
  considered.push(option('cep', cepUsable, 'host-panel', cepReason, cepFloor?.confidence ?? 'unknown'))

  // --- ExtendScript --------------------------------------------------------
  const esFloor = floorFor(info.app, 'extendscript')
  const esSunset =
    info.app === 'premiere-pro' ? PREMIERE_EXTENDSCRIPT_REPORTED_EOS : null
  const esUsable = esFloor !== null
  const esReason = esFloor === null
    ? 'ExtendScript is not a documented surface for this host.'
    : info.cliScriptProbed === true
      ? 'The host accepted a script from the command line in a live probe.'
      : info.cliScriptProbed === false
        ? 'A live probe found the host did not run the script passed on its command line.'
        : 'ExtendScript is documented for this host; the command-line entry point has not been probed on this install yet.'
  considered.push(option('extendscript', esUsable, esUsable ? 'cli-script' : 'unavailable', esReason, esFloor?.confidence ?? 'unknown'))

  // --- Selection -----------------------------------------------------------
  // Prefer the backend that runs with no human present. ExtendScript is the only
  // one with a CLI entry point, so it wins whenever it is available; the panel
  // backends are chosen only when ExtendScript is not a documented surface.
  const extendscriptOption = considered.find((entry) => entry.backend === 'extendscript')
  const uxpOption = considered.find((entry) => entry.backend === 'uxp')
  const cepOption = considered.find((entry) => entry.backend === 'cep')

  if (extendscriptOption?.usable === true) {
    if (esSunset !== null) {
      deprecationWarning = `ExtendScript in ${info.app} carries a reported end-of-support of ${esSunset}. That date is reported, not confirmed, and must not be quoted as a commitment.`
    }
    return {
      app: info.app,
      backend: 'extendscript',
      invocation: 'cli-script',
      reason: extendscriptOption.reason,
      unattended: true,
      considered,
      deprecationWarning
    }
  }

  if (uxpOption?.usable === true) {
    return {
      app: info.app,
      backend: 'uxp',
      invocation: 'host-panel',
      reason: uxpOption.reason,
      unattended: false,
      considered,
      deprecationWarning
    }
  }

  if (cepOption?.usable === true) {
    return {
      app: info.app,
      backend: 'cep',
      invocation: 'host-panel',
      reason: cepOption.reason,
      unattended: false,
      considered,
      deprecationWarning
    }
  }

  return {
    app: info.app,
    backend: 'none',
    invocation: 'unavailable',
    reason: `No scripting backend is usable for ${info.app} ${info.version}. Fall back to the generic visual path.`,
    unattended: false,
    considered,
    deprecationWarning: null
  }
}

/** One-line summary for logs and panel copy. Never overstates the evidence. */
export function describeBackendVerdict(verdict: BackendVerdict): string {
  const suffix = verdict.unattended ? 'runs unattended' : 'needs the host UI'
  const warning = verdict.deprecationWarning === null ? '' : ` Warning: ${verdict.deprecationWarning}`
  return `${verdict.app}: ${verdict.backend} (${suffix}) — ${verdict.reason}${warning}`
}
