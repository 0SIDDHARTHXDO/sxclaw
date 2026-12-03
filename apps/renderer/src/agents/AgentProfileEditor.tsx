// Agent Profile editor (PRD §11.7): the seven-section form — Identity, Instructions, Defaults,
// Capabilities, Behaviour, Outputs — beside a Test panel that docks as a 360 px column at ≥1440
// and folds into an Edit/Test tab pair below. Built-ins are read-only (fields disabled, a
// Duplicate-to-edit prompt); editable profiles auto-save 500 ms after a change with a Saved
// confirmation. Fully controlled: the working draft, save state, and every handler come from the
// screen. Invalid limits surface inline field errors (§11.7 point 12).
import { Copy, Trash2, AlertTriangle } from 'lucide-react'
import { Tabs } from '../primitives/Tabs'
import { TextField } from '../primitives/TextField'
import { Select } from '../primitives/Select'
import { Toggle } from '../primitives/Toggle'
import { Button } from '../primitives/Button'
import { AgentCapabilityTree } from './AgentCapabilityTree'
import { AgentTestPanel } from './AgentTestPanel'
import { type AgentRowModelRef } from './AgentRow'
import { MODE_ORDER } from '../command/modeModel'
import {
  type AgentProfile, type SaveState, type ComputerScope, type AskWhenUnsure,
  ASK_WHEN_ORDER, ASK_WHEN_LABEL, COMPUTER_SCOPE_ORDER, COMPUTER_SCOPE_LABEL,
  modeChipLabel, computerScopeLabel, profileFieldErrors, normaliseMark,
  tokenCountLabel, spendCapLabel, maxRunLabel, saveStateLabel, testPanelDocks,
  type CapabilityClass,
} from './agentsModel'

export interface AgentProfileEditorProps {
  profile: AgentProfile
  models: readonly AgentRowModelRef[]
  saveState: SaveState
  width: number
  runSignal?: number
  onChange: (patch: Partial<AgentProfile>) => void
  onToggleClass: (className: CapabilityClass) => void
  onToggleSkill: (skillId: string) => void
  onDuplicate?: () => void
  onDelete?: () => void
}

const pick = (v: string | string[]): string => (Array.isArray(v) ? v[0] ?? '' : v)
const toInt = (v: string): number => { const n = Number.parseInt(v, 10); return Number.isNaN(n) ? 0 : n }

