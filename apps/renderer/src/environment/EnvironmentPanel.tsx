import { copyText } from '../copy-text'
/**
 * The Environment surface (arreui Part E: E15, E16, E17).
 *
 * This panel is the human face of the records `EnvironmentService` proved. It shows
 * exactly three things, each tied to a real source:
 *
 *  - **Runtimes** (E16): every discovered candidate with its recorded E17 health. A
 *    candidate whose probe failed keeps its failing word; nothing here can invent
 *    "Installed" or "Ready". The project's own requirements sit directly above the
 *    candidates so "what this project needs" and "what this machine has" are read as
 *    two separate facts, never merged into a green check.
 *  - **Effective environment** (E11): the composed plan the spawn paths use, with the
 *    PATH order and every variable's origin. Copying it as a shell export is the only
 *    action, and it refuses to export a sensitive assignment. The same tab carries the
 *    opt-in user-scope exposure: a preview/apply/undo over one user PATH target and
 *    one shim directory, never the system PATH.
 *  - **Platform** (E5.1): the measured facts, with "Not measured" where a measurement
 *    failed - never a zero standing in for an unknown.
 *
 *  - **Repair** (E18): verify SXCLAW-owned store files against their manifests and find
 *    generated shims whose target is gone. Only fixes that touch SXCLAW-owned files and
 *    need no download are automatic; anything else is a recorded plan, not a button.
 *
 *  - **Languages** (first tab): one row per ecosystem the editor can build or run, with
 *    the exact tool it needs, a real version probe, and an install button (or automatic
 *    install when a project of that kind is created). This is the tab that removes the
 *    "no single-file runner" dead end for C, C++, C#, Rust and the rest, and it shows the
 *    installer's own output while it runs.
 *
 * There are no Install / Update / Uninstall buttons for the SXCLAW-managed runtimes: the
 * provisioning jobs (E8) and the signed catalog (E4) are not part of this build, so a
 * button there would be a dead control. The panel says that plainly instead
 * (PROVISIONING_NOTE below is rendered as a scope note, not as a claim of readiness).
 * The Languages tab is different on purpose: it installs machine toolchains through a
 * real installer and reports failure with the installer's own words.
 */

import { LanguageToolchainsPanel } from './LanguageToolchainsPanel'

