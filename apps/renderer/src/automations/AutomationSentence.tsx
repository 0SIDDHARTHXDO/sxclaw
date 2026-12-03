// Automation Sentence editor (PRD §11.8): the three stacked blocks that mirror the Composer —
// WHEN (the trigger + "Next 3 runs"), DO (a compact task template: intent, context chips, mode,
// agent, model), and THEN (delivery + guardrails: autopilot confirm, unattended timeout, missed
// runs). Each block is a surface.raised / radius.l frame; a 1 px line runs through 8 px node dots
// joining them (echoes the Step Track). Fully controlled — the draft and one onChange come from
// the detail. Enabling the automation lights the connector (see automations.css §11.8 point 7).
import { useState } from 'react'
import { Folder, Plus, AlertTriangle } from 'lucide-react'
import { TextField } from '../primitives/TextField'
import { Select } from '../primitives/Select'
import { Toggle } from '../primitives/Toggle'
import { Chip, ChipGroup } from '../primitives/Chip'
import { IconButton } from '../primitives/IconButton'
import { type Mode, MODE_ORDER } from '../command/modeModel'
import {
  type Automation, type AutomationFieldErrors, type Trigger, type TriggerKind, type Cadence,
  type ScheduleSpec, type FolderSpec, type AppEventSpec, type TaskTemplate, type DeliverySpec,
  type TimeoutPolicy, type TimeoutMinutes, type TimeoutAction,
  TRIGGER_ORDER, TRIGGER_LABEL, CADENCE_ORDER, CADENCE_LABEL, WEEKDAY_LABEL,
  TIMEOUT_ORDER, TIMEOUT_LABEL, TIMEOUT_ACTION_LABEL, NEXT_RUNS_COUNT,
  nextRuns, absoluteTimeLabel, modeChipLabel,
} from './automationsModel'

export interface AutomationSentenceRef { id: string; name: string }
export interface AutomationSentenceProps {
  automation: Automation
  now: number
  errors: AutomationFieldErrors
  agents?: readonly AutomationSentenceRef[]
  models?: readonly AutomationSentenceRef[]
  onChange: (patch: Partial<Automation>) => void
}

const pick = (v: string | string[]): string => (Array.isArray(v) ? v[0] ?? '' : v)
const err = (s?: string): { error?: string } => (s ? { error: s } : {})
const clampDom = (v: string): number => { const n = Number.parseInt(v, 10); return Number.isNaN(n) ? 1 : Math.max(1, Math.min(28, n)) }

