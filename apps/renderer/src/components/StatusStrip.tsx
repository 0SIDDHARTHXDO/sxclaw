import { BellOff, LoaderCircle, ShieldCheck, Wifi, WifiOff } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useActivity } from './activity-store'
import type { en } from '../locales/en'
import { useShellStore } from '../store'
import { inQuietHours } from '../quiet-hours'
import { fill } from '../fill-template'
import {
  chipReason,
  chipText,
  healthLabel,
  healthMeta,
  isPinnableTool,
  runtimeChips
} from '../environment/environmentModel'
import { useEnvironmentStore } from '../environment/environmentStore'
import { PinVersionDialog } from '../environment/PinVersionDialog'
import type { EnvPinTool } from '@openassist/shared-contracts'

type LocalizedText = Record<keyof typeof en, string>

/**
 * StatusStrip — the 24px shell status bar (PRD shell §4). A quiet readout of
 * genuinely-true global state only (RULE B): the app's local-first nature,
 * live network connectivity (§555 "Connectivity dot + label"), the live
 * running-task count (§33.2 Level 0 Ambient), whether quiet hours are currently
 * silencing alerts (§33.3), the active section, and the current theme/language
 * (which double as quick toggles). It never displays a status that isn't real
 * app state.
 */
export function StatusStrip({ text, children }: { text: LocalizedText; children?: React.ReactNode }): React.JSX.Element {
  const section = useShellStore((state) => state.primarySection)
  const theme = useShellStore((state) => state.theme)
  const language = useShellStore((state) => state.language)
  const toggleTheme = useShellStore((state) => state.toggleTheme)
  const toggleLanguage = useShellStore((state) => state.toggleLanguage)
  // §33.2 Level 0 (Ambient): the honest live running-task count ("◐ 2"), read
  // straight from the same useActivity store the IconRail dot consumes — the
  // exact real turnIds from chat.onEvent, nothing fabricated (RULE A). Rendered
  // only when something is genuinely running, so the quiet strip stays quiet by
  // default (P10) and never shows a phantom "0".
  const runningCount = useActivity((state) => state.activeTurnIds.length)

  // E15 status chips — the runtimes THIS project's manifests ask for, read from the
  // same snapshot the Environment panel renders. They are compact, attention-first and
  // capped at two; the overflow count opens a dialog with every chip and its real
  // reason. With no project manifest there is nothing to claim, so no chip renders.
  const envSnapshot = useEnvironmentStore((state) => state.snapshot)
  const envBusy = useEnvironmentStore((state) => state.busy)
  const refreshEnvironment = useEnvironmentStore((state) => state.refresh)
  const openEnvironment = useEnvironmentStore((state) => state.openEnvironment)
  const [envOpen, setEnvOpen] = useState(false)
  const [pinTarget, setPinTarget] = useState<{ tool: EnvPinTool; version: string } | null>(null)
  const envWrapRef = useRef<HTMLDivElement>(null)
  const envPopoverRef = useRef<HTMLDivElement>(null)
  const envTriggerRef = useRef<HTMLButtonElement | null>(null)
  const envChips = runtimeChips(
    envSnapshot?.plan ?? null,
    envSnapshot?.requirements ?? [],
    envSnapshot?.toolchains ?? [],
    2
  )
  const allEnvChips = runtimeChips(
    envSnapshot?.plan ?? null,
    envSnapshot?.requirements ?? [],
    envSnapshot?.toolchains ?? [],
    32
  )

  useEffect(() => {
    if (!envOpen) return
    envPopoverRef.current?.focus()
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setEnvOpen(false)
      envTriggerRef.current?.focus()
    }
    const onPointer = (event: PointerEvent): void => {
      if (envWrapRef.current?.contains(event.target as Node) === true) return
      setEnvOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointer)
    }
  }, [envOpen])

  // Live connectivity, straight from the browser (§555). navigator.onLine plus
  // the 'online'/'offline' window events are the real, unfaked signal — no
  // fabricated "reconnecting" state or paused-task count is shown, only what is
  // genuinely known (RULE A). Offline means cloud models can't be reached;
  // local models keep working, which the tooltip explains.
  const [online, setOnline] = useState<boolean>(() => navigator.onLine)
  useEffect(() => {
    const update = (): void => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])

  // §33.3 Level 0 (Ambient): when quiet hours are silencing the interruptive
  // rungs, SAY so — otherwise a swallowed completion toast / OS notification looks
  // like a bug. Reads the same AppSettings.quietHours* schedule the shell ladder
  // gates on (loaded once, refreshed on 'openassist:settings-changed') and shares
  // the exact inQuietHours predicate (RULE A: the cue is the same truth that acts).
  // A 30s tick re-evaluates so the badge appears/clears as the clock crosses the
  // window edge even without a settings change.
  const [schedule, setSchedule] = useState<{ enabled: boolean; from: string; to: string }>({
    enabled: false,
    from: '22:00',
    to: '07:00'
  })
  const [quiet, setQuiet] = useState(false)
  useEffect(() => {
    const load = (): void => {
      void window.desktopApi.app.getSettings().then((result) => {
        if (result.ok) {
          setSchedule({
            enabled: result.data.quietHoursEnabled,
            from: result.data.quietHoursFrom,
            to: result.data.quietHoursTo
          })
        }
      })
    }
    load()
    window.addEventListener('openassist:settings-changed', load)
    return () => window.removeEventListener('openassist:settings-changed', load)
  }, [])
  useEffect(() => {
    const evaluate = (): void => setQuiet(inQuietHours(schedule.enabled, schedule.from, schedule.to, new Date()))
    evaluate()
    const id = window.setInterval(evaluate, 30000)
    return () => window.clearInterval(id)
  }, [schedule])

  const sectionLabel =
    section === 'agent' ? text.statusSectionAgent
    : section === 'operator' ? text.statusSectionOperator
    : section === 'computer' ? text.statusSectionComputer
    : text.statusSectionCode

  return (
    <footer className="status-strip" role="contentinfo" tabIndex={-1}>
      <span className="status-item status-local" title={text.statusLocalHint}>
        <ShieldCheck size={13} strokeWidth={1.8} />
        {text.statusLocal}
      </span>
      <span className="status-sep" aria-hidden="true" />
      <span
        className="status-item status-connectivity"
        data-online={online}
        title={online ? text.statusOnline : text.statusOfflineHint}
      >
        {online ? <Wifi size={13} strokeWidth={1.8} /> : <WifiOff size={13} strokeWidth={1.8} />}
        {online ? text.statusOnline : text.statusOffline}
      </span>
      <span className="status-sep" aria-hidden="true" />
      <span className="status-item status-section">
        <i className="status-dot" aria-hidden="true" />
        {sectionLabel}
      </span>
      {runningCount > 0 && (
        <>
          <span className="status-sep" aria-hidden="true" />
          <span className="status-item status-running">
            <LoaderCircle size={13} strokeWidth={1.8} />
            {`${runningCount} ${text.statusRunning}`}
          </span>
        </>
      )}
      {quiet && (
        <>
          <span className="status-sep" aria-hidden="true" />
          <span className="status-item status-quiet" title={text.statusQuietHint}>
            <BellOff size={13} strokeWidth={1.8} />
            {text.settingsQuietHours}
          </span>
        </>
      )}
      {envChips.total > 0 && (
        <>
          <span className="status-sep" aria-hidden="true" />
          <div className="status-env" ref={envWrapRef}>
            {envChips.visible.length === 0 && (
              // A workspace with no resolved runtime yet still needs a door to the
              // Environment surface: without this fallback the popover (and its
              // "Open Project Environment") was reachable only after a first
              // successful resolution.
              <button
                type="button"
                className="status-item status-env-chip"
                data-tone="muted"
                aria-haspopup="dialog"
                aria-expanded={envOpen}
                title={text.envNotChecked}
                onClick={(event) => {
                  envTriggerRef.current = event.currentTarget
                  setEnvOpen((open) => !open)
                }}
              >
                <i aria-hidden="true">○</i>
                <span>{text.envNotChecked}</span>
              </button>
            )}
            {envChips.visible.map((chip) => {
              const meta = healthMeta(chip.health)
              return (
                <button
                  key={chip.tool}
                  type="button"
                  className="status-item status-env-chip"
                  data-tone={meta.tone}
                  aria-haspopup="dialog"
                  aria-expanded={envOpen}
                  aria-label={`${chipText(chip, text)} — ${healthLabel(chip.health, text)}`}
                  title={chipReason(chip, text)}
                  onClick={(event) => {
                    envTriggerRef.current = event.currentTarget
                    setEnvOpen((open) => !open)
                  }}
                >
                  <i aria-hidden="true">{meta.glyph}</i>
                  <span>{chipText(chip, text)}</span>
                </button>
              )
            })}
            {envChips.overflow > 0 && (
              <button
                type="button"
                className="status-item status-env-chip status-env-overflow"
                aria-haspopup="dialog"
                aria-expanded={envOpen}
                aria-label={fill(text.envChipOverflow, { count: String(envChips.overflow) })}
                onClick={(event) => {
                  envTriggerRef.current = event.currentTarget
                  setEnvOpen((open) => !open)
                }}
              >
                {fill(text.envChipOverflow, { count: String(envChips.overflow) })}
              </button>
            )}
            {envOpen && (
              <div
                className="status-env-popover"
                role="dialog"
                aria-label={text.envPopoverTitle}
                tabIndex={-1}
                ref={envPopoverRef}
              >
                <header>
                  <strong>{text.envPopoverTitle}</strong>
                  <p>{text.envPopoverIntro}</p>
                </header>
                <ul>
                  {allEnvChips.visible.map((chip) => {
                    const meta = healthMeta(chip.health)
                    const pinCandidate =
                      chip.resolved !== null &&
                      chip.resolved.version !== null &&
                      isPinnableTool(chip.tool) &&
                      (chip.health === 'healthy' || chip.health === 'outdated')
                        ? { tool: chip.tool, version: chip.resolved.version }
                        : null
                    return (
                      <li key={chip.tool} data-tone={meta.tone}>
                        <span className="status-env-chip-glyph" aria-hidden="true">{meta.glyph}</span>
                        <span className="status-env-popover-text">
                          <strong>{chipText(chip, text)}</strong>
                          <small>{healthLabel(chip.health, text)} · {chipReason(chip, text)}</small>
                        </span>
                        {pinCandidate !== null && (
                          <button
                            type="button"
                            className="status-env-pin"
                            onClick={() => {
                              setEnvOpen(false)
                              setPinTarget(pinCandidate)
                            }}
                          >
                            {text.envPinAction}
                          </button>
                        )}
                      </li>
                    )
                  })}
                </ul>
                <div className="status-env-actions">
                  <button type="button" onClick={() => void refreshEnvironment()} disabled={envBusy}>
                    {envBusy ? text.envRechecking : text.envRecheck}
                  </button>
                  <button
                    type="button"
                    className="status-env-open"
                    onClick={() => {
                      setEnvOpen(false)
                      openEnvironment()
                    }}
                  >
                    {text.envOpenEnvironment}
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}
      <span className="status-spacer" />
      {children}
      <button className="status-item status-toggle" onClick={toggleLanguage} title={text.statusToggleLanguage}>
        {language === 'en' ? 'EN' : 'हिं'}
      </button>
      <button className="status-item status-toggle" onClick={toggleTheme} title={text.statusToggleTheme}>
        {theme === 'dark' ? text.statusThemeDark : text.statusThemeLight}
      </button>
      <PinVersionDialog
        open={pinTarget !== null}
        tool={pinTarget?.tool ?? null}
        initialVersion={pinTarget?.version ?? null}
        text={text}
        onClose={() => setPinTarget(null)}
      />
    </footer>
  )
}
