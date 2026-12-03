// Mission Control shell (PRD §10.2 layout · §10.12 responsive · §10.13 keyboard · §10.14 a11y). The
// assembly point for M6: it composes the already-built surfaces — Run Header, Step Track, Live
// Surface, the Steer Bar ↔ Completion Summary swap (with the Follow-up Composer beneath a completed
// run), the Timeline Scrubber, and the Inspector (Now / Approvals / …) — over one runtime store.
// Every derivation comes from missionModel; the Live Surface, Detail column and the Context/Messages/
// Log tabs are slots the host fills as those surfaces land (§10.4 etc.), so this stays additive and
// the layout is faithful today. Presentation + wiring only; no run state is invented here.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { MoreHorizontal, Pause, Play, Square } from 'lucide-react'
import { Core, CustodyGlyph } from '../aperture'
import type { MentionCandidate } from '../command'
import {
  activeApproval, getRun, isRunTerminal, runCoreState, runProgress, runStatusLine,
  type ActionKind, type Id, type Output, type RunStore, type ScrubberTick,
} from '../runtime'
import { StepTrack } from './StepTrack'
import { Scrubber } from './Scrubber'
import { SteerBar } from './SteerBar'
import { NowTab } from './NowTab'
import { ApprovalsTab } from './ApprovalsTab'
import { CompletionSummary } from './CompletionSummary'
import { isSteerPaused, pauseToggleLabel } from './steerBarModel'
import type { ApprovalScope, DenyChoice } from './approvalModel'
import type { OutputActionId } from './completionModel'
import {
  DETAIL_COLUMN_MIN_WIDTH, DETAIL_COLUMN_PX, INSPECTOR_AUTOCLOSE_MAX_WIDTH, INSPECTOR_PX, MISSION_TABS,
  approvalNeededAnnouncement, bottomSurface, missionHotkey, missionLayout, missionTabByKey,
  scrubberVisible, stageKind, stepChangeAnnouncement, type MissionTab,
} from './missionModel'
export interface MissionControlProps {
  store: RunStore
  runId: Id
  /** Objective headline (type.title.m, one-line ellipsis). Falls back to the status line alone. */
  objective?: string
  modelLabel?: string
  profileLabel?: string
  // --- Run Header + custody controls ---
  onPause?: () => void
  onResume?: () => void
  onStop?: () => void
  onTakeOver?: () => void
  onHandBack?: () => void
  onOverflow?: () => void
  // --- Steer Bar ---
  contextCandidates?: readonly MentionCandidate[]
  onSteer?: (text: string, context: Id[]) => void
  onAttach?: () => void
  // --- Approvals (Now + Approvals tabs) ---
  onApprove?: (approvalId: Id, opts: { editedPayload?: unknown; remember?: ApprovalScope }) => void
  onDeny?: (approvalId: Id, choice: DenyChoice) => void
  // --- Scrubber ---
  onScrub?: (actionIndex: number) => void
  thumbnailSrc?: (tick: ScrubberTick) => string | undefined
  // --- Completion Summary ---
  onSummaryAction?: (id: string) => void
  onOutputAction?: (output: Output, action: OutputActionId) => void
  onFilter?: (kind: ActionKind) => void
  // --- Slots for surfaces that land later (§10.4 Live Surface, Detail column, Inspector panels) ---
  liveSurface?: React.ReactNode
  detailPanel?: React.ReactNode
  followUpComposer?: React.ReactNode
  contextPanel?: React.ReactNode
  messagesPanel?: React.ReactNode
  logPanel?: React.ReactNode
  /** Signalled whenever the responsive Rail-collapse state changes (the shell owns the Rail). */
  onRailCollapsedChange?: (collapsed: boolean) => void
  className?: string
}

// An Inspector tab whose surface has not landed yet renders a quiet empty state rather than a blank
// panel, so the five-tab structure (§10.2) is faithful before Context / Messages / Log are wired.
function EmptyPanel({ label }: { label: string }): React.JSX.Element {
  return (
    <div className="ap-mission-empty" role="note">
      <p className="t-body-s ap-mission-empty-title">{label}</p>
      <p className="t-body-s ap-mission-empty-sub">Nothing to show yet.</p>
    </div>
  )
}

// Is the keydown target a text-editing surface? Bare letter keys are suppressed there (§10.13).
function isEditingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  const tag = el.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  return el.isContentEditable
}