function Block(props: { kicker: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="ap-auto-block">
      <span className="ap-auto-node" aria-hidden />
      <div className="ap-auto-block-frame">
        <h4 className="ap-auto-block-kicker t-mono-xs">{props.kicker}</h4>
        <div className="ap-auto-block-body">{props.children}</div>
      </div>
    </div>
  )
}
export function AutomationSentence(props: AutomationSentenceProps): React.JSX.Element {
  const { automation: a, now, errors, agents = [], models = [], onChange } = props
  const s = a.trigger.schedule
  const [draft, setDraft] = useState('')

  const setTrigger = (patch: Partial<Trigger>): void => onChange({ trigger: { ...a.trigger, ...patch } })
  const setSchedule = (patch: Partial<ScheduleSpec>): void => setTrigger({ schedule: { ...s, ...patch } })
  const setFolder = (patch: Partial<FolderSpec>): void => setTrigger({ folder: { ...a.trigger.folder, ...patch } })
  const setAppEvent = (patch: Partial<AppEventSpec>): void => setTrigger({ appEvent: { ...a.trigger.appEvent, ...patch } })
  const setTask = (patch: Partial<TaskTemplate>): void => onChange({ task: { ...a.task, ...patch } })
  const setDelivery = (patch: Partial<DeliverySpec>): void => onChange({ delivery: { ...a.delivery, ...patch } })
  const patchTimeout = (patch: Partial<TimeoutPolicy>): void => onChange({ timeout: { ...a.timeout, ...patch } })

  const commitDraft = (): void => {
    const v = draft.trim()
    if (v.length === 0 || a.task.contextChips.includes(v)) { setDraft(''); return }
    setTask({ contextChips: [...a.task.contextChips, v] })
    setDraft('')
  }
  const onDraftKey = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter') { e.preventDefault(); commitDraft() }
  }
  const removeChip = (c: string): void => setTask({ contextChips: a.task.contextChips.filter((x) => x !== c) })

  const upcoming = a.trigger.kind === 'schedule' ? nextRuns(a.trigger, now, NEXT_RUNS_COUNT) : []
  const agentOptions = [{ value: '', label: 'Default agent' }, ...agents.map((g) => ({ value: g.id, label: g.name }))]
  const modelOptions = [{ value: '', label: 'Workspace default' }, ...models.map((m) => ({ value: m.id, label: m.name }))]
  // @APPEND-SENTENCE-BODIES
  const whenBody = (
    <>
      <Select label="Trigger" value={a.trigger.kind}
        options={TRIGGER_ORDER.map((k) => ({ value: k, label: TRIGGER_LABEL[k] }))}
        onChange={(v) => setTrigger({ kind: pick(v) as TriggerKind })} />
      {a.trigger.kind === 'schedule' ? (
        <>
          <div className="ap-auto-grid-2">
            <Select label="How often" value={s.cadence}
              options={CADENCE_ORDER.map((c) => ({ value: c, label: CADENCE_LABEL[c] }))}
              onChange={(v) => setSchedule({ cadence: pick(v) as Cadence })} />
            {s.cadence !== 'hourly' ? (
              <TextField label="At" value={s.time} placeholder="09:00"
                onChange={(v) => setSchedule({ time: v })} {...err(errors.time)} />
            ) : <span />}
          </div>
          {s.cadence === 'weekly' ? (
            <Select label="On" value={String(s.weekday)}
              options={WEEKDAY_LABEL.map((lbl, i) => ({ value: String(i), label: lbl }))}
              onChange={(v) => setSchedule({ weekday: Number(pick(v)) })} />
          ) : null}
          {s.cadence === 'monthly' ? (
            <TextField label="Day of month" variant="number" value={String(s.dayOfMonth)}
              onChange={(v) => setSchedule({ dayOfMonth: clampDom(v) })} />
          ) : null}
          <div className="ap-auto-nextruns">
            <span className="ap-auto-field-label t-label-m">Next {NEXT_RUNS_COUNT} runs</span>
            {upcoming.length === 0
              ? <span className="ap-auto-nextruns-item t-mono-xs">—</span>
              : upcoming.map((t) => <span key={t} className="ap-auto-nextruns-item t-mono-xs">{absoluteTimeLabel(t)}</span>)}
          </div>
        </>
      ) : null}
      {a.trigger.kind === 'folder' ? (
        <>
          <TextField label="Watch folder" value={a.trigger.folder.folder} placeholder="~/Downloads"
            onChange={(v) => setFolder({ folder: v })} {...err(errors.folder)} />
          <TextField label="File pattern" value={a.trigger.folder.pattern} placeholder="*.pdf"
            onChange={(v) => setFolder({ pattern: v })} {...err(errors.pattern)} />
        </>
      ) : null}
      {a.trigger.kind === 'app-event' ? (
        <TextField label="When this happens" value={a.trigger.appEvent.description}
          placeholder="an email from accounting@ arrives"
          onChange={(v) => setAppEvent({ description: v })} {...err(errors.appEvent)} />
      ) : null}
      {a.trigger.kind === 'at-login' ? <p className="ap-auto-hint t-body-s">Runs each time you sign in.</p> : null}
      {a.trigger.kind === 'manual' ? <p className="ap-auto-hint t-body-s">Runs only when you start it by hand.</p> : null}
    </>
  )
  const doBody = (
    <>
      <TextField variant="multiline" rows={3} label="Do this" value={a.task.intent}
        placeholder="Summarise new reports and save the summary to Drafts"
        onChange={(v) => setTask({ intent: v })} {...err(errors.intent)} />
      <div className="ap-auto-field">
        <span className="ap-auto-field-label t-label-m">Context</span>
        <ChipGroup className="ap-auto-chips">
          {a.task.contextChips.map((c) => (
            <Chip key={c} variant="context" label={c} glyph={<Folder size={12} aria-hidden />} onRemove={() => removeChip(c)} />
          ))}
          <span className="ap-auto-chip-add">
            <input className="ap-auto-chip-input t-body-s" value={draft} placeholder="Add context…"
              aria-label="Add context" onChange={(e) => setDraft(e.target.value)} onKeyDown={onDraftKey} />
            <IconButton label="Add context" icon={<Plus size={12} aria-hidden />} variant="subtle" size="xs"
              disabled={draft.trim().length === 0} onClick={commitDraft} />
          </span>
        </ChipGroup>
      </div>
      <div className="ap-auto-grid-2">
        <Select label="Mode" value={a.task.mode}
          options={MODE_ORDER.map((m) => ({ value: m, label: modeChipLabel(m) }))}
          onChange={(v) => setTask({ mode: pick(v) as Mode })} />
        <Select label="Agent" value={a.task.agentId ?? ''} options={agentOptions}
          onChange={(v) => { const x = pick(v); setTask({ agentId: x === '' ? null : x }) }} />
      </div>
      <Select label="Model" value={a.task.modelId ?? ''} options={modelOptions}
        onChange={(v) => { const x = pick(v); setTask({ modelId: x === '' ? null : x }) }} />
    </>
  )
  const thenBody = (
    <>
      <Toggle label="Notify me when it runs" checked={a.delivery.notify} onChange={(c) => setDelivery({ notify: c })} />
      <div className="ap-auto-guardrail">
        <Toggle label="Save outputs to a folder" checked={a.delivery.saveToFolder !== null}
          onChange={(c) => setDelivery({ saveToFolder: c ? (a.delivery.saveToFolder ?? '') : null })} />
        {a.delivery.saveToFolder !== null ? (
          <TextField label="Output folder" value={a.delivery.saveToFolder} placeholder="~/SXCLAW/Drafts"
            onChange={(v) => setDelivery({ saveToFolder: v })} />
        ) : null}
      </div>
      <Toggle label="Send me a summary" checked={a.delivery.sendSummary} onChange={(c) => setDelivery({ sendSummary: c })} />
      <div className="ap-auto-guardrails">
        <div className="ap-auto-guardrail">
          <Toggle label="Run without asking (Autopilot)" checked={a.autopilot} onChange={(c) => onChange({ autopilot: c })} />
          {a.autopilot ? (
            <p className="ap-auto-autopilot-warn t-body-s">
              <AlertTriangle size={12} aria-hidden /> This automation acts without asking for approval each run. Review the task carefully.
            </p>
          ) : null}
        </div>
        <div className="ap-auto-grid-2">
          <Select label="If it needs you and you’re away"
            value={a.timeout.waitMinutes === null ? 'null' : String(a.timeout.waitMinutes)}
            options={TIMEOUT_ORDER.map((t) => { const key = t === null ? 'null' : String(t); return { value: key, label: TIMEOUT_LABEL[key] ?? '' } })}
            onChange={(v) => { const x = pick(v); patchTimeout({ waitMinutes: x === 'null' ? null : (Number(x) as TimeoutMinutes) }) }} />
          {a.timeout.waitMinutes !== null ? (
            <Select label="Then" value={a.timeout.onTimeout}
              options={(['skip', 'stop'] as TimeoutAction[]).map((x) => ({ value: x, label: TIMEOUT_ACTION_LABEL[x] }))}
              onChange={(v) => patchTimeout({ onTimeout: pick(v) as TimeoutAction })} />
          ) : <span />}
        </div>
        <Toggle label="Run once on next launch if a run was missed" checked={a.runOnMissed} onChange={(c) => onChange({ runOnMissed: c })} />
      </div>
    </>
  )
  return (
    <div className={`ap-auto-sentence${a.enabled ? ' is-enabled' : ''}`} aria-label="Automation sentence">
      <Block kicker="WHEN">{whenBody}</Block>
      <Block kicker="DO">{doBody}</Block>
      <Block kicker="THEN">{thenBody}</Block>
    </div>
  )
}
