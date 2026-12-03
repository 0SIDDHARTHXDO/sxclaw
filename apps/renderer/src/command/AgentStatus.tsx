// Agent Status (PRD §13.10). The Top Chrome status button (4.3 item 6): a 220×28 box
// holding the Core in the most urgent live run's state and one line of text — a state
// word in text.primary then detail in text.secondary, or a "2 running, 1 needs you"
// summary when several runs are live. Click opens the most urgent task; hovering for
// 400 ms opens the Runs popover listing every live run. Text changes roll (T25); the
// Core animates itself (6.8). All ranking/text lives in agentStatusModel — this is view.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Core, StateDot } from '../aperture'
import {
  agentStatusDisplay,
  agentStatusStateWord,
  liveRuns,
  mostUrgentRun,
  type AgentRun,
} from './agentStatusModel'

export interface AgentStatusProps {
  runs: AgentRun[]
  /** Opens a run's task (the box opens the most urgent; popover rows open their own). */
  onOpenRun?: (runId: string) => void
  /** Draw the Core's computer-custody ring (SXCLAW has computer custody). */
  custody?: boolean
  className?: string
}

const HOVER_OPEN_MS = 400

export function AgentStatus(props: AgentStatusProps): React.JSX.Element {
  const { runs, onOpenRun, custody = false, className } = props
  const display = agentStatusDisplay(runs)
  const live = liveRuns(runs)
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clearHover = useCallback((): void => {
    if (hoverTimer.current !== null) {
      clearTimeout(hoverTimer.current)
      hoverTimer.current = null
    }
  }, [])

  const openUrgent = useCallback((): void => {
    const urgent = mostUrgentRun(runs)
    if (urgent) onOpenRun?.(urgent.id)
  }, [runs, onOpenRun])

  // Hover intent: open the Runs popover after 400 ms; keep it open while the pointer is
  // anywhere in the root (button or popover), close on leave.
  const onEnter = useCallback((): void => {
    if (live.length === 0) return
    clearHover()
    hoverTimer.current = setTimeout(() => setOpen(true), HOVER_OPEN_MS)
  }, [live.length, clearHover])
  const onLeave = useCallback((): void => {
    clearHover()
    setOpen(false)
  }, [clearHover])

  useEffect(() => clearHover, [clearHover])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  const textKey = display.summary ?? `${display.word}|${display.detail ?? ''}`

  return (
    <div
      ref={rootRef}
      className={`ap-agentstatus${className ? ` ${className}` : ''}`}
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
    >
      <button
        type="button"
        className="ap-agentstatus-box"
        aria-label={display.ariaLabel}
        aria-haspopup={live.length > 0 ? 'menu' : undefined}
        aria-expanded={live.length > 0 ? open : undefined}
        onClick={openUrgent}
      >
        <Core size="m" state={display.core} custody={custody} />
        <span className="ap-agentstatus-text">
          <span key={textKey} className="ap-agentstatus-roll">
            {display.summary ? (
              <span className="ap-agentstatus-summary">{display.summary}</span>
            ) : (
              <>
                <span className="ap-agentstatus-word">{display.word}</span>
                {display.detail ? <span className="ap-agentstatus-detail">{display.detail}</span> : null}
              </>
            )}
          </span>
        </span>
      </button>
      {open && live.length > 0 ? (
        <div role="menu" aria-label="Live runs" className="ap-agentstatus-runs">
          {live.map((r) => (
            <button
              key={r.id}
              type="button"
              role="menuitem"
              className="ap-agentstatus-run"
              onClick={() => onOpenRun?.(r.id)}
            >
              <StateDot state={r.state} size={8} />
              <span className="ap-agentstatus-run-title">{r.title}</span>
              <span className="ap-agentstatus-run-word">{agentStatusStateWord(r.state)}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
