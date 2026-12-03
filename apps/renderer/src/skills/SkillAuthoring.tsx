// Skill authoring page (PRD §11.5: /skills/new and /skills/:skillId for Yours). Two columns — a left
// form (Name, Slash command, Class, Description, Instructions, a Parameters row-builder, Permissions
// requested, Tools allowed) and a right 360 px Test panel (param fields + Run test in Ask mode / a
// sandbox folder when it writes files, streaming a compact Step Track). Saving creates a version.
// Additive and not yet mounted. Draft state lives here; the model provides validation + defaults.
import { useEffect, useState } from 'react'
import { Sparkles, Play, Check, Trash2, Plus, ArrowLeft } from 'lucide-react'
import { TextField } from '../primitives/TextField'
import { Select } from '../primitives/Select'
import { Checkbox } from '../primitives/Checkbox'
import { Button } from '../primitives/Button'
import { IconButton } from '../primitives/IconButton'
import {
  type SkillDraft, type ParamType, type CapabilityClass, type SkillPermission,
  newSkillDraft, newParameterDraft, canSaveSkill, defaultTestMode, skillWritesFiles,
  CAPABILITY_CLASS_ORDER, CAPABILITY_CLASS_LABEL, PARAM_TYPES, PARAM_TYPE_LABEL,
  SKILL_PERMISSION_ORDER, SKILL_PERMISSION_LABEL, slashCommandLabel,
} from './skillsModel'
import './skills.css'

export interface SkillAuthoringProps {
  initialDraft?: SkillDraft
  isNew?: boolean
  viewportWidth?: number
  onSave?: (draft: SkillDraft) => void
  onCancel?: () => void
}

// A deterministic id for new parameter rows (no Math.random): index-based, de-duplicated by count.
function nextParamId(existing: readonly { id: string }[]): string {
  let n = existing.length + 1
  const ids = new Set(existing.map((p) => p.id))
  while (ids.has(`p${n}`)) n += 1
  return `p${n}`
}

// A compact, deterministic Step Track for a dry-run test (no Date/random; stepped by a timer effect).
function testStepLabels(mode: 'ask' | 'sandbox', command: string): string[] {
  return [
    'Validated parameters',
    mode === 'sandbox' ? 'Created sandbox folder' : 'Started Ask-mode preview',
    `Ran ${slashCommandLabel(command)}`,
    'Completed',
  ]
}
const TEST_STEP_MS = 460