function Section(props: { id: string; title: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <section className="ap-agent-section" aria-labelledby={`ag-sec-${props.id}`}>
      <h3 id={`ag-sec-${props.id}`} className="ap-agent-section-title t-label-m">{props.title}</h3>
      <div className="ap-agent-section-body">{props.children}</div>
    </section>
  )
}
export function AgentProfileEditor(props: AgentProfileEditorProps): React.JSX.Element {
  const { profile, models, saveState, width, runSignal = 0, onChange } = props
  const { onToggleClass, onToggleSkill, onDuplicate, onDelete } = props
  const readOnly = profile.builtIn
  const errors = profileFieldErrors(profile)
  const err = (s?: string): { error?: string } => (s ? { error: s } : {})

  // Model options: workspace default, the known models, and — if the saved model was removed —
  // a disabled "Model not available" row so the field still reflects the broken reference.
  const modelMissing = profile.modelId !== null && !models.some((m) => m.id === profile.modelId)
  const modelOptions = [
    { value: '', label: 'Workspace default' },
    ...models.map((m) => ({ value: m.id, label: m.name })),
    ...(modelMissing ? [{ value: profile.modelId as string, label: 'Model not available', disabled: true }] : []),
  ]

  const docked = testPanelDocks(width)

  const form = (
    <div className="ap-agent-form">
      {/* @APPEND-EDITOR-IDENTITY */}
      <Section id="identity" title="Identity">
        <div className="ap-agent-identity">
          <TextField label="Name" value={profile.name} placeholder="e.g. Inbox triage"
            readOnly={readOnly} disabled={readOnly} onChange={(v) => onChange({ name: v })}
            className="ap-agent-f-name" {...err(errors.name)} />
          <TextField label="Mark" value={profile.mark} placeholder="AB" size="s"
            readOnly={readOnly} disabled={readOnly} onChange={(v) => onChange({ mark: normaliseMark(v) })}
            className="ap-agent-f-mark" {...err(errors.mark)} />
        </div>
        <TextField label="Description" value={profile.description} placeholder="One line on what this agent is for"
          readOnly={readOnly} disabled={readOnly} onChange={(v) => onChange({ description: v })} />
      </Section>

      <Section id="instructions" title="Instructions">
        <TextField variant="markdown" rows={6} value={profile.instructions}
          placeholder="Describe how this agent should behave, in your own words. Markdown is supported."
          readOnly={readOnly} disabled={readOnly} onChange={(v) => onChange({ instructions: v })} />
        <p className="ap-agent-token-count t-mono-xs">{tokenCountLabel(profile.instructions)}</p>
      </Section>
      {/* @APPEND-EDITOR-DEFAULTS */}
      <Section id="defaults" title="Defaults">
        <div className="ap-agent-grid-2">
          <Select label="Default mode" value={profile.defaultMode} disabled={readOnly}
            options={MODE_ORDER.map((m) => ({ value: m, label: modeChipLabel(m) }))}
            onChange={(v) => onChange({ defaultMode: pick(v) as AgentProfile['defaultMode'] })} />
          <div className="ap-agent-model-field">
            <Select label="Model" value={profile.modelId ?? ''} disabled={readOnly}
              options={modelOptions}
              onChange={(v) => { const s = pick(v); onChange({ modelId: s === '' ? null : s }) }} />
            {modelMissing ? (
              <p className="ap-agent-model-warn t-mono-xs">
                <AlertTriangle size={11} aria-hidden /> The saved model was removed. Pick another.
              </p>
            ) : null}
          </div>
        </div>
        <Select label="Computer control" value={profile.computerScope} disabled={readOnly}
          options={COMPUTER_SCOPE_ORDER.map((s) => ({ value: s, label: COMPUTER_SCOPE_LABEL[s] }))}
          onChange={(v) => onChange({ computerScope: pick(v) as ComputerScope })} />
      </Section>
      {/* @APPEND-EDITOR-CAPS */}
      <Section id="capabilities" title="Capabilities">
        <p className="ap-agent-section-hint t-body-s">
          Choose the skill classes this agent may use. Expand a class to allow individual skills.
        </p>
        <AgentCapabilityTree profile={profile} disabled={readOnly}
          onToggleClass={onToggleClass} onToggleSkill={onToggleSkill} />
      </Section>

      <Section id="behaviour" title="Behaviour">
        <Select label="Ask when unsure" value={profile.askWhenUnsure} disabled={readOnly}
          options={ASK_WHEN_ORDER.map((a) => ({ value: a, label: ASK_WHEN_LABEL[a] }))}
          onChange={(v) => onChange({ askWhenUnsure: pick(v) as AskWhenUnsure })} />
        <div className="ap-agent-grid-2">
          <TextField label="Max steps" variant="number" value={String(profile.maxSteps)} disabled={readOnly}
            onChange={(v) => onChange({ maxSteps: toInt(v) })} {...err(errors.maxSteps)} />
          <TextField label="Max run" variant="number" value={String(profile.maxRunMinutes)} disabled={readOnly}
            helper={maxRunLabel(profile.maxRunMinutes)} onChange={(v) => onChange({ maxRunMinutes: toInt(v) })}
            {...err(errors.maxRunMinutes)} />
        </div>
        <div className="ap-agent-spend">
          <TextField label="Spend cap (USD)" variant="number" size="s"
            value={profile.spendCapUsd === null ? '' : String(profile.spendCapUsd)}
            placeholder="No cap" disabled={readOnly}
            helper={spendCapLabel(profile.spendCapUsd)}
            onChange={(v) => onChange({ spendCapUsd: v.trim() === '' ? null : toInt(v) })}
            {...err(errors.spendCap)} />
          <Toggle label="Always show plan first" checked={profile.alwaysShowPlan} disabled={readOnly}
            onChange={(c) => onChange({ alwaysShowPlan: c })} />
        </div>
      </Section>

      <Section id="outputs" title="Outputs">
        <TextField label="Output folder" value={profile.outputFolder}
          placeholder="e.g. ~/SXCLAW/Agent output" readOnly={readOnly} disabled={readOnly}
          onChange={(v) => onChange({ outputFolder: v })} />
        <TextField label="File naming pattern" value={profile.fileNamingPattern}
          placeholder="e.g. {date}-{agent}-{n}" readOnly={readOnly} disabled={readOnly}
          onChange={(v) => onChange({ fileNamingPattern: v })} />
      </Section>
    </div>
  )
  // @APPEND-EDITOR-2
  const saveLabel = saveStateLabel(saveState)
  const header = (
    <div className="ap-agent-editor-head">
      <div className="ap-agent-editor-id">
        <span className="ap-agent-editor-mark" aria-hidden>
          {(profile.mark || profile.name.slice(0, 2)).toUpperCase()}
        </span>
        <div className="ap-agent-editor-titles">
          <span className="ap-agent-editor-name t-title-s">{profile.name || 'Untitled agent'}</span>
          <span className="ap-agent-editor-sub t-mono-xs">
            {modeChipLabel(profile.defaultMode)} · {computerScopeLabel(profile.computerScope)}
          </span>
        </div>
      </div>
      <div className="ap-agent-editor-actions">
        {saveLabel ? <span className={`ap-agent-save t-mono-xs is-${saveState}`}>{saveLabel}</span> : null}
        {onDuplicate ? (
          <Button variant="ghost" size="s" leadingIcon={<Copy size={14} />} onClick={onDuplicate}>
            Duplicate
          </Button>
        ) : null}
        {!readOnly && onDelete ? (
          <Button variant="danger-ghost" size="s" leadingIcon={<Trash2 size={14} />} onClick={onDelete}>
            Delete
          </Button>
        ) : null}
      </div>
    </div>
  )

  const readOnlyNote = readOnly ? (
    <div className="ap-agent-readonly" role="note">
      <AlertTriangle size={14} aria-hidden />
      <span className="t-body-s">This is a built-in agent and is read-only. Duplicate it to make changes.</span>
    </div>
  ) : null

  const testPanel = <AgentTestPanel profile={profile} runSignal={runSignal} />
  // @APPEND-EDITOR-RETURN
  if (docked) {
    return (
      <div className="ap-agent-editor is-docked">
        {header}
        {readOnlyNote}
        <div className="ap-agent-editor-body">
          <div className="ap-agent-editor-scroll">{form}</div>
          <aside className="ap-agent-editor-test" aria-label="Test agent">{testPanel}</aside>
        </div>
      </div>
    )
  }

  return (
    <div className="ap-agent-editor is-stacked">
      {header}
      {readOnlyNote}
      <Tabs
        variant="underline"
        label="Agent editor"
        tabs={[{ id: 'edit', label: 'Edit' }, { id: 'test', label: 'Test' }]}
        defaultValue="edit"
        renderPanel={(id) =>
          id === 'test' ? testPanel : <div className="ap-agent-editor-scroll">{form}</div>
        }
      />
    </div>
  )
}