import type { EnvExposureAction, EnvHealthState, EnvPinTool } from '@openassist/shared-contracts'
import {
  Check,
  ClipboardCopy,
  Cpu,
  HardDrive,
  Info,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  TerminalSquare
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { formatBytes } from '../components/format-bytes'
import { formatDateTime } from '../components/format-datetime'
import { ApplicationSettings } from '../components/HomeSettingsPanels'
import { PermissionsPanel } from '../components/PermissionsPanel'
import { fill } from '../fill-template'
import {
  ATTENTION_STATES,
  consumerName,
  consumerStatusName,
  dependencyInstallable,
  dependencyInstallTask,
  dependencyName,
  dependencySafeInstallable,
  dependencyState,
  dependencyTone,
  healthLabel,
  healthMeta,
  healthSummaryLine,
  isPinnableTool,
  originName,
  planPathRows,
  planVariableRows,
  platformFacts,
  requirementRows,
  shellExport,
  sourceName,
  toolchainRows,
  toolName,
  toolStatusName,
  verificationIsStale,
  type PlatformFact,
  type ShellPlatform
} from './environmentModel'
import { environmentErrorToSx } from './environmentErrorModel'
import { useEnvironmentStore } from './environmentStore'
import { ExposureDialog } from './ExposureDialog'
import { PinVersionDialog } from './PinVersionDialog'
import { RepairPanel } from './RepairPanel'
import { ToolchainSelectionsPanel } from './ToolchainSelectionsPanel'
import { PerformancePanel } from './PerformancePanel'
import { PendingDependenciesPanel } from './PendingDependenciesPanel'

type LocalizedText = Record<keyof typeof en, string>

type Section = 'pending' | 'languages' | 'runtimes' | 'available' | 'repair' | 'verification' | 'environment' | 'platform' | 'performance'

const SECTIONS: readonly Section[] = ['languages', 'pending', 'runtimes', 'available', 'repair', 'verification', 'environment', 'platform', 'performance']

const SECTION_LABEL = {
  languages: 'envTabLanguages',
  runtimes: 'envTabRuntimes',
  available: 'envTabAvailable',
  repair: 'envTabRepair',
  verification: 'envTabVerification',
  environment: 'envTabEnvironment',
  platform: 'envTabPlatform',
  performance: 'envTabPerformance'
} as const

/** The platform-fact row labels. Kept exhaustive off the model's own union. */
const FACT_LABEL: Record<PlatformFact['id'], keyof LocalizedText> = {
  os: 'envFactOs',
  arch: 'envFactArch',
  shells: 'envFactShells',
  disk: 'envFactDisk',
  memory: 'envFactMemory',
  proxy: 'envFactProxy',
  ca: 'envFactCa',
  admin: 'envFactAdmin'
}

const COUNT_ORDER: readonly EnvHealthState[] = ['healthy', ...ATTENTION_STATES, 'unverified']

function HealthBadge({ state, text }: { state: EnvHealthState; text: LocalizedText }): React.JSX.Element {
  const meta = healthMeta(state)
  return (
    <span className="env-health" data-tone={meta.tone} data-state={state} title={healthLabel(state, text)}>
      <i aria-hidden="true">{meta.glyph}</i>
      <span>{healthLabel(state, text)}</span>
    </span>
  )
}

/** The shell a "Copy as shell export" targets, from the measured OS. */
function shellPlatformFor(os: string | null): ShellPlatform {
  if (os === 'win32' || os === 'darwin' || os === 'linux') return os
  const agent = typeof navigator === 'undefined' ? '' : navigator.userAgent
  if (agent.includes('Windows')) return 'win32'
  if (agent.includes('Mac')) return 'darwin'
  return 'linux'
}

export function EnvironmentPanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const snapshot = useEnvironmentStore((state) => state.snapshot)
  const loadState = useEnvironmentStore((state) => state.loadState)
  const busy = useEnvironmentStore((state) => state.busy)
  const error = useEnvironmentStore((state) => state.error)
  const load = useEnvironmentStore((state) => state.load)
  const refresh = useEnvironmentStore((state) => state.refresh)
  const installBusy = useEnvironmentStore((state) => state.installBusy)
  const installDeps = useEnvironmentStore((state) => state.installDeps)
  const verification = useEnvironmentStore((state) => state.verification)
  const verifying = useEnvironmentStore((state) => state.verifying)
  const verify = useEnvironmentStore((state) => state.verify)
  const exposure = useEnvironmentStore((state) => state.exposure)
  const exposureState = useEnvironmentStore((state) => state.exposureState)
  const loadExposure = useEnvironmentStore((state) => state.loadExposure)
  const clearError = useEnvironmentStore((state) => state.clearError)
  const defaultBusy = useEnvironmentStore((state) => state.defaultBusy)
  const setDefaultRuntime = useEnvironmentStore((state) => state.setDefaultRuntime)
  const openSetupChecklist = useEnvironmentStore((state) => state.openSetupChecklist)
  const jobBusyId = useEnvironmentStore((state) => state.jobBusyId)
  const cancelInstallJob = useEnvironmentStore((state) => state.cancelInstall)
  const retryInstallJob = useEnvironmentStore((state) => state.retryInstall)

  // The panel opens on Languages on purpose: a fresh machine's first question is
  // "what does this project need to build/run?", and that is the row view.
  const [section, setSection] = useState<Section>('languages')
  const [attentionOnly, setAttentionOnly] = useState(false)
  const [pinTarget, setPinTarget] = useState<{ tool: EnvPinTool; version: string } | null>(null)
  const [exposureAction, setExposureAction] = useState<EnvExposureAction | null>(null)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const tabsRef = useRef<Array<HTMLButtonElement | null>>([])
  const errorChrome = buildErrorChrome(text)
  const errorRecord = error === null ? null : environmentErrorToSx(error, text)

  // The panel never triggers a probe just by being opened: it reads the cached state
  // first (instant, honest), and the explicit Re-check is the only refresh.
  useEffect(() => {
    if (useEnvironmentStore.getState().snapshot === null) void load()
  }, [load])

  // Exposure is read only when its tab is opened: it touches the real user PATH, so it
  // is never part of the panel's first paint. Re-entering the tab re-reads it, which
  // picks up a pin/refresh that changed the set of managed commands.
  useEffect(() => {
    if (section !== 'environment') return
    void loadExposure()
  }, [section, loadExposure])

  useEffect(() => () => { if (copyTimer.current !== null) clearTimeout(copyTimer.current) }, [])

  const profile = snapshot?.profile ?? null
  const plan = snapshot?.plan ?? null
  const toolchains = snapshot?.toolchains ?? []
  const requirements = snapshot?.requirements ?? []
  const defaults = snapshot?.defaults ?? []
  const summary = snapshot?.summary ?? null
  const rows = toolchainRows(toolchains, plan)
  const visibleRows = attentionOnly ? rows.filter((row) => ATTENTION_STATES.includes(row.toolchain.health)) : rows
  const defaultIds = new Set(defaults.map((entry) => entry.toolchainId))
  const resolvedIds = new Set((plan?.resolved ?? []).map((entry) => entry.toolchainId))
  const staleDefaults = defaults.filter((entry) => !toolchains.some((toolchain) => toolchain.id === entry.toolchainId))
  const requirementsView = requirementRows(requirements)
  const pathRows = planPathRows(plan)
  const variableRows = planVariableRows(plan)
  const facts = platformFacts(profile, text, formatBytes)
  const rawNotes = [...(snapshot?.notes ?? []), ...(profile?.notes ?? [])]
  const counts = summary?.counts ?? {}
  const planId = snapshot?.planId ?? null

  const catalog = useEnvironmentStore((state) => state.catalog)
  const catalogBusy = useEnvironmentStore((state) => state.catalogBusy)
  const loadCatalogStatus = useEnvironmentStore((state) => state.loadCatalogStatus)
  const refreshCatalog = useEnvironmentStore((state) => state.refreshCatalog)
  const installToolchain = useEnvironmentStore((state) => state.installToolchain)
  // E4/E8: read the release status when the tab opens and poll while a job is in
  // flight (progress is real bytes; nothing here invents a percentage).
  useEffect(() => {
    if (section !== 'available') return
    void loadCatalogStatus()
    const timer = setInterval(() => {
      const jobs = useEnvironmentStore.getState().catalog?.jobs ?? []
      const active = jobs.some((job) => job.state !== 'ready' && job.state !== 'failed' && job.state !== 'cancelled' && job.state !== 'denied')
      if (active) void loadCatalogStatus()
    }, 2000)
    return () => clearInterval(timer)
  }, [section, loadCatalogStatus])
  // The APP's own platform (from main), not a renderer guess: the catalog's platform
  // strings match against this fact alone.
  const platformKey = catalog?.platform ?? null
  const activeJobFor = (toolchainId: string): boolean =>
    (catalog?.jobs ?? []).some((job) =>
      job.target === toolchainId &&
      job.state !== 'ready' && job.state !== 'failed' && job.state !== 'cancelled' && job.state !== 'denied'
    )

  const verificationStale = verificationIsStale(verification, planId)
  const currentPlanId = planId ?? verification?.planId ?? null

  const selectSection = (next: Section): void => setSection(next)

  // WAI-ARIA tabs pattern: arrows move (wrapping), Home/End jump; selection follows
  // focus so the panel below always matches the focused tab.
  const onTabKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const index = SECTIONS.indexOf(section)
    if (index === -1) return
    let next = index
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % SECTIONS.length
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index - 1 + SECTIONS.length) % SECTIONS.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = SECTIONS.length - 1
    else return
    event.preventDefault()
    const target = SECTIONS[next]
    if (target === undefined) return
    selectSection(target)
    tabsRef.current[next]?.focus()
  }

  const copyExport = async (): Promise<void> => {
    if (plan === null) return
    const value = shellExport(plan, shellPlatformFor(profile?.os ?? null))
    try {
      if (navigator.clipboard === undefined) throw new Error('clipboard unavailable')
      await copyText(value)
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }
    if (copyTimer.current !== null) clearTimeout(copyTimer.current)
    copyTimer.current = setTimeout(() => setCopyState('idle'), 2000)
  }

  const recheck = (): void => {
    clearError()
    void refresh()
  }

  return (
    <section className="env-panel" aria-labelledby="env-panel-title">
      <header className="env-header">
        <div>
          <small>{text.envEyebrow}</small>
          <h2 id="env-panel-title">{text.envTitle}</h2>
          <p>{text.envIntro}</p>
        </div>
        <button
          type="button"
          className="env-recheck"
          onClick={recheck}
          disabled={busy}
          aria-busy={busy}
        >
          <RefreshCw size={13} className={busy ? 'spin' : undefined} aria-hidden="true" />
          {busy ? text.envRechecking : text.envRecheck}
        </button>
      </header>

      <div className="env-health-summary" role="status" aria-live="polite">
        <strong>{summary === null ? text.envNotChecked : healthSummaryLine(summary, text)}</strong>
        {summary !== null && summary.total > 0 && (
          <span className="env-health-counts">
            {COUNT_ORDER.filter((state) => (counts[state] ?? 0) > 0).map((state) => (
              <span key={state} className="env-health-count" data-tone={healthMeta(state).tone}>
                <i aria-hidden="true">{healthMeta(state).glyph}</i>
                {counts[state]} {healthLabel(state, text)}
              </span>
            ))}
          </span>
        )}
      </div>

      {errorRecord !== null && (
        <ErrorAnatomy
          key={`${errorRecord.what}\u0000${errorRecord.why}`}
          error={errorRecord}
          chrome={errorChrome}
          onDismiss={clearError}
        />
      )}

      <div className="env-section-tabs" role="tablist" aria-label={text.envTabsLabel} onKeyDown={onTabKeyDown}>
        {SECTIONS.map((id, index) => (
          <button
            key={id}
            ref={(element) => { tabsRef.current[index] = element }}
            type="button"
            role="tab"
            id={`env-tab-${id}`}
            aria-selected={section === id}
            aria-controls={`env-tabpanel-${id}`}
            tabIndex={section === id ? 0 : -1}
            data-active={section === id}
            onClick={() => selectSection(id)}
          >
            {id === 'pending' ? 'Pending Dependencies' : text[SECTION_LABEL[id]]}
          </button>
        ))}
      </div>

      {snapshot === null && loadState === 'loading' && (
        <p className="env-loading" role="status">{text.envLoading}</p>
      )}

      {snapshot === null && loadState !== 'loading' && errorRecord === null && (
        <div className="env-empty">
          <Info size={16} aria-hidden="true" />
          <div><strong>{text.envNotChecked}</strong><p>{text.envNotCheckedHint}</p></div>
        </div>
      )}

      {section === 'pending' && <PendingDependenciesPanel />}
      {section === 'languages' && <LanguageToolchainsPanel text={text} />}
      {section === 'runtimes' && <ToolchainSelectionsPanel />}
      {snapshot !== null && section === 'runtimes' && (
        <div className="env-section" role="tabpanel" id="env-tabpanel-runtimes" aria-labelledby="env-tab-runtimes">
          <section className="env-block" aria-labelledby="env-requirements-title">
            <header className="env-block-header">
              <div>
                <h3 id="env-requirements-title">{text.envRequirementsTitle}</h3>
                <p>{text.envRequirementsIntro}</p>
              </div>
            </header>
            {requirementsView.length === 0 ? (
              <div className="env-empty env-empty--inline">
                <Info size={15} aria-hidden="true" />
                <div><strong>{text.envNoRequirements}</strong><p>{text.envNoRequirementsHint}</p></div>
              </div>
            ) : (
              <div className="env-table-wrap">
                <table className="env-table">
                  <thead>
                    <tr>
                      <th scope="col">{text.envRequirementRuntime}</th>
                      <th scope="col">{text.envRequirementConstraint}</th>
                      <th scope="col">{text.envRequirementSource}</th>
                      <th scope="col">{text.envRequirementPkgManager}</th>
                      <th scope="col">{text.envRequirementDeps}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {requirementsView.map((row) => {
                      const deps = dependencyState(row.deps)
                      return (
                        <tr key={row.id}>
                          <td>{row.tool === null ? row.ecosystem : toolName(row.tool, text)}</td>
                          <td><code>{row.constraint ?? text.envNotPinned}</code></td>
                          <td>{row.source === null ? text.envUnknownSource : <code>{row.source}</code>}</td>
                          <td>{row.pkgManager ?? text.envUnknownSource}</td>
                          <td>
                            <span
                              className="env-check-status"
                              data-tone={dependencyTone(deps)}
                              title={row.deps?.missing.length === 0 || row.deps === null
                                ? undefined
                                : row.deps.missing.slice(0, 6).join(', ')}
                            >
                              {dependencyName(deps, text)}
                            </span>
                            {dependencyInstallable(row.ecosystem, deps) && (() => {
                              const task = dependencyInstallTask(row.ecosystem, deps)
                              return task === null ? null : (
                                <button
                                  type="button"
                                  className="env-inline-action"
                                  disabled={installBusy}
                                  onClick={() => { void installDeps(task) }}
                                  title={installBusy ? text.envDepsInstalling : text.envDepsInstall}
                                >
                                  {installBusy ? text.envDepsInstalling : text.envDepsInstall}
                                </button>
                              )
                            })()}
                            {dependencySafeInstallable(row.ecosystem, deps, row.pkgManager) && (() => {
                              const safeTask = dependencyInstallTask(row.ecosystem, deps, true)
                              if (safeTask === null) return null
                              const safeLabel = row.ecosystem === 'python'
                                ? text.envDepsInstallWheels
                                : text.envDepsInstallSafe
                              return (
                                <button
                                  type="button"
                                  className="env-inline-action"
                                  disabled={installBusy}
                                  onClick={() => { void installDeps(safeTask) }}
                                  title={installBusy ? text.envDepsInstalling : safeLabel}
                                >
                                  {installBusy ? text.envDepsInstalling : safeLabel}
                                </button>
                              )
                            })()}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="env-block" aria-labelledby="env-runtimes-title">
            <header className="env-block-header">
              <div>
                <h3 id="env-runtimes-title">{text.envRuntimesTitle}</h3>
                <p>{text.envRuntimesIntro}</p>
              </div>
              <div className="env-block-header-actions">
                <button
                  type="button"
                  className="env-header-action"
                  onClick={openSetupChecklist}
                  title={text.setupChecklistTitle}
                >
                  {text.setupChecklistReopen}
                </button>
                <label className="env-filter">
                  <input
                    type="checkbox"
                    checked={attentionOnly}
                    onChange={(event) => setAttentionOnly(event.target.checked)}
                  />
                  {text.envAttentionOnly}
                </label>
              </div>
            </header>
            {rows.length === 0 ? (
              <div className="env-empty env-empty--inline">
                <ShieldAlert size={15} aria-hidden="true" />
                <div><strong>{text.envNoToolchains}</strong><p>{text.envNoToolchainsHint}</p></div>
              </div>
            ) : visibleRows.length === 0 ? (
              <p className="env-empty-note" role="status">{text.envNoAttention}</p>
            ) : (
              <div className="env-table-wrap">
                <table className="env-table env-table--runtimes">
                  <thead>
                    <tr>
                      <th scope="col">{text.envTableRuntime}</th>
                      <th scope="col">{text.envTableHealth}</th>
                      <th scope="col">{text.envTableUsed}</th>
                      <th scope="col">{text.envTableActions}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map(({ toolchain, usedByProject }) => {
                      const pinTool = isPinnableTool(toolchain.tool) ? toolchain.tool : null
                      const pinVersion =
                        pinTool !== null &&
                        toolchain.version !== null &&
                        (toolchain.health === 'healthy' || toolchain.health === 'outdated')
                          ? toolchain.version
                          : null
                      const pinHint =
                        pinTool === null
                          ? text.envPinNotSupported
                          : pinVersion === null
                            ? text.envPinRequiresHealthy
                            : undefined
                      const isDefault = defaultIds.has(toolchain.id)
                      const defaultUsed = isDefault && resolvedIds.has(toolchain.id)
                      const defaultable = toolchain.health === 'healthy' || toolchain.health === 'outdated'
                      return (
                        <tr key={toolchain.id} data-attention={ATTENTION_STATES.includes(toolchain.health)}>
                          <td>
                            <strong className="env-runtime-name">{toolName(toolchain.tool, text)}</strong>
                            <span className="env-runtime-version">{toolchain.version ?? text.envVersionUnknown}</span>
                            {isDefault && defaultUsed && (
                              <span className="env-default-badge">{text.envDefaultBadge}</span>
                            )}
                            <small className="env-runtime-source">
                              {sourceName(toolchain.source, text)}
                              {' · '}
                              <code title={toolchain.path}>{toolchain.path}</code>
                            </small>
                            {toolchain.note !== null && <small className="env-runtime-note">{toolchain.note}</small>}
                          </td>
                          <td>
                            <HealthBadge state={toolchain.health} text={text} />
                            {isDefault && !defaultUsed && (
                              <small className="env-default-not-used" title={text.envDefaultNotUsedHint}>
                                {text.envDefaultNotUsed}
                              </small>
                            )}
                          </td>
                          <td>
                            <span className="env-used" data-used={usedByProject}>
                              {usedByProject ? text.envUsedYes : text.envUsedNo}
                            </span>
                          </td>
                          <td>
                            <div className="env-row-actions">
                              {isDefault ? (
                                <button
                                  type="button"
                                  className="env-default-action"
                                  disabled={defaultBusy}
                                  onClick={() => void setDefaultRuntime({ tool: toolchain.tool, toolchainId: null })}
                                >
                                  {text.envDefaultClear}
                                </button>
                              ) : defaultable ? (
                                <button
                                  type="button"
                                  className="env-default-action"
                                  disabled={defaultBusy}
                                  onClick={() =>
                                    void setDefaultRuntime({ tool: toolchain.tool, toolchainId: toolchain.id })
                                  }
                                >
                                  {text.envDefaultAction}
                                </button>
                              ) : (
                                <span className="env-action-unavailable" title={text.envDefaultUnavailableTitle}>
                                  {text.envPinUnavailable}
                                </span>
                              )}
                              {pinTool !== null && pinVersion !== null ? (
                                <button
                                  type="button"
                                  className="env-pin-action"
                                  onClick={() => setPinTarget({ tool: pinTool, version: pinVersion })}
                                >
                                  {text.envPinAction}
                                </button>
                              ) : (
                                <span className="env-action-unavailable" title={pinHint}>{text.envPinUnavailable}</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {staleDefaults.length > 0 && (
            <section className="env-default-stale" aria-labelledby="env-default-stale-title" role="status">
              <strong id="env-default-stale-title">{text.envDefaultStaleTitle}</strong>
              <ul>
                {staleDefaults.map((entry) => (
                  <li key={entry.tool}>
                    <span>
                      {toolName(entry.tool, text)} · <code>{entry.toolchainId}</code>
                    </span>
                    <button
                      type="button"
                      className="env-default-action"
                      disabled={defaultBusy}
                      onClick={() => void setDefaultRuntime({ tool: entry.tool, toolchainId: null })}
                    >
                      {text.envDefaultClear}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <p className="env-scope-note">
            <ShieldAlert size={13} aria-hidden="true" />
            <span>{text.envScopeNote}</span>
          </p>
        </div>
      )}


      {section === 'available' && (
        <div className="env-section" role="tabpanel" id="env-tabpanel-available" aria-labelledby="env-tab-available">
          <section className="env-block" aria-labelledby="env-catalog-title">
            <header className="env-block-header">
              <div>
                <h3 id="env-catalog-title">{text.envCatalogTitle}</h3>
                <p>{text.envCatalogIntro}</p>
              </div>
              <button
                type="button"
                className="env-verify"
                onClick={() => void refreshCatalog()}
                disabled={catalogBusy || catalog?.configured !== true}
                aria-busy={catalogBusy}
                title={catalog?.configured === true ? text.envCatalogCheck : text.envCatalogSetup}
              >
                {catalogBusy ? text.envCatalogChecking : text.envCatalogCheck}
              </button>
            </header>

            {catalog === null ? (
              <div className="env-empty env-empty--inline">
                <Info size={15} aria-hidden="true" />
                <div>
                  <strong>{text.envLoading}</strong>
                </div>
              </div>
            ) : catalog.configured !== true ? (
              <div className="env-empty env-empty--inline">
                <Info size={15} aria-hidden="true" />
                <div>
                  <strong>{text.envCatalogSetup}</strong>
                  <p>{catalog.reason ?? text.envCatalogSetupHint}</p>
                  <p><code>node scripts/catalog-publish.mjs --url &lt;hosted catalog.json URL&gt;</code></p>
                </div>
              </div>
            ) : catalog.active === null ? (
              <div className="env-empty env-empty--inline">
                <Info size={15} aria-hidden="true" />
                <div>
                  <strong>{text.envCatalogNoActive}</strong>
                  <p>{fill(text.envCatalogSource, { url: catalog.url ?? '—' })}</p>
                </div>
              </div>
            ) : (
              <>
                <p className="env-plan-meta">
                  <ShieldCheck size={13} aria-hidden="true" />
                  <span>{fill(text.envCatalogActive, { version: String(catalog.active.catalogVersion) })}</span>
                  <small>{fill(text.envCatalogKey, { key: catalog.keyId ?? '—' })}</small>
                </p>
                <div className="env-table-wrap">
                  <table className="env-table">
                    <thead>
                      <tr>
                        <th scope="col">{text.envCatalogToolchain}</th>
                        <th scope="col">{text.envCatalogPlatforms}</th>
                        <th scope="col">{text.envCatalogVerify}</th>
                        <th scope="col">{text.envCatalogAction}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {catalog.active.toolchains.map((toolchain) => {
                        const supported = platformKey !== null && (toolchain.platforms as readonly string[]).includes(platformKey)
                        const busy = activeJobFor(toolchain.id) || catalogBusy
                        return (
                          <tr key={toolchain.id}>
                            <td>
                              <strong>{toolchain.label}</strong>
                              {toolchain.sizeBytes === null ? null : <small> · {formatBytes(toolchain.sizeBytes)}</small>}
                            </td>
                            <td><code>{toolchain.platforms.join(', ')}</code></td>
                            <td><code>{toolchain.verify.type}</code></td>
                            <td>
                              <button
                                type="button"
                                className="env-inline-action"
                                disabled={busy || !supported}
                                onClick={() => void installToolchain(toolchain.id)}
                                title={supported ? text.envCatalogInstall : text.envCatalogPlatformMismatch}
                              >
                                {busy ? text.envDepsInstalling : text.envCatalogInstall}
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {catalog !== null && catalog.jobs.length > 0 && (
              <section className="env-block" aria-labelledby="env-install-jobs-title">
                <h3 id="env-install-jobs-title">{text.envInstallJobs}</h3>
                <ul className="env-install-jobs">
                  {catalog.jobs.map((job) => {
                    const active = !['ready', 'failed', 'cancelled', 'denied'].includes(job.state)
                    const retryable = job.state === 'failed' || job.state === 'cancelled'
                    return (
                      <li key={job.id} data-state={job.state}>
                        <code>{job.target}</code>
                        <span>{job.state}</span>
                        <small>
                          {formatBytes(job.bytes)}
                          {job.totalBytes === null ? '' : ` / ${formatBytes(job.totalBytes)}`}
                        </small>
                        {job.error === null ? null : <small className="env-install-error">{job.error.message}</small>}
                        {active && (
                          <button
                            type="button"
                            className="env-inline-action"
                            disabled={jobBusyId !== null}
                            onClick={() => void cancelInstallJob(job.id)}
                          >
                            {jobBusyId === job.id ? text.envJobCancelling : text.envJobCancel}
                          </button>
                        )}
                        {retryable && (
                          <button
                            type="button"
                            className="env-inline-action"
                            disabled={jobBusyId !== null}
                            onClick={() => void retryInstallJob(job.id)}
                          >
                            {jobBusyId === job.id ? text.envJobRetrying : text.envJobRetry}
                          </button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </section>
            )}
          </section>
        </div>
      )}

      {snapshot !== null && section === 'repair' && <RepairPanel text={text} />}
      {snapshot !== null && section === 'performance' && <PerformancePanel text={text} />}

      {snapshot !== null && section === 'verification' && (
        <div className="env-section" role="tabpanel" id="env-tabpanel-verification" aria-labelledby="env-tab-verification">
          <section className="env-block" aria-labelledby="env-verification-title">
            <header className="env-block-header">
              <div>
                <h3 id="env-verification-title">{text.envVerificationTitle}</h3>
                <p>{text.envVerificationIntro}</p>
              </div>
              <button
                type="button"
                className="env-verify"
                onClick={() => void verify()}
                disabled={verifying || plan === null}
                aria-busy={verifying}
              >
                <ShieldCheck size={13} aria-hidden="true" />
                {verifying ? text.envVerifying : verification === null ? text.envVerifyAction : text.envVerifyAgain}
              </button>
            </header>

            {verification === null ? (
              <div className="env-empty env-empty--inline">
                <ShieldCheck size={15} aria-hidden="true" />
                <div>
                  <strong>{plan === null ? text.envVerificationEmpty : text.envVerificationNever}</strong>
                  <p>{plan === null ? text.envVerificationEmptyHint : text.envVerificationNeverHint}</p>
                </div>
              </div>
            ) : (
              <>
                <p className="env-plan-meta">
                  <ShieldCheck size={13} aria-hidden="true" />
                  <span>{fill(text.envVerificationPlan, { id: verification.planId })}</span>
                  <small>{fill(text.envVerificationComputed, { when: formatDateTime(verification.computedAt) })}</small>
                  <small>
                    {verification.persistedAt === null
                      ? text.envVerificationNotRecorded
                      : fill(text.envVerificationRecorded, { when: formatDateTime(verification.persistedAt) })}
                  </small>
                </p>

                {verificationStale && (
                  <p className="env-verification-stale" role="status">
                    <ShieldAlert size={13} aria-hidden="true" />
                    <span>
                      {fill(text.envVerificationStale, {
                        id: verification.planId,
                        current: currentPlanId ?? text.envNotChecked
                      })}
                    </span>
                  </p>
                )}

                <h4 className="env-verification-subtitle">{text.envVerificationConsumers}</h4>
                <p className="env-verification-hint">{text.envVerificationConsumersIntro}</p>
                <div className="env-table-wrap">
                  <table className="env-table env-table--verification">
                    <thead>
                      <tr>
                        <th scope="col">{text.envVerificationConsumer}</th>
                        <th scope="col">{text.envVerificationResult}</th>
                        <th scope="col">{text.envVerificationDetail}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {verification.consumers.map((check) => (
                        <tr key={check.consumer} data-status={check.status}>
                          <td>{consumerName(check.consumer, text)}</td>
                          <td>
                            <span
                              className="env-check-status"
                              data-tone={check.status === 'same' ? 'success' : check.status === 'different' ? 'danger' : 'muted'}
                            >
                              <i aria-hidden="true">{check.status === 'same' ? '✓' : check.status === 'different' ? '✕' : '?'}</i>
                              {consumerStatusName(check.status, text)}
                            </span>
                          </td>
                          <td>{check.detail === null ? '-' : <small className="env-reason">{check.detail}</small>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <h4 className="env-verification-subtitle">{text.envVerificationTools}</h4>
                <p className="env-verification-hint">{text.envVerificationToolsIntro}</p>
                {verification.tools.length === 0 ? (
                  <div className="env-empty env-empty--inline">
                    <Info size={15} aria-hidden="true" />
                    <div><strong>{text.envVerificationNoTools}</strong><p>{text.envVerificationNoToolsHint}</p></div>
                  </div>
                ) : (
                  <div className="env-table-wrap">
                    <table className="env-table env-table--verification">
                      <thead>
                        <tr>
                          <th scope="col">{text.envTableRuntime}</th>
                          <th scope="col">{text.envVerificationResult}</th>
                          <th scope="col">{text.envVerificationExpected}</th>
                          <th scope="col">{text.envVerificationObserved}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {verification.tools.map((check) => (
                          <tr key={check.tool} data-status={check.status}>
                            <td>{toolName(check.tool, text)}</td>
                            <td>
                              <span
                                className="env-check-status"
                                data-tone={check.status === 'same' ? 'success' : check.status === 'different' || check.status === 'not-found' ? 'danger' : 'muted'}
                              >
                                <i aria-hidden="true">{check.status === 'same' ? '✓' : check.status === 'different' || check.status === 'not-found' ? '✕' : '?'}</i>
                                {toolStatusName(check.status, text)}
                              </span>
                              {check.detail !== null && <small className="env-reason">{check.detail}</small>}
                            </td>
                            <td><code title={check.expectedPath}>{check.expectedPath}</code></td>
                            <td>
                              {check.observedPath === null
                                ? <span className="env-not-measured">{text.envCheckNotFound}</span>
                                : <code title={check.observedPath}>{check.observedPath}</code>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {verification.notes.length > 0 && (
                  <details className="env-raw-notes">
                    <summary>{text.envNotesShow}</summary>
                    <ul>
                      {verification.notes.map((note, index) => <li key={`${index}-${note}`}><code>{note}</code></li>)}
                    </ul>
                  </details>
                )}
              </>
            )}

            <p className="env-scope-note">
              <ShieldAlert size={13} aria-hidden="true" />
              <span>{text.envVerificationScope}</span>
            </p>
          </section>
        </div>
      )}

      {snapshot !== null && section === 'environment' && (
        <div className="env-section" role="tabpanel" id="env-tabpanel-environment" aria-labelledby="env-tab-environment">
          <section className="env-block" aria-labelledby="env-path-title">
            <header className="env-block-header">
              <div>
                <h3 id="env-path-title">{text.envPathTitle}</h3>
                <p>{text.envPathIntro}</p>
              </div>
              <button
                type="button"
                className="env-copy"
                onClick={() => void copyExport()}
                disabled={plan === null}
              >
                {copyState === 'copied' ? <Check size={13} aria-hidden="true" /> : <ClipboardCopy size={13} aria-hidden="true" />}
                {copyState === 'copied' ? text.envCopied : text.envCopyExport}
              </button>
            </header>
            <p className="env-plan-meta">
              <TerminalSquare size={13} aria-hidden="true" />
              <span>
                {plan?.workspaceRoot === null || plan?.workspaceRoot === undefined
                  ? text.envGlobalEnvironment
                  : plan.workspaceRoot}
              </span>
              {plan !== null && <small>{fill(text.envComputedAt, { when: formatDateTime(plan.computedAt) })}</small>}
            </p>
            <p className="env-copy-status" role="status" aria-live="polite">
              {copyState === 'copied' ? text.envCopiedHint : copyState === 'failed' ? text.envCopyFailed : text.envExportHint}
            </p>
            {pathRows.length === 0 ? (
              <div className="env-empty env-empty--inline">
                <Info size={15} aria-hidden="true" />
                <div><strong>{text.envPlanEmpty}</strong><p>{text.envPlanEmptyHint}</p></div>
              </div>
            ) : (
              <div className="env-table-wrap">
                <table className="env-table env-table--path">
                  <thead>
                    <tr>
                      <th scope="col">{text.envPathOrder}</th>
                      <th scope="col">{text.envPathDirectory}</th>
                      <th scope="col">{text.envPathOrigin}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pathRows.map((entry) => (
                      <tr key={`${entry.position}-${entry.directory}`}>
                        <td className="env-path-position">{entry.position}</td>
                        <td>
                          <code title={entry.directory}>{entry.directory}</code>
                          {entry.reason !== null && <small className="env-reason">{entry.reason}</small>}
                        </td>
                        <td>{originName(entry.origin, text)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="env-block" aria-labelledby="env-variables-title">
            <header className="env-block-header">
              <div>
                <h3 id="env-variables-title">{text.envVariablesTitle}</h3>
                <p>{text.envVariablesIntro}</p>
              </div>
            </header>
            {variableRows.length === 0 ? (
              <p className="env-empty-note" role="status">{text.envNoVariables}</p>
            ) : (
              <div className="env-table-wrap">
                <table className="env-table env-table--variables">
                  <thead>
                    <tr>
                      <th scope="col">{text.envVariableKey}</th>
                      <th scope="col">{text.envVariableValue}</th>
                      <th scope="col">{text.envPathOrigin}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {variableRows.map((entry) => (
                      <tr key={entry.key}>
                        <td><code>{entry.key}</code></td>
                        <td><code className="env-value" title={entry.value}>{entry.value}</code></td>
                        <td>
                          {originName(entry.origin, text)}
                          {entry.reason !== null && <small className="env-reason">{entry.reason}</small>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="env-block env-exposure" aria-labelledby="env-exposure-title">
            <header className="env-block-header">
              <div>
                <h3 id="env-exposure-title">{text.envExposureTitle}</h3>
                <p>{text.envExposureIntro}</p>
              </div>
              {exposure !== null && exposure.supported && (
                <button
                  type="button"
                  className="env-exposure-action"
                  onClick={() => setExposureAction(exposure.enabled ? 'disable' : 'enable')}
                  disabled={!exposure.enabled && exposure.commands.length === 0}
                  title={!exposure.enabled && exposure.commands.length === 0 ? text.envExposureNoCommands : undefined}
                >
                  <TerminalSquare size={13} aria-hidden="true" />
                  {exposure.enabled ? text.envExposureDisable : text.envExposureEnable}
                </button>
              )}
            </header>

            {exposure === null ? (
              exposureState === 'ready' ? (
                <div className="env-empty env-empty--inline">
                  <ShieldAlert size={15} aria-hidden="true" />
                  <div>
                    <strong>{text.envExposureReadFailed}</strong>
                    <p>{text.envExposureReadFailedHint}</p>
                  </div>
                </div>
              ) : (
                <p className="env-empty-note" role="status">{text.envExposureLoading}</p>
              )
            ) : !exposure.supported ? (
              <div className="env-empty env-empty--inline">
                <Info size={15} aria-hidden="true" />
                <div>
                  <strong>{text.envExposureUnsupported}</strong>
                  {exposure.reason !== null && <p>{exposure.reason}</p>}
                </div>
              </div>
            ) : (
              <>
                <p className="env-exposure-state" data-enabled={exposure.enabled} role="status">
                  <i aria-hidden="true">{exposure.enabled ? '✓' : '○'}</i>
                  <span>{exposure.enabled ? text.envExposureEnabled : text.envExposureDisabled}</span>
                </p>
                <dl className="env-exposure-facts">
                  <div>
                    <dt>{text.envExposureTarget}</dt>
                    <dd><code>{exposure.target?.label ?? text.envUnknownSource}</code></dd>
                  </div>
                  <div>
                    <dt>{text.envExposureShimDir}</dt>
                    <dd><code>{exposure.shimDirectory ?? text.envNotChecked}</code></dd>
                  </div>
                  <div>
                    <dt>{text.envExposureCommands}</dt>
                    <dd>
                      {exposure.commands.length === 0
                        ? <span className="env-not-measured">{text.envExposureNoCommands}</span>
                        : <span className="env-exposure-command-list">{exposure.commands.join(' · ')}</span>}
                    </dd>
                  </div>
                </dl>
                <p className="env-scope-note">
                  <ShieldAlert size={13} aria-hidden="true" />
                  <span>{text.envExposureScope}</span>
                </p>
              </>
            )}
          </section>
        </div>
      )}

      {snapshot !== null && section === 'platform' && (
        <div className="env-section" role="tabpanel" id="env-tabpanel-platform" aria-labelledby="env-tab-platform">
          {profile === null ? (
            <div className="env-empty">
              <Cpu size={16} aria-hidden="true" />
              <div><strong>{text.envPlatformNoProfile}</strong><p>{text.envPlatformNoProfileHint}</p></div>
            </div>
          ) : (
            <>
              <section className="env-block" aria-labelledby="env-platform-title">
                <header className="env-block-header">
                  <div>
                    <h3 id="env-platform-title">{text.envPlatformTitle}</h3>
                    <p>{text.envPlatformIntro}</p>
                  </div>
                  <small className="env-probed-at">
                    {fill(text.envProbedAt, { when: formatDateTime(profile.probedAt) })}
                  </small>
                </header>
                <dl className="env-facts" aria-label={text.envFactsLabel}>
                  {facts.map((fact) => (
                    <div key={fact.id} className="env-fact">
                      <dt>{text[FACT_LABEL[fact.id]]}</dt>
                      <dd>{fact.value}</dd>
                    </div>
                  ))}
                  <div className="env-fact">
                    <dt>{text.envFactStore}</dt>
                    <dd><HardDrive size={12} aria-hidden="true" /> {text.envStoreManagedNote}</dd>
                  </div>
                </dl>
              </section>
              {rawNotes.length > 0 && (
                <section className="env-block" aria-labelledby="env-notes-title">
                  <header className="env-block-header">
                    <div>
                      <h3 id="env-notes-title">{text.envNotesTitle}</h3>
                      <p>{text.envNotesIntro}</p>
                    </div>
                  </header>
                  <details className="env-raw-notes">
                    <summary>{text.envNotesShow}</summary>
                    <ul>
                      {rawNotes.map((note, index) => <li key={`${index}-${note}`}><code>{note}</code></li>)}
                    </ul>
                  </details>
                </section>
              )}
            </>
          )}
        </div>
      )}

      <PinVersionDialog
        open={pinTarget !== null}
        tool={pinTarget?.tool ?? null}
        initialVersion={pinTarget?.version ?? null}
        text={text}
        onClose={() => setPinTarget(null)}
      />

      <ExposureDialog
        open={exposureAction !== null}
        action={exposureAction ?? 'enable'}
        text={text}
        onClose={() => setExposureAction(null)}
      />
    </section>
  )
}

/**
 * Settings → Environment (E16's location).
 *
 * The right panel keeps ONE Settings tab (the persisted `RightTab` contract cannot
 * grow a second value without a migration), so the split between the existing
 * settings and the Environment surface is a non-persisted sub-tab in the environment
 * store - the same store the E15 status chip uses to jump straight here.
 */
export function SettingsPanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const section = useEnvironmentStore((state) => state.settingsSection)
  const setSection = useEnvironmentStore((state) => state.setSettingsSection)
  const tabsRef = useRef<Array<HTMLButtonElement | null>>([])

  const tabs: ReadonlyArray<{ id: 'general' | 'environment'; label: string }> = [
    { id: 'general', label: text.settingsSubtabGeneral },
    { id: 'environment', label: text.settingsSubtabEnvironment }
  ]

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const index = tabs.findIndex((tab) => tab.id === section)
    if (index === -1) return
    let next = index
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % tabs.length
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index - 1 + tabs.length) % tabs.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = tabs.length - 1
    else return
    event.preventDefault()
    const target = tabs[next]
    if (target === undefined) return
    setSection(target.id)
    tabsRef.current[next]?.focus()
  }

  return (
    <div className="env-settings">
      <div className="env-section-tabs env-settings-tabs" role="tablist" aria-label={text.settingsSubtabsLabel} onKeyDown={onKeyDown}>
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            ref={(element) => { tabsRef.current[index] = element }}
            type="button"
            role="tab"
            aria-selected={section === tab.id}
            tabIndex={section === tab.id ? 0 : -1}
            data-active={section === tab.id}
            onClick={() => setSection(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {/* The existing settings body stays exactly where it is; this wrapper only decides
          WHEN it is shown and never duplicates its rows. */}
      {section === 'environment'
        ? <EnvironmentPanel text={text} />
        : <ApplicationSettings text={text} permissions={<PermissionsPanel text={text} />} />}
    </div>
  )
}