export function SkillAuthoring(props: SkillAuthoringProps): React.JSX.Element {
  const { initialDraft, isNew = true, viewportWidth = 1600, onSave, onCancel } = props

  const [draft, setDraft] = useState<SkillDraft>(() => initialDraft ?? newSkillDraft())
  const [toolsText, setToolsText] = useState<string>(() => (initialDraft?.tools ?? []).join('\n'))
  const [paramValues, setParamValues] = useState<Record<string, string>>({})
  const [stepIndex, setStepIndex] = useState(-1) // -1 idle, else count of completed steps (0..n)

  const mode = defaultTestMode(draft)
  const writesFiles = skillWritesFiles(draft)
  const canSave = canSaveSkill(draft)
  const steps = testStepLabels(mode, draft.slashCommand)
  const testing = stepIndex >= 0 && stepIndex < steps.length

  // Step the dry-run track one entry at a time, then rest on the finished list.
  useEffect(() => {
    if (stepIndex < 0 || stepIndex >= steps.length) return
    const t = setTimeout(() => setStepIndex((i) => i + 1), TEST_STEP_MS)
    return () => clearTimeout(t)
  }, [stepIndex, steps.length])
  // @APPEND-AUTHOR-HANDLERS
  const patch = (over: Partial<SkillDraft>): void => setDraft((d) => ({ ...d, ...over }))
  const addParam = (): void =>
    setDraft((d) => ({ ...d, parameters: [...d.parameters, newParameterDraft(nextParamId(d.parameters))] }))
  const updateParam = (id: string, over: Partial<ReturnType<typeof newParameterDraft>>): void =>
    setDraft((d) => ({ ...d, parameters: d.parameters.map((p) => (p.id === id ? { ...p, ...over } : p)) }))
  const removeParam = (id: string): void =>
    setDraft((d) => ({ ...d, parameters: d.parameters.filter((p) => p.id !== id) }))
  const togglePermission = (p: SkillPermission): void =>
    setDraft((d) => ({ ...d, permissions: d.permissions.includes(p) ? d.permissions.filter((x) => x !== p) : [...d.permissions, p] }))
  const editTools = (raw: string): void => {
    setToolsText(raw)
    patch({ tools: raw.split('\n').map((t) => t.trim()).filter((t) => t.length > 0) })
  }
  const runTest = (): void => setStepIndex(0)

  const classOptions = CAPABILITY_CLASS_ORDER.map((c) => ({ value: c, label: CAPABILITY_CLASS_LABEL[c] }))
  const typeOptions = PARAM_TYPES.map((t) => ({ value: t, label: PARAM_TYPE_LABEL[t] }))
  const commandPreview = draft.slashCommand.trim() ? slashCommandLabel(draft.slashCommand) : '/your-command'
  void viewportWidth

  return (
    <div className="ap-skills-author">
      <header className="ap-skills-author-header">
        <div className="ap-skills-author-title">
          <IconButton label="Back to skills" icon={<ArrowLeft size={16} />} size="m" variant="ghost" onClick={() => onCancel?.()} />
          <Sparkles size={16} aria-hidden />
          <h1 className="t-title-s" style={{ margin: 0 }}>{isNew ? 'New skill' : 'Edit skill'}</h1>
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
          <Button variant="ghost" size="s" onClick={() => onCancel?.()}>Cancel</Button>
          <Button variant="primary" size="s" leadingIcon={<Check size={14} />} disabled={!canSave} onClick={() => onSave?.(draft)}>
            {isNew ? 'Create skill' : 'Save version'}
          </Button>
        </div>
      </header>
      <div className="ap-skills-author-body">
        {/* @APPEND-AUTHOR-FORM */}
        <div className="ap-skills-author-form">
          <TextField
            label="Name" placeholder="e.g. Summarise a PDF" value={draft.name}
            onChange={(v) => patch({ name: v })}
          />
          <div className="ap-skills-author-grid2">
            <TextField
              label="Slash command" placeholder="summarise-pdf" value={draft.slashCommand}
              helper={`Runs as ${commandPreview}`} onChange={(v) => patch({ slashCommand: v })}
            />
            <div className="ap-skills-author-field">
              <span className="ap-skills-author-label">Class</span>
              <Select
                label="Capability class" options={classOptions} value={draft.className}
                onChange={(v) => patch({ className: (Array.isArray(v) ? v[0] ?? 'custom' : v) as CapabilityClass })}
              />
            </div>
          </div>
          <TextField
            variant="multiline" rows={2} label="Description" placeholder="One line on what this skill does."
            value={draft.description} onChange={(v) => patch({ description: v })}
          />
          <TextField
            variant="markdown" rows={8} label="Instructions"
            placeholder="Markdown instructions the model follows when this skill runs."
            value={draft.instructions} onChange={(v) => patch({ instructions: v })}
          />
          {/* @APPEND-AUTHOR-PARAMS */}
          <div className="ap-skills-author-field">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span className="ap-skills-author-label">Parameters</span>
              <Button variant="ghost" size="s" leadingIcon={<Plus size={14} />} onClick={addParam}>Add parameter</Button>
            </div>
            {draft.parameters.length === 0 ? (
              <p className="ap-skills-test-empty">No parameters. The skill runs with no inputs.</p>
            ) : (
              <ul className="ap-skills-params">
                {draft.parameters.map((p) => (
                  <li key={p.id} className="ap-skills-param-row">
                    <TextField label="Name" placeholder="param" value={p.name} onChange={(v) => updateParam(p.id, { name: v })} />
                    <div className="ap-skills-author-field">
                      <span className="ap-skills-author-label">Type</span>
                      <Select
                        label="Parameter type" options={typeOptions} value={p.type}
                        onChange={(v) => updateParam(p.id, { type: (Array.isArray(v) ? v[0] ?? 'string' : v) as ParamType })}
                      />
                    </div>
                    <div className="ap-skills-param-required">
                      <Checkbox checked={p.required} label="Required" onChange={(next) => updateParam(p.id, { required: next })} />
                    </div>
                    <TextField label="Default" placeholder="—" value={p.defaultValue} onChange={(v) => updateParam(p.id, { defaultValue: v })} />
                    <div className="ap-skills-param-required">
                      <IconButton label={`Remove ${p.name || 'parameter'}`} icon={<Trash2 size={14} />} size="s" variant="ghost" onClick={() => removeParam(p.id)} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {/* @APPEND-AUTHOR-PERMS */}
          <div className="ap-skills-author-field">
            <span className="ap-skills-author-label">Permissions requested</span>
            <div className="ap-skills-author-checks">
              {SKILL_PERMISSION_ORDER.map((p) => (
                <Checkbox key={p} checked={draft.permissions.includes(p)} label={SKILL_PERMISSION_LABEL[p]} onChange={() => togglePermission(p)} />
              ))}
            </div>
          </div>
          <TextField
            variant="multiline" rows={3} label="Tools allowed" helper="One tool per line."
            placeholder={'read_file\nrun_command'} value={toolsText} onChange={(v) => editTools(v)}
          />
        </div>
        {/* @APPEND-AUTHOR-TEST */}
        <aside className="ap-skills-test" aria-label="Test this skill">
          <div className="ap-skills-test-head">
            <span className="ap-skills-test-title">Test · {mode === 'sandbox' ? 'Sandbox' : 'Ask mode'}</span>
            <Button variant="primary" size="s" leadingIcon={<Play size={14} />} disabled={!canSave || testing} loading={testing} onClick={runTest}>
              Run test
            </Button>
          </div>
          <div className="ap-skills-test-body">
            {writesFiles ? (
              <TextField variant="path" label="Sandbox folder" value="./.sandbox/skill-test" readOnly />
            ) : null}
            {draft.parameters.map((p) => (
              <TextField
                key={p.id} label={p.name || 'Parameter'} placeholder={p.defaultValue || PARAM_TYPE_LABEL[p.type]}
                value={paramValues[p.id] ?? ''} onChange={(v) => setParamValues((m) => ({ ...m, [p.id]: v }))}
              />
            ))}
            {stepIndex < 0 ? (
              <p className="ap-skills-test-empty">
                {canSave
                  ? `Run a dry test in ${mode === 'sandbox' ? 'a sandbox folder' : 'Ask mode'}. Nothing is saved.`
                  : 'Fill in name, command, and instructions to test.'}
              </p>
            ) : (
              <ol className="ap-skills-steptrack">
                {steps.map((label, i) => {
                  const state = i < stepIndex ? 'done' : i === stepIndex ? 'running' : 'pending'
                  return (
                    <li key={label} className={`ap-skills-step is-${state}`}>
                      <span className="ap-skills-step-glyph">
                        {state === 'done' ? <Check size={14} aria-hidden /> : <span className="ap-skills-step-dot" />}
                      </span>
                      {label}
                    </li>
                  )
                })}
              </ol>
            )}
          </div>
        </aside>
      </div>
    </div>
  )
}