// Physical Period/Slash carry '.'/'/' regardless of Shift; the model keys on the logical char so the
// Ctrl+Shift+. chord survives (Shift would otherwise rewrite e.key '.' → '>'). Letters stay as e.key.
function logicalKey(e: React.KeyboardEvent): string {
  if (e.code === 'Period') return '.'
  if (e.code === 'Slash') return '/'
  return e.key
}

/**
 * The §10.2 Mission Control shell. Reads one run out of `store`, derives the whole layout / keyboard /
 * a11y surface from `missionModel`, and composes the built surfaces over it. Renders nothing when the
 * run is absent (the host has not launched it yet). Additive: nothing here mutates run state.
 */
export function MissionControl(props: MissionControlProps): React.JSX.Element | null {
  const { store, runId } = props
  const run = getRun(store, runId)

  const rootRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const steerWrapRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 1440, h: 900 })
  const [tab, setTab] = useState<MissionTab>('now')
  // null = follow the responsive default; a boolean = the user's explicit toggle for this width.
  const [userInspector, setUserInspector] = useState<boolean | null>(null)
  const [nowMs, setNowMs] = useState<number>(() => Date.now())

  // Measure the shell so the responsive bands (§10.12) key off real width/height.
  useLayoutEffect(() => {
    const el = rootRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect
      if (box) setSize({ w: Math.round(box.width), h: Math.round(box.height) })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const terminal = run ? isRunTerminal(run) : false
  const live = !!run && !terminal

  // Tick the header clock once a second while live; a terminal run freezes (elapsedMs pins to the last
  // event), so we stop the interval and stop paying for renders once the run ends.
  useEffect(() => {
    if (!live) return
    const id = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [live])

  // Responsive geometry (§10.12). openByDefault drives the Inspector; the user may override it for the
  // current width. stageWidth is what the Stage actually gets — viewport minus the open Inspector and
  // any Detail column — and the Step Track clamps against that.
  const openByDefault = size.w > INSPECTOR_AUTOCLOSE_MAX_WIDTH
  const inspectorOpen = userInspector ?? openByDefault
  const detailColumn = size.w >= DETAIL_COLUMN_MIN_WIDTH
  const stageWidth = size.w - (inspectorOpen ? INSPECTOR_PX : 0) - (detailColumn ? DETAIL_COLUMN_PX : 0)
  const layout = useMemo(
    () => missionLayout(size.w, size.h, live, stageWidth),
    [size.w, size.h, live, stageWidth],
  )

  // The Rail lives in the host shell; tell it when the responsive collapse state flips (§10.2).
  const onRailCollapsedChange = props.onRailCollapsedChange
  const railCollapsed = layout.railCollapsed
  useEffect(() => {
    onRailCollapsedChange?.(railCollapsed)
  }, [onRailCollapsedChange, railCollapsed])

  const paused = run ? isSteerPaused(run.status) : false
  const custody = run?.custody ?? 'off'
  const hasCustody = custody === 'user'
  const { onPause, onResume, onStop, onHandBack } = props

  // Global keyboard map (§10.13). Bubbles up from anywhere inside the shell that has focus. We act on
  // the four screen-level actions; the step/action/jump/follow keys belong to the focused surface
  // (Step Track, Scrubber), so we leave them to bubble rather than swallow them here.
  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    const focused = typeof document !== 'undefined' ? document.activeElement : null
    const inInput = isEditingTarget(e.target) || isEditingTarget(focused)
    const stageFocused = stageRef.current !== null && focused === stageRef.current
    const action = missionHotkey({
      key: logicalKey(e), mod: e.ctrlKey || e.metaKey, shift: e.shiftKey, inInput, stageFocused, hasCustody,
    })
    if (!action) return
    switch (action) {
      case 'pause-resume':
        e.preventDefault()
        if (paused) onResume?.()
        else onPause?.()
        break
      case 'stop':
        e.preventDefault()
        onStop?.()
        break
      case 'hand-back':
        e.preventDefault()
        onHandBack?.()
        break
      case 'focus-steer':
        e.preventDefault()
        steerWrapRef.current?.querySelector('textarea')?.focus()
        break
      default:
        break
    }
  }, [paused, hasCustody, onPause, onResume, onStop, onHandBack])

  if (!run) return null

  const p = props
  const coreState = runCoreState(run)
  const progress = runProgress(store, run)
  const statusLine = runStatusLine(store, run, nowMs, p.modelLabel ?? '')
  const title = p.objective?.trim()
  const bottom = bottomSurface(run)
  const showScrubber = scrubberVisible(run)
  const stage = stageKind(run)
  const hasApproval = !!activeApproval(store, runId)
  const stepAnnounce = stepChangeAnnouncement(store, run)
  const approvalAnnounce = approvalNeededAnnouncement(hasApproval)
  const pauseLabel = pauseToggleLabel(paused)

  // exactOptionalPropertyTypes: forward each optional callback only when present (never `undefined`).
  const steerProps = {
    store, runId, autoFocus: true,
    ...(p.contextCandidates ? { contextCandidates: p.contextCandidates } : {}),
    ...(p.onSteer ? { onSteer: p.onSteer } : {}),
    ...(p.onPause ? { onPause: p.onPause } : {}),
    ...(p.onResume ? { onResume: p.onResume } : {}),
    ...(p.onStop ? { onStop: p.onStop } : {}),
    ...(p.onTakeOver ? { onTakeOver: p.onTakeOver } : {}),
    ...(p.onAttach ? { onAttach: p.onAttach } : {}),
  }
  const approvalProps = {
    ...(p.onApprove ? { onApprove: p.onApprove } : {}),
    ...(p.onDeny ? { onDeny: p.onDeny } : {}),
  }
  const nowProps = {
    store, runId, ...approvalProps,
    ...(p.modelLabel ? { modelLabel: p.modelLabel } : {}),
    ...(p.profileLabel ? { profileLabel: p.profileLabel } : {}),
  }
  const scrubberProps = {
    store, runId,
    ...(p.onScrub ? { onScrub: p.onScrub } : {}),
    ...(p.thumbnailSrc ? { thumbnailSrc: p.thumbnailSrc } : {}),
  }
  const summaryProps = {
    store, runId,
    ...(p.onFilter ? { onFilter: p.onFilter } : {}),
    ...(p.onSummaryAction ? { onAction: p.onSummaryAction } : {}),
    ...(p.onOutputAction ? { onOutputAction: p.onOutputAction } : {}),
  }

  const cssVars = {
    '--ap-steptrack-w': `${layout.stepTrackPx}px`,
    '--ap-inspector-w': `${INSPECTOR_PX}px`,
    '--ap-detail-w': `${DETAIL_COLUMN_PX}px`,
    '--ap-scrubber-h': `${layout.scrubberH}px`,
    '--ap-header-h': `${layout.headerH}px`,
  } as React.CSSProperties & Record<string, string>

  const cls = `ap-mission${p.className ? ` ${p.className}` : ''}`
  return (
    <div
      ref={rootRef}
      className={cls}
      style={cssVars}
      onKeyDown={handleKeyDown}
      data-stage={stage}
      data-inspector={inspectorOpen ? 'open' : 'closed'}
      data-detail={detailColumn ? 'true' : 'false'}
      data-terminal={terminal ? 'true' : 'false'}
    >
      {/* Run Header (§10.2): shared Core, objective + status line, custody glyph + Pause / Stop / more. */}
      <header className="ap-mission-header" role="banner">
        <Core state={coreState} progress={progress} custody={custody === 'agent'} size="m" />
        <div className="ap-mission-obj">
          {title ? <h1 className="ap-mission-title t-title-m" title={title}>{title}</h1> : null}
          <p className="ap-mission-status t-body-s">{statusLine}</p>
        </div>
        <div className="ap-mission-header-actions">
          {custody === 'agent'
            ? <CustodyGlyph state={custody} size={18} label="SXCLAW has the computer" />
            : null}
          <button
            type="button"
            className="ap-mission-btn ap-mission-btn-secondary"
            onClick={() => (paused ? onResume?.() : onPause?.())}
            disabled={terminal}
            aria-label={pauseLabel}
            title={pauseLabel}
          >
            {paused ? <Play size={16} absoluteStrokeWidth aria-hidden="true" /> : <Pause size={16} absoluteStrokeWidth aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="ap-mission-btn ap-mission-btn-stop"
            onClick={() => onStop?.()}
            disabled={terminal}
            aria-label="Stop run"
            title="Stop"
          >
            <Square size={16} absoluteStrokeWidth aria-hidden="true" />
          </button>
          <button
            type="button"
            className="ap-mission-btn ap-mission-btn-ghost"
            onClick={() => p.onOverflow?.()}
            aria-label="More actions"
          >
            <MoreHorizontal size={16} absoluteStrokeWidth aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="ap-mission-body">
        {/* The Stage: Step Track + Live Surface (+ Detail column), with the Steer Bar ↔ Completion
            Summary swap floating above the pinned Timeline Scrubber (§10.2 / §10.9 / §10.11). */}
        <div className="ap-mission-stage" ref={stageRef} tabIndex={-1} data-stage={stage}>
          <div className="ap-mission-panes">
            <StepTrack store={store} runId={runId} className="ap-mission-track" />
            <section className="ap-mission-live" aria-label="Live surface">
              {p.liveSurface ?? (
                <>
                  <header className="ap-mission-viewhead t-caps-xs">
                    {stage === 'ask' ? 'Answer' : 'Live view'}
                  </header>
                  <div className="ap-mission-live-body">
                    <p className="t-body-s ap-mission-empty-sub">
                      {stage === 'ask'
                        ? 'The answer streams here as SXCLAW responds.'
                        : 'The live view streams here as SXCLAW works.'}
                    </p>
                  </div>
                </>
              )}
            </section>
            {detailColumn ? (
              <aside className="ap-mission-detail" aria-label="Detail">
                {p.detailPanel ?? <EmptyPanel label="Detail" />}
              </aside>
            ) : null}
          </div>

          <div className="ap-mission-bottom">
            {bottom === 'completion' ? (
              <>
                <CompletionSummary {...summaryProps} className="ap-mission-summary" />
                {p.followUpComposer ? (
                  <div className="ap-mission-followup">{p.followUpComposer}</div>
                ) : null}
              </>
            ) : (
              <div className="ap-mission-steer" ref={steerWrapRef}>
                <SteerBar {...steerProps} />
              </div>
            )}
          </div>

          {showScrubber ? <Scrubber {...scrubberProps} className="ap-mission-scrubber" /> : null}
        </div>

        {inspectorOpen ? (
          <aside className="ap-mission-inspector" role="complementary" aria-label="Inspector">
            <div className="ap-mission-tabs-row">
              <div
                role="tablist"
                aria-label="Inspector"
                className="ap-mission-tabs"
                onKeyDown={(e) => {
                  const next = missionTabByKey(e.key, tab)
                  if (next === null) return
                  e.preventDefault()
                  setTab(next)
                }}
              >
                {MISSION_TABS.map((t) => {
                  const selected = tab === t.id
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      id={`ap-mtab-${t.id}`}
                      aria-selected={selected ? 'true' : 'false'}
                      aria-controls={`ap-mpanel-${t.id}`}
                      tabIndex={selected ? 0 : -1}
                      className="ap-mission-tab t-label-s"
                      data-selected={selected ? 'true' : 'false'}
                      onClick={() => setTab(t.id)}
                    >
                      {t.label}
                      {t.id === 'approvals' && hasApproval
                        ? <span className="ap-mission-tab-dot" aria-hidden="true" />
                        : null}
                    </button>
                  )
                })}
              </div>
              <button
                type="button"
                className="ap-mission-btn ap-mission-btn-ghost ap-mission-inspector-hide"
                onClick={() => setUserInspector(false)}
                aria-label="Hide inspector"
              >
                <MoreHorizontal size={16} absoluteStrokeWidth aria-hidden="true" />
              </button>
            </div>
            <div
              role="tabpanel"
              id={`ap-mpanel-${tab}`}
              aria-labelledby={`ap-mtab-${tab}`}
              tabIndex={0}
              className="ap-mission-panel"
            >
              {tab === 'now' ? <NowTab {...nowProps} /> : null}
              {tab === 'approvals' ? <ApprovalsTab {...{ store, runId, ...approvalProps }} /> : null}
              {tab === 'context' ? (p.contextPanel ?? <EmptyPanel label="Context" />) : null}
              {tab === 'messages' ? (p.messagesPanel ?? <EmptyPanel label="Messages" />) : null}
              {tab === 'log' ? (p.logPanel ?? <EmptyPanel label="Log" />) : null}
            </div>
          </aside>
        ) : (
          <button
            type="button"
            className="ap-mission-inspector-reopen t-caps-xs"
            onClick={() => setUserInspector(true)}
            aria-label="Show inspector"
          >
            Inspector
          </button>
        )}

      </div>

      {/* Live regions (§10.14): polite step changes, assertive approval-needed. */}
      <div className="visually-hidden" role="status" aria-live="polite">{stepAnnounce}</div>
      <div className="visually-hidden" role="alert" aria-live="assertive">{approvalAnnounce}</div>

    </div>
  )
}







