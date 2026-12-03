// CommandCenter (PRD §9.1–§9.14, §13.5). The default screen: a one-line system readout, the
// command-variant Composer, and the five sections below it (Needs You / Running Now / Recent
// / Quick Starts / Readiness). This component owns the screen state the pure model derives —
// the §9.7 dim (Composer focused *and* has text), the §9.8 entry stagger, the §9.11 responsive
// layout (single column, or two columns at ≥1920 px), the §9.12 window-level keyboard map
// (focus / mode / model / add-context / Escape and the J/K row walk), the nowMs ticker Recent
// renders against, and the Ctrl+Enter background-launch toast. The Composer is driven through
// an imperative handle; all section data and side effects are supplied by the parent.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Composer, type CommandComposerHandle, type ComposerLaunch } from './Composer'
import { CommandSection } from './CommandSection'
import { SystemReadout } from './SystemReadout'
import { NeedsYouRow } from './NeedsYouRow'
import { RunningRow } from './RunningRow'
import { RecentRow } from './RecentRow'
import { QuickStartRow } from './QuickStartRow'
import { ReadinessRow } from './ReadinessRow'
import type { ContextWorkspace } from './ContextRow'
import type { Model } from './modelSelectorModel'
import type { Estimate } from './estimateModel'
import type { AgentProfile, ContextItem, HowSettings, MentionCandidate } from './composerModel'
import {
  backgroundLaunchToast, commandKeyIntent, commandLayout, limitRows, NEEDS_YOU_VISIBLE,
  recentEmptyLine, recentRowLimit, sectionDimmed, sectionStaggerDelay, systemReadoutSegments,
  visibleSections, visibleSectionColumns,
  type NeedsYouItem, type QuickStartItem, type ReadinessItem, type ReadoutInput,
  type ReadoutSegmentKind, type RecentItem, type RunningItem, type SectionCounts, type SectionId,
} from './sectionsModel'

