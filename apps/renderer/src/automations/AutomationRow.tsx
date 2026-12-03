// Automation list row (PRD §11.8): a 52 px two-line row — a trigger glyph, the name with an
// autopilot "Runs without asking" chip and a "Trigger unavailable" warning chip, the full
// automation sentence on line 2, then a meta cluster: the next-run time (mono, with an
// absolute-time tooltip), the last-result state glyph + relative time, the default-mode chip,
// and the enabled toggle. Presentational; the screen owns selection, open, and toggle state.
import {
  CalendarClock, FolderSync, Webhook, LogIn, MousePointerClick,
  CheckCircle2, XCircle, Loader, MinusCircle, type LucideIcon,
} from 'lucide-react'
import { Tooltip } from '../primitives/Tooltip'
import { Toggle } from '../primitives/Toggle'
import {
  type Automation, type TriggerKind, type RunResult,
  automationSentence, nextRunLabel, nextRunAbsoluteLabel, lastRun, relativeTimeLabel,
  modeChipLabel, automationRowAccessibleLabel, RESULT_WORD,
} from './automationsModel'

const TRIGGER_ICON: Record<TriggerKind, LucideIcon> = {
  schedule: CalendarClock, folder: FolderSync, 'app-event': Webhook,
  'at-login': LogIn, manual: MousePointerClick,
}
const RESULT_ICON: Record<RunResult, LucideIcon> = {
  ok: CheckCircle2, failed: XCircle, running: Loader, skipped: MinusCircle,
}

export interface AutomationRowProps {
  automation: Automation
  now: number
  selected?: boolean
  onSelect?: () => void
  onOpen?: () => void
  onToggleEnabled?: () => void
}
// @APPEND-AUTOROW
export function AutomationRow(props: AutomationRowProps): React.JSX.Element {
  const { automation: a, now, selected = false, onSelect, onOpen, onToggleEnabled } = props
  const Glyph = TRIGGER_ICON[a.trigger.kind]
  const last = lastRun(a)
  const LastGlyph = last ? RESULT_ICON[last.result] : null
  const nextLabel = nextRunLabel(a, now)
  const nextAbs = nextRunAbsoluteLabel(a, now)

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Enter') { e.preventDefault(); onOpen?.() }
  }
  // @APPEND-AUTOROW-NEXT
  const nextNode = (
    <span className="ap-auto-next t-mono-xs" data-disabled={!a.enabled || undefined}>{nextLabel}</span>
  )

  return (
    <div
      role="listitem"
      tabIndex={0}
      className={`ap-auto-row${selected ? ' is-selected' : ''}`}
      aria-label={automationRowAccessibleLabel(a, now)}
      onClick={onSelect}
      onDoubleClick={onOpen}
      onKeyDown={onKeyDown}
    >
      <span className="ap-auto-row-glyph" aria-hidden><Glyph size={16} /></span>
      {/* @APPEND-AUTOROW-BODY */}
      <span className="ap-auto-row-main">
        <span className="ap-auto-row-line1">
          <span className="ap-auto-row-name t-label-m">{a.name || 'Untitled automation'}</span>
          {a.autopilot ? (
            <span className="ap-auto-chip-autopilot t-mono-xs">
              <span className="ap-auto-autopilot-dot" aria-hidden />Runs without asking
            </span>
          ) : null}
          {!a.triggerAvailable ? (
            <span className="ap-auto-chip is-unavailable t-mono-xs">Trigger unavailable</span>
          ) : null}
        </span>
        <span className="ap-auto-row-line2 t-body-s">{automationSentence(a)}</span>
      </span>
      <span className="ap-auto-row-meta">
        {nextAbs ? <Tooltip label={`Next run ${nextAbs}`}>{nextNode}</Tooltip> : nextNode}
        <span
          className="ap-auto-last"
          title={last ? `${RESULT_WORD[last.result]}${last.reason ? ` — ${last.reason}` : ''}` : 'Never run'}
        >
          {LastGlyph ? (
            <span className={`ap-auto-last-glyph is-${last!.result}`} aria-hidden>
              <LastGlyph size={13} {...(last!.result === 'running' ? { className: 'ap-spin' } : {})} />
            </span>
          ) : null}
          <span className="ap-auto-last-text t-mono-xs">
            {last ? relativeTimeLabel(now, last.startedAt) : 'Never run'}
          </span>
        </span>
        <span className="ap-auto-mode-chip t-mono-xs">{modeChipLabel(a.task.mode)}</span>
        <span className="ap-auto-row-toggle" onClick={(e) => e.stopPropagation()}>
          <Toggle
            checked={a.enabled}
            onChange={() => onToggleEnabled?.()}
            aria-label={`${a.enabled ? 'Disable' : 'Enable'} ${a.name || 'this automation'}`}
          />
        </span>
      </span>
    </div>
  )
}
