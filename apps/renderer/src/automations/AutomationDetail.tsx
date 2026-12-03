// Automation detail (PRD §11.8): assembles the Automation Sentence (WHEN/DO/THEN) in a reading
// column with the run-history column. A header carries the trigger mark, an inline name field, a
// sub line, the autosave indicator, the enabled toggle, and Run now / Duplicate / Delete. The run
// history docks as a 360 px right column at ≥1280 px and folds below the sentence under that
// (§11.8 point 13). Fully controlled — the working automation, save state, width, and every
// handler come from the screen. Run now is also reachable via Ctrl+Enter on the screen.
import {
  Play, Copy, Trash2,
  CalendarClock, FolderSync, Webhook, LogIn, MousePointerClick, type LucideIcon,
} from 'lucide-react'
import { Button } from '../primitives/Button'
import { TextField } from '../primitives/TextField'
import { Toggle } from '../primitives/Toggle'
import { AutomationSentence, type AutomationSentenceRef } from './AutomationSentence'
import { AutomationRunHistory } from './AutomationRunHistory'
import {
  type Automation, type TriggerKind,
  TRIGGER_LABEL, modeChipLabel, automationFieldErrors, canRunNow, runHistoryDocksBeside,
} from './automationsModel'

export type SaveState = 'idle' | 'pending' | 'saved'
export function saveStateLabel(s: SaveState): string {
  return s === 'pending' ? 'Saving…' : s === 'saved' ? 'Saved' : ''
}

const TRIGGER_ICON: Record<TriggerKind, LucideIcon> = {
  schedule: CalendarClock, folder: FolderSync, 'app-event': Webhook,
  'at-login': LogIn, manual: MousePointerClick,
}

export interface AutomationDetailProps {
  automation: Automation
  now: number
  width: number
  saveState: SaveState
  agents?: readonly AutomationSentenceRef[]
  models?: readonly AutomationSentenceRef[]
  onChange: (patch: Partial<Automation>) => void
  onToggleEnabled?: () => void
  onRunNow?: () => void
  onDuplicate?: () => void
  onDelete?: () => void
}
export function AutomationDetail(props: AutomationDetailProps): React.JSX.Element {
  const {
    automation: a, now, width, saveState,
    agents = [], models = [], onChange,
    onToggleEnabled, onRunNow, onDuplicate, onDelete,
  } = props
  const Glyph = TRIGGER_ICON[a.trigger.kind]
  const errors = automationFieldErrors(a)
  const nameErr = errors.name ? { error: errors.name } : {}
  const docked = runHistoryDocksBeside(width)
  const saveLabel = saveStateLabel(saveState)
  const header = (
    <header className="ap-auto-detail-head">
      <div className="ap-auto-detail-id">
        <span className={`ap-auto-detail-mark is-${a.trigger.kind}`} aria-hidden><Glyph size={17} /></span>
        <div className="ap-auto-detail-titles">
          <TextField className="ap-auto-detail-name-input" value={a.name}
            placeholder="Name this automation" aria-label="Automation name"
            onChange={(v) => onChange({ name: v })} {...nameErr} />
          <span className="ap-auto-detail-sub t-mono-xs">
            {TRIGGER_LABEL[a.trigger.kind]} · {modeChipLabel(a.task.mode)}
          </span>
        </div>
      </div>
      <div className="ap-auto-detail-actions">
        {saveLabel ? <span className={`ap-auto-save t-mono-xs is-${saveState}`}>{saveLabel}</span> : null}
        <span className="ap-auto-detail-toggle">
          <Toggle checked={a.enabled} onChange={() => onToggleEnabled?.()}
            aria-label={a.enabled ? 'Disable automation' : 'Enable automation'} />
        </span>
        <Button variant="primary" size="s" leadingIcon={<Play size={13} aria-hidden />}
          disabled={!canRunNow(a)} onClick={onRunNow}>Run now</Button>
        {onDuplicate ? (
          <Button variant="ghost" size="s" leadingIcon={<Copy size={14} aria-hidden />}
            onClick={onDuplicate}>Duplicate</Button>
        ) : null}
        {onDelete ? (
          <Button variant="danger-ghost" size="s" leadingIcon={<Trash2 size={14} aria-hidden />}
            onClick={onDelete}>Delete</Button>
        ) : null}
      </div>
    </header>
  )
  const sentence = (
    <AutomationSentence automation={a} now={now} errors={errors} agents={agents} models={models} onChange={onChange} />
  )
  const history = <AutomationRunHistory runs={a.runs} now={now} />
  if (docked) {
    return (
      <div className="ap-auto-detail is-docked" aria-label="Automation detail">
        {header}
        <div className="ap-auto-detail-body">
          <div className="ap-auto-detail-scroll">{sentence}</div>
          <aside className="ap-auto-detail-history">{history}</aside>
        </div>
      </div>
    )
  }
  return (
    <div className="ap-auto-detail is-stacked" aria-label="Automation detail">
      {header}
      <div className="ap-auto-detail-scroll">
        {sentence}
        <div className="ap-auto-detail-history-below">{history}</div>
      </div>
    </div>
  )
}