// Stable empty defaults so the counts memo below doesn't churn on every render.
const NO_NEEDS: readonly NeedsYouItem[] = []
const NO_RUNNING: readonly RunningItem[] = []
const NO_RECENT: readonly RecentItem[] = []
const NO_QUICK: readonly QuickStartItem[] = []
const NO_READINESS: readonly ReadinessItem[] = []
const NO_STRINGS: readonly string[] = []
const QUICK_START_MAX = 6 // §9.6 "Up to 6"
const TOAST_MS = 4200 // background-launch toast auto-dismiss (§9.8)
export interface CommandCenterProps {
  /** System readout inputs (§9.2): workspace · residency · computer [· runs]. */
  readout: ReadoutInput
  /** Composer identity + config (§13.5). */
  workspaceId: string
  workspace: ContextWorkspace
  models: Model[]
  agents: AgentProfile[]
  contextCandidates?: readonly MentionCandidate[]
  skillCandidates?: readonly MentionCandidate[]
  initialIntent?: string
  initialContext?: readonly ContextItem[]
  initialHow?: HowSettings
  estimate?: Estimate | null
  estimating?: boolean
  blocked?: boolean
  launching?: boolean
  launchFailed?: boolean
  launchFailedReason?: string
  mac?: boolean
  workspaceDefaultModelId?: string
  acknowledgedAutopilotWorkspaces?: readonly string[]
  maxVisibleContext?: number
  /** Section data (§9.6). Recent is always shown (empty state when none). */
  needsYou?: readonly NeedsYouItem[]
  running?: readonly RunningItem[]
  recent?: readonly RecentItem[]
  quickStarts?: readonly QuickStartItem[]
  readiness?: readonly ReadinessItem[]
  /** Viewing across workspaces marks each row with its owning-workspace dot (§9.6). */
  crossWorkspace?: boolean
  /** The task database could not be read — Recent shows the §9.10 error panel. */
  recentError?: boolean
  /** Launch (§13.5). When via==='background' the Command Center also raises the toast. */
  onLaunch: (launch: ComposerLaunch) => void
  onIntentChange?: (value: string) => void
  onContextChange?: (items: ContextItem[]) => void
  onHowChange?: (how: HowSettings) => void
  onAddContext?: () => void
  onShowOverflowContext?: () => void
  onDropFiles?: (files: FileList) => void
  recallValue?: () => string | null
  onAcknowledgeAutopilot?: (workspaceId: string) => void
  onRetry?: () => void
  onConnectModel?: () => void
  onOpenAgentPicker?: () => void
  onReadoutSegment?: (kind: ReadoutSegmentKind, anchor: HTMLElement) => void
  onNeedsYouReview?: (item: NeedsYouItem) => void
  onNeedsYouApprove?: (item: NeedsYouItem) => void
  onShowAllNeedsYou?: () => void
  onRunOpen?: (item: RunningItem) => void
  onRunPause?: (item: RunningItem) => void
  onRunStop?: (item: RunningItem) => void
  onRecentOpen?: (item: RecentItem) => void
  onRecentRerun?: (item: RecentItem) => void
  onRecentOpenOutputs?: (item: RecentItem) => void
  onRecentMore?: (item: RecentItem, anchor: HTMLElement) => void
  onViewAllRecent?: () => void
  onRetryRecent?: () => void
  onQuickStartChoose?: (item: QuickStartItem) => void
  onReadinessAction?: (item: ReadinessItem) => void
  className?: string
/* @APPEND-CC-PROPS-CB */
}
export function CommandCenter(props: CommandCenterProps): React.JSX.Element {
  const {
    readout, workspaceId, workspace, models, agents, contextCandidates, skillCandidates,
    initialIntent = '', initialContext, initialHow, estimate = null, estimating = false,
    blocked = false, launching = false, launchFailed = false, launchFailedReason, mac = false,
    workspaceDefaultModelId, acknowledgedAutopilotWorkspaces = NO_STRINGS, maxVisibleContext = 0,
    needsYou = NO_NEEDS, running = NO_RUNNING, recent = NO_RECENT, quickStarts = NO_QUICK,
    readiness = NO_READINESS, crossWorkspace = false, recentError = false,
    onLaunch, onIntentChange, onContextChange, onHowChange, onAddContext, onShowOverflowContext,
    onDropFiles, recallValue, onAcknowledgeAutopilot, onRetry, onConnectModel, onOpenAgentPicker,
    onReadoutSegment, onNeedsYouReview, onNeedsYouApprove, onShowAllNeedsYou, onRunOpen, onRunPause,
    onRunStop, onRecentOpen, onRecentRerun, onRecentOpenOutputs, onRecentMore, onViewAllRecent,
    onRetryRecent, onQuickStartChoose, onReadinessAction, className,
  } = props

  const rootRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<CommandComposerHandle>(null)
  const [composerFocused, setComposerFocused] = useState(false)
  const [composerHasText, setComposerHasText] = useState(initialIntent.trim().length > 0)
  const [toast, setToast] = useState<string | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())
  // Stage size drives the §9.11 layout switch and Recent's row cap; seeded to the reference size.
  const [stage, setStage] = useState<{ width: number; height: number }>({ width: 1440, height: 900 })

  const counts: SectionCounts = useMemo(
    () => ({
      needsYou: needsYou.length,
      running: running.length,
      recent: recent.length,
      quickStarts: quickStarts.length,
      readiness: readiness.length,
    }),
    [needsYou, running, recent, quickStarts, readiness],
  )
  const orderedVisible = useMemo(() => visibleSections(counts), [counts])
  const columns = useMemo(() => visibleSectionColumns(counts), [counts])
  const segments = useMemo(() => systemReadoutSegments(readout), [readout])

  const layout = commandLayout(stage.width)
  const compact = layout === 'narrow'
  const recentLimit = recentRowLimit(stage.height)
  const dimActive = composerFocused && composerHasText // §9.7: focused AND has text
  // Measure the Stage so the layout follows the window, not a fixed breakpoint (§9.11).
  useLayoutEffect(() => {
    const el = rootRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect
      if (box) setStage({ width: box.width, height: box.height })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Recent renders relative times against this clock; a coarse 30 s tick keeps them fresh (§9.6).
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30_000)
    return () => clearInterval(id)
  }, [])

  // Auto-dismiss the background-launch toast (§9.8).
  useEffect(() => {
    if (toast === null) return
    const id = setTimeout(() => setToast(null), TOAST_MS)
    return () => clearTimeout(id)
  }, [toast])

  // J/K walk the flat row order (§9.12), stepping in from wherever focus is, wrapping at the ends.
  const moveRowFocus = useCallback((delta: 1 | -1): void => {
    const root = rootRef.current
    if (!root) return
    const rows = Array.from(
      root.querySelectorAll<HTMLElement>('.ap-nrow,.ap-rrow,.ap-crow,.ap-qrow,.ap-krow'),
    )
    if (rows.length === 0) return
    const idx = rows.findIndex((r) => r === document.activeElement)
    const start = idx === -1 ? (delta > 0 ? -1 : 0) : idx
    rows[(start + delta + rows.length) % rows.length]?.focus()
  }, [])
  // §9.12 window-level keyboard map. The Composer's picker branches stopPropagation, so its
  // own navigation keys never reach here; everything else is global to the screen.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const intent = commandKeyIntent(e, composerFocused)
      if (!intent) return
      switch (intent.kind) {
        case 'focus-composer':
          e.preventDefault()
          composerRef.current?.focus()
          break
        case 'set-mode':
          e.preventDefault()
          composerRef.current?.setMode(intent.mode)
          break
        case 'open-model':
          e.preventDefault()
          composerRef.current?.openModel()
          break
        case 'add-context':
          e.preventDefault()
          composerRef.current?.addContext()
          break
        case 'rows-move':
          e.preventDefault()
          moveRowFocus(intent.delta)
          break
        case 'escape':
          // Close picker (handled upstream) → clear row selection → blur the Composer.
          if (composerFocused) composerRef.current?.blur()
          else {
            const el = document.activeElement
            if (el instanceof HTMLElement && rootRef.current?.contains(el)) el.blur()
          }
          break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [composerFocused, moveRowFocus])

  const handleFocusChange = useCallback((f: boolean): void => setComposerFocused(f), [])
  const handleIntentChange = useCallback(
    (v: string): void => {
      setComposerHasText(v.trim().length > 0)
      onIntentChange?.(v)
    },
    [onIntentChange],
  )
  const handleLaunch = useCallback(
    (launch: ComposerLaunch): void => {
      if (launch.via === 'background') setToast(backgroundLaunchToast(launch.intent))
      onLaunch(launch)
    },
    [onLaunch],
  )
  // A Quick Start fills the Composer and focuses it (§9.6); the parent may also react.
  const handleQuickStart = useCallback(
    (item: QuickStartItem): void => {
      composerRef.current?.setIntent(item.phrase)
      onQuickStartChoose?.(item)
    },
    [onQuickStartChoose],
  )
  // One section, built from its data with the right dim/stagger. Callers only pass visible ids.
  function sectionNode(id: SectionId): React.JSX.Element {
    const dimmed = sectionDimmed(id, dimActive)
    const delay = sectionStaggerDelay(orderedVisible.indexOf(id))
    switch (id) {
      case 'needs-you': {
        const rows = limitRows(needsYou, NEEDS_YOU_VISIBLE)
        return (
          <CommandSection
            key={id}
            id={id}
            staggerDelayMs={delay}
            live="assertive"
            {...(rows.overflowLabel
              ? { footerAction: { label: rows.overflowLabel, onClick: () => onShowAllNeedsYou?.() } }
              : {})}
          >
            {rows.visible.map((it) => (
              <NeedsYouRow
                key={it.id}
                item={it}
                showWorkspaceDot={crossWorkspace}
                onReview={(i) => onNeedsYouReview?.(i)}
                onApprove={(i) => onNeedsYouApprove?.(i)}
              />
            ))}
          </CommandSection>
        )
      }
      case 'running':
        return (
          <CommandSection key={id} id={id} dimmed={dimmed} staggerDelayMs={delay}>
            {running.map((it) => (
              <RunningRow
                key={it.id}
                item={it}
                onOpen={(i) => onRunOpen?.(i)}
                onPause={(i) => onRunPause?.(i)}
                onStop={(i) => onRunStop?.(i)}
              />
            ))}
          </CommandSection>
        )
      case 'recent':
        return (
          <CommandSection
            key={id}
            id={id}
            dimmed={dimmed}
            staggerDelayMs={delay}
            {...(recent.length > 0 && !recentError
              ? { headerAction: { label: 'View all', onClick: () => onViewAllRecent?.() } }
              : {})}
          >
            {recentError ? (
              <div className="ap-command-recent-error" role="alert">
                <span className="ap-command-recent-error-text">
                  Couldn&rsquo;t load recent tasks &mdash; the task database is locked by another process.
                </span>
                <button
                  type="button"
                  className="ap-row-btn ap-row-btn--secondary"
                  onClick={() => onRetryRecent?.()}
                >
                  Retry
                </button>
              </div>
            ) : recent.length === 0 ? (
              <div className="ap-command-empty">
                <span className="ap-command-empty-line">{recentEmptyLine(readout.workspaceName)}</span>
                <span className="ap-command-empty-hint t-mono-xs">Ctrl+N to start one</span>
              </div>
            ) : (
              limitRows(recent, recentLimit).visible.map((it) => (
                <RecentRow
                  key={it.id}
                  item={it}
                  nowMs={nowMs}
                  showWorkspaceDot={crossWorkspace}
                  onOpen={(i) => onRecentOpen?.(i)}
                  onRerun={(i) => onRecentRerun?.(i)}
                  onOpenOutputs={(i) => onRecentOpenOutputs?.(i)}
                  onMore={(i, a) => onRecentMore?.(i, a)}
                />
              ))
            )}
          </CommandSection>
        )
      case 'quick-starts':
        return (
          <CommandSection key={id} id={id} dimmed={dimmed} staggerDelayMs={delay}>
            {limitRows(quickStarts, QUICK_START_MAX).visible.map((it) => (
              <QuickStartRow key={it.id} item={it} onChoose={handleQuickStart} />
            ))}
          </CommandSection>
        )
      case 'readiness':
        return (
          <CommandSection key={id} id={id} dimmed={dimmed} staggerDelayMs={delay}>
            {readiness.map((it) => (
              <ReadinessRow key={it.id} item={it} onAction={(i) => onReadinessAction?.(i)} />
            ))}
          </CommandSection>
        )
    }
  }
  const composerNode = (
    <Composer
      ref={composerRef}
      variant="command"
      workspaceId={workspaceId}
      workspace={workspace}
      models={models}
      agents={agents}
      initialValue={initialIntent}
      estimate={estimate}
      estimating={estimating}
      blocked={blocked}
      launching={launching}
      launchFailed={launchFailed}
      mac={mac}
      compactMode={compact}
      maxVisibleContext={maxVisibleContext}
      acknowledgedAutopilotWorkspaces={acknowledgedAutopilotWorkspaces}
      onLaunch={handleLaunch}
      onIntentChange={handleIntentChange}
      onFocusChange={handleFocusChange}
      onContextChange={(items) => onContextChange?.(items)}
      onHowChange={(h) => onHowChange?.(h)}
      onAddContext={() => onAddContext?.()}
      onShowOverflowContext={() => onShowOverflowContext?.()}
      onDropFiles={(f) => onDropFiles?.(f)}
      recallValue={() => recallValue?.() ?? null}
      onAcknowledgeAutopilot={(w) => onAcknowledgeAutopilot?.(w)}
      onRetry={() => onRetry?.()}
      onConnectModel={() => onConnectModel?.()}
      onOpenAgentPicker={() => onOpenAgentPicker?.()}
      {...(launchFailedReason !== undefined ? { launchFailedReason } : {})}
      {...(workspaceDefaultModelId !== undefined ? { workspaceDefaultModelId } : {})}
      {...(initialContext !== undefined ? { initialContext } : {})}
      {...(initialHow !== undefined ? { initialHow } : {})}
      {...(contextCandidates !== undefined ? { contextCandidates } : {})}
      {...(skillCandidates !== undefined ? { skillCandidates } : {})}
    />
  )
  return (
    <div ref={rootRef} className={`ap-command${className ? ` ${className}` : ''}`} data-layout={layout}>
      <div className="ap-command-inner">
        <div className="ap-command-readout">
          <SystemReadout segments={segments} onSegment={(k, a) => onReadoutSegment?.(k, a)} />
        </div>
        <div className="ap-command-composer">{composerNode}</div>
        <div className="ap-command-sections" data-layout={layout}>
          {layout === 'two-column' ? (
            <>
              <div className="ap-command-col ap-command-col--left">{columns.left.map(sectionNode)}</div>
              <div className="ap-command-col ap-command-col--right">{columns.right.map(sectionNode)}</div>
            </>
          ) : (
            orderedVisible.map(sectionNode)
          )}
        </div>
      </div>
      {toast !== null ? (
        <div className="ap-command-toast" role="status" aria-live="polite">
          {toast}
        </div>
      ) : null}
    </div>
  )
}
