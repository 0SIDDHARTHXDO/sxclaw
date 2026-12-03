// Step Track (PRD §10.3 / §10.14). The vertical plan spine: one StepRow per plan step, a 1 px
// connecting line whose segment tones `completed` above settled steps, and auto-scroll that follows
// the active step until the user scrolls — then pauses for an 8 s grace (stepTrackModel.SCROLL_GRACE_MS)
// and offers a "Jump to live" chip. It is an ARIA tree (role=tree): Up/Down move between steps,
// Right/Left expand/collapse, Enter/Space toggle, Home/End jump ends, and "L" returns to the live step.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownToLine } from 'lucide-react'
import { StepRow } from './StepRow'
import { stepTrackKeyDecision } from './stepTrackModel'
import {
  aggregateActions, getRun, runSteps, SCROLL_GRACE_MS, segmentTone, stepActions,
  stepExpandedByDefault, type CheckpointState, type Id, type RunStore, type StepView,
} from '../runtime'

export interface StepTrackProps { store: RunStore; runId: Id; className?: string }

interface Row { view: StepView; checkpoint: CheckpointState | undefined; segment: 'completed' | 'default' }

export function StepTrack({ store, runId, className }: StepTrackProps): React.JSX.Element {
  const run = getRun(store, runId)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const graceTimer = useRef<number | undefined>(undefined)
  const [overrides, setOverrides] = useState<Record<Id, boolean>>({})
  const [following, setFollowing] = useState(true)
  const [focusedId, setFocusedId] = useState<Id | undefined>(undefined)

  const rows: Row[] = useMemo(() => {
    if (!run) return []
    const steps = runSteps(store, run)
    return steps.map((step, i) => {
      const actions = stepActions(store, step)
      const prev = i > 0 ? steps[i - 1] : undefined
      const checkpoint = step.checkpointId ? store.checkpoints[step.checkpointId] : undefined
      return { view: { step, actions, rows: aggregateActions(actions) }, checkpoint, segment: segmentTone(prev?.status) }
    })
  }, [store, run])

  const isExpanded = useCallback((row: Row): boolean => {
    const o = overrides[row.view.step.stepId]
    return o !== undefined ? o : stepExpandedByDefault(row.view.step.status)
  }, [overrides])

  const toggle = useCallback((stepId: Id): void => {
    setOverrides((o) => {
      const row = rows.find((r) => r.view.step.stepId === stepId)
      const cur = o[stepId] !== undefined ? o[stepId]! : (row ? stepExpandedByDefault(row.view.step.status) : false)
      return { ...o, [stepId]: !cur }
    })
  }, [rows])
  const activeId = run?.activeStepId

  // Scrolling pauses "follow live" for the 8 s grace, after which it resumes on its own.
  const pauseFollow = useCallback((): void => {
    setFollowing(false)
    if (graceTimer.current !== undefined) window.clearTimeout(graceTimer.current)
    graceTimer.current = window.setTimeout(() => setFollowing(true), SCROLL_GRACE_MS)
  }, [])
  useEffect(() => () => { if (graceTimer.current !== undefined) window.clearTimeout(graceTimer.current) }, [])

  const focusRow = useCallback((id: Id | undefined): void => {
    if (!id) return
    setFocusedId(id)
    const el = scrollRef.current?.querySelector(`[data-step-id="${id}"]`)
    if (el instanceof HTMLElement) el.focus()
  }, [])

  const jumpToLive = useCallback((): void => {
    if (graceTimer.current !== undefined) window.clearTimeout(graceTimer.current)
    setFollowing(true)
    focusRow(activeId)
  }, [activeId, focusRow])

  // Follow the active step into view while following (CSS owns smoothness / reduced motion).
  useEffect(() => {
    if (!following || !activeId) return
    const el = scrollRef.current?.querySelector(`[data-step-id="${activeId}"]`)
    if (el instanceof HTMLElement) el.scrollIntoView({ block: 'nearest' })
  }, [following, activeId, rows])

  const onKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>): void => {
    // Transport map lives in the pure model (stepTrackKeyDecision, §10.3); this owns the side effects.
    const ids = rows.map((r) => r.view.step.stepId)
    const curId = focusedId ?? ids[0]
    if (!curId) return
    const idx = Math.max(0, ids.indexOf(curId))
    const row = rows[idx]
    const d = stepTrackKeyDecision(e.key, ids, curId, row ? isExpanded(row) : false)
    if (!d) return
    e.preventDefault()
    switch (d.kind) {
      case 'focus': focusRow(d.id); break
      case 'toggle': toggle(d.id); break
      case 'live': jumpToLive(); break
      case 'none': break
    }
  }, [rows, focusedId, focusRow, toggle, isExpanded, jumpToLive])
  const tabId = focusedId ?? activeId ?? rows[0]?.view.step.stepId

  if (!run) return <div className={`ap-track ap-track--empty${className ? ` ${className}` : ''}`} aria-hidden="true" />
  return (
    <div className={`ap-track${className ? ` ${className}` : ''}`} data-following={following ? 'true' : 'false'}>
      <div
        ref={scrollRef}
        className="ap-track-scroll"
        role="tree"
        aria-label="Plan steps"
        aria-orientation="vertical"
        onKeyDown={onKeyDown}
        onWheel={pauseFollow}
        onTouchMove={pauseFollow}
      >
        {rows.map((row, i) => (
          <StepRow
            key={row.view.step.stepId}
            view={row.view}
            expanded={isExpanded(row)}
            onToggle={toggle}
            segment={row.segment}
            first={i === 0}
            tabIndex={row.view.step.stepId === tabId ? 0 : -1}
            {...(row.checkpoint ? { checkpoint: row.checkpoint } : {})}
          />
        ))}
      </div>
      {!following ? (
        <button type="button" className="ap-track-live t-label-s" onClick={jumpToLive}>
          <ArrowDownToLine size={13} absoluteStrokeWidth aria-hidden="true" />
          Jump to live
        </button>
      ) : null}
    </div>
  )
}
