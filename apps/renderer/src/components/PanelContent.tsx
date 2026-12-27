import { NativeSelect } from '../primitives/Select'
import type { Schedule, ScheduleDraft, ScheduleRun, TutorialState } from '@openassist/shared-contracts'
import { toSxError } from '@openassist/shared-contracts'
import { CalendarClock, CheckCircle2, ChevronRight, Circle, Code2, FileText, Globe2, HeartPulse, History, Image, LoaderCircle, Mail, Pencil, Play, Plus, Search, Sparkles, Trash2, Users, WandSparkles, X } from 'lucide-react'
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { opError, type OpError } from '../errors/opError'
import {
  scheduleDialogErrorToSx,
  schedulesPanelErrorToSx,
  tutorialErrorToSx,
  type ScheduleDialogOp,
  type SchedulesPanelOp,
  type TutorialOp
} from './settingsErrorModel'
import { useAuth } from '../useAuth'
import { useDialogFocus } from '../useDialogFocus'
import { useShellStore, type RightTab } from '../store'
import { TASK_GROUPS, TASK_TEMPLATES } from '../taskTemplates'
import { ApplicationSettings, ChannelsComingLater, HomeStatusCard } from './HomeSettingsPanels'
import { AdaptersPanel } from './AdaptersPanel'
import { CodePanel } from './CodePanel'
import { DebugPanel } from './DebugPanel'
import { MemoryPanel } from './MemoryPanel'
import { ProfilePanel } from './ProfilePanel'
import { SkillsPanel } from './SkillsPanel'
import { RunLedgerPanel } from '../runs/RunLedgerPanel'
import { SettingsPanel } from '../environment/EnvironmentPanel'
import { fill } from '../fill-template'
import { configuredModels } from '../chat-options'

/** `memory` is intentionally not part of `RightTab`: the persisted preference contract rejects it. */
export type PanelTab = RightTab | 'memory'

type LocalizedText = Record<keyof typeof en, string>

function percentage(completed: number, total: number): number {
  if (total <= 0) return 0
  return Math.round((completed / total) * 100)
}

const groupedTasks = TASK_GROUPS.map((group) => ({
  group,
  templates: TASK_TEMPLATES.filter((template) => template.group === group)
}))

const tutorialIcons: Record<string, typeof Users> = {
  'Make It Personal': Users, 'Daily Briefing': Globe2, 'Email & Calendar': Mail,
  'Docs, Slides & Sheets': FileText, 'Autopilot Workflows': WandSparkles,
  'Heavy Research & Analysis': Search, 'AI Image & Video': Image, 'Instant Websites & Tools': Code2
}

interface PanelContentProps { activeTab: PanelTab; text: LocalizedText }

export function PanelContent({ activeTab, text }: PanelContentProps): React.JSX.Element {
  if (activeTab === 'settingsAbout') return <ApplicationSettings text={text} about />
  if (activeTab === 'home') return <HomePanel text={text} />
  if (activeTab === 'runs') return <RunLedgerPanel text={text} />
  if (activeTab === 'profile') return <ProfilePanelHost text={text} />
  if (activeTab === 'tutorial') return <TutorialPanel text={text} />
  if (activeTab === 'memory') return <MemoryPanel text={text} />
  if (activeTab === 'channels') return <ChannelsComingLater text={text} />
  if (activeTab === 'schedules') return <SchedulesPanel text={text} />
  if (activeTab === 'skills') return <SkillsPanel text={text} />
  if (activeTab === 'code') return <CodePanel text={text} />
  if (activeTab === 'debug') return <DebugPanel text={text} />
  if (activeTab === 'adapters') return <AdaptersPanel text={text} />
  // `settings` is the last RightTab value; the fallback keeps the component total.
  return <><SectionTitle eyebrow={text.settingsEyebrow} title={text.settings} /><SettingsPanel text={text} /></>
}

/** Bridges the profile tab to live auth status so the panel can show identity. */
function ProfilePanelHost({ text }: { text: LocalizedText }): React.JSX.Element {
  const { status } = useAuth()
  return <ProfilePanel key={status?.state === 'signed-in' ? status.user.id : 'local'} auth={status} text={text} />
}

function SectionTitle({ eyebrow, title, action }: { eyebrow: string; title: string; action?: React.ReactNode }): React.JSX.Element {
  return <div className="panel-section-title"><div><small>{eyebrow}</small><h2>{title}</h2></div>{action}</div>
}

function HomePanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const insertPrompt = useShellStore((state) => state.insertPrompt)

  return <>
    <HomeStatusCard text={text} />
    <section className="tasks-section"><SectionTitle eyebrow={text.startSomething} title={text.popularTasks} />
      <p className="panel-description">{text.taskInsertHint}</p>
      <div className="task-groups">{groupedTasks.map(({ group, templates }, index) => <details key={group} open={index === 0}>
        <summary><span>{group}</span><small>{templates.length}</small></summary>
        <div>{templates.map((template) => <button key={template.id} title={template.prompt} onClick={() => insertPrompt({ text: template.prompt, origin: { kind: 'task', id: template.id } })}><Sparkles size={14} /><span>{template.title}</span><ChevronRight size={14} /></button>)}</div>
      </details>)}</div>
    </section>
  </>
}

function TutorialPanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const insertPrompt = useShellStore((state) => state.insertPrompt)
  const [state, setState] = useState<TutorialState | null>(null)
  const [error, setError] = useState<OpError<TutorialOp> | null>(null)
  const [loading, setLoading] = useState(true)
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null)
  const [pendingItem, setPendingItem] = useState<string | null>(null)
  const errorChrome = buildErrorChrome(text)
  const errorRecord = error === null ? null : tutorialErrorToSx(error, text)

  const load = useCallback(async (): Promise<void> => {
    const result = await window.desktopApi.tutorial.get()
    if (result.ok) { setState(result.data); setError(null) }
    else setError(opError('load', result.error))
    setLoading(false)
  }, [])

  useEffect(() => { void load() }, [load])

  const setCompletion = async (itemId: string, completed: boolean): Promise<void> => {
    setPendingItem(itemId)
    const result = await window.desktopApi.tutorial.setCompletion({ itemId, completed })
    if (result.ok) { setState(result.data); setError(null) }
    else setError(opError('complete', result.error))
    setPendingItem(null)
  }

  const overall = state ? percentage(state.completed, state.total) : 0

  return <>
    <SectionTitle
      eyebrow={text.tutorialEyebrow}
      title={text.tutorialTitle}
      action={state ? <span className="progress-pill">{overall}%</span> : undefined}
    />
    <p className="panel-description">{text.tutorialIntro}</p>
    {loading && <p className="tutorial-loading" role="status"><LoaderCircle size={13} className="spin" /> {text.tutorialLoading}</p>}
    {errorRecord !== null && <div role="alert"><ErrorAnatomy key={`${errorRecord.what}\u0000${errorRecord.why}`} error={errorRecord} chrome={errorChrome} /><button className="inline-retry" onClick={() => void load()}>{text.retry}</button></div>}
    {state && (state.categories.length === 0
      ? <p className="tutorial-loading">{text.tutorialEmpty}</p>
      : <div className="tutorial-list">{state.categories.map((category) => {
        const Icon = tutorialIcons[category.title] ?? WandSparkles
        const items = state.items.filter((item) => item.categoryId === category.id)
        const expanded = expandedCategory === category.id
        return <Fragment key={category.id}>
          <button aria-expanded={expanded} onClick={() => setExpandedCategory(expanded ? null : category.id)}>
            <span className="tutorial-icon"><Icon size={17} /></span>
            <span><strong>{category.title}</strong><small>{fill(text.tutorialCategoryProgress, { completed: String(category.completed), total: String(category.total) })}</small></span>
            <span className="mini-progress"><i style={{ width: `${percentage(category.completed, category.total)}%` }} /></span>
            <ChevronRight size={15} className={expanded ? 'rotated' : undefined} />
          </button>
          {expanded && <div className="tutorial-items">{items.map((item) => {
            const done = item.completedAt !== null
            return <div className="tutorial-item" key={item.id} data-complete={done}>
              <button
                role="switch"
                aria-checked={done}
                aria-label={fill(done ? text.tutorialMarkIncomplete : text.tutorialMarkComplete, { title: item.title })}
                className="tutorial-check"
                disabled={pendingItem === item.id}
                onClick={() => void setCompletion(item.id, !done)}
              >{done ? <CheckCircle2 size={14} /> : <Circle size={14} />}</button>
              <span className="tutorial-item-title">{item.title}</span>
              <button
                className="tutorial-try"
                aria-label={fill(text.tutorialInsert, { title: item.title })}
                onClick={() => insertPrompt({ text: item.prompt, origin: { kind: 'tutorial', id: item.id } })}
              >{text.tutorialTryIt}</button>
            </div>
          })}</div>}
        </Fragment>
      })}</div>)}
  </>
}

type ScheduleForm = {
  name: string
  kind: 'cron' | 'interval' | 'once'
  cronExpression: string
  intervalValue: string
  intervalUnit: 'minutes' | 'hours' | 'days'
  runAt: string
  prompt: string
  model: string
  timezone: string
  enabled: boolean
  timeoutMinutes: string
  retryCount: string
  overlapPolicy: 'skip' | 'queue'
  missedRunPolicy: 'skip' | 'catch_up'
}

const systemTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

function localDateTime(timestamp: number): string {
  const date = new Date(timestamp)
  const offset = date.getTimezoneOffset() * 60_000
  return new Date(timestamp - offset).toISOString().slice(0, 16)
}

function emptyScheduleForm(): ScheduleForm {
  return {
    name: '', kind: 'interval', cronExpression: '0 0 9 * * 1-5',
    intervalValue: '30', intervalUnit: 'minutes',
    runAt: localDateTime(Date.now() + 60 * 60_000), prompt: '', model: '',
    timezone: systemTimezone, enabled: true, timeoutMinutes: '15', retryCount: '0',
    overlapPolicy: 'skip', missedRunPolicy: 'skip'
  }
}

function scheduleFormFrom(schedule: Schedule): ScheduleForm {
  const intervalMs = schedule.intervalMs ?? 30 * 60_000
  const unit = intervalMs % 86_400_000 === 0 ? 'days' : intervalMs % 3_600_000 === 0 ? 'hours' : 'minutes'
  const divisor = unit === 'days' ? 86_400_000 : unit === 'hours' ? 3_600_000 : 60_000
  return {
    name: schedule.name, kind: schedule.kind,
    cronExpression: schedule.cronExpression ?? '0 0 9 * * 1-5',
    intervalValue: String(intervalMs / divisor), intervalUnit: unit,
    runAt: localDateTime(schedule.runAt ?? Date.now() + 60 * 60_000), prompt: schedule.prompt,
    model: schedule.model ?? '', timezone: schedule.timezone, enabled: schedule.enabled,
    timeoutMinutes: String(schedule.timeoutMs / 60_000), retryCount: String(schedule.retryCount),
    overlapPolicy: schedule.overlapPolicy, missedRunPolicy: schedule.missedRunPolicy
  }
}

function scheduleDescription(schedule: Schedule, text: LocalizedText): string {
  if (schedule.kind === 'once' && schedule.runAt !== null) return fill(text.schedDescOnce, { when: new Date(schedule.runAt).toLocaleString() })
  if (schedule.kind === 'interval' && schedule.intervalMs !== null) {
    const minutes = schedule.intervalMs / 60_000
    if (minutes % 1440 === 0) { const n = minutes / 1440; return fill(n === 1 ? text.schedDescEveryDay : text.schedDescEveryDays, { n: String(n) }) }
    if (minutes % 60 === 0) { const n = minutes / 60; return fill(n === 1 ? text.schedDescEveryHour : text.schedDescEveryHours, { n: String(n) }) }
    return fill(minutes === 1 ? text.schedDescEveryMinute : text.schedDescEveryMinutes, { n: String(minutes) })
  }
  if (schedule.kind === 'cron' && schedule.cronExpression !== null) {
    return fill(text.schedDescCron, { expr: schedule.cronExpression, tz: schedule.timezone })
  }
  return text.schedDescUnavailable
}

const RUN_STATUS_KEY: Record<ScheduleRun['status'], keyof typeof en> = {
  queued: 'schedStatusQueued', running: 'schedStatusRunning', success: 'schedStatusSuccess',
  failed: 'schedStatusFailed', cancelled: 'schedStatusCancelled', timed_out: 'schedStatusTimedOut', skipped: 'schedStatusSkipped'
}

function runStatusLabel(status: ScheduleRun['status'], text: LocalizedText): string {
  return text[RUN_STATUS_KEY[status]]
}

function ScheduleDialog({ schedule, onClose, onSaved, text }: { schedule: Schedule | null; onClose: () => void; onSaved: (schedule: Schedule) => void; text: LocalizedText }): React.JSX.Element {
  const [form, setForm] = useState<ScheduleForm>(() => schedule ? scheduleFormFrom(schedule) : emptyScheduleForm())
  const [error, setError] = useState<OpError<ScheduleDialogOp> | null>(null)
  const [cronPreview, setCronPreview] = useState<readonly number[]>([])
  const [cronPreviewError, setCronPreviewError] = useState<{ readonly path: 'cronExpression' | 'timezone'; readonly message: string } | null>(null)
  const [previewingCron, setPreviewingCron] = useState(false)
  const [saving, setSaving] = useState(false)
  const [models, setModels] = useState<readonly { ref: string; label: string; searchOnly: boolean }[]>([])
  useEffect(() => {
    let active = true
    const load = (): void => {
      void window.desktopApi.providers.list().then(result => {
        if (!active || !result.ok) return
        setModels(configuredModels(result.data).map(model => ({ ref: model.id, searchOnly: model.visibleByDefault === false, label: `${model.label} · ${model.model}` })))
      }).catch(() => { if (active) setModels([]) })
    }
    load()
    // The dialog can be open while the user finishes setup in the Models dialog —
    // a mount-only read showed an empty list until it was closed and reopened.
    window.addEventListener('openassist:providers-changed', load)
    return () => {
      active = false
      window.removeEventListener('openassist:providers-changed', load)
    }
  }, [])
  const dialogRef = useRef<HTMLElement>(null)
  // Mount-when-open dialog: focus the name field on open, trap Tab, Escape closes,
  // focus returns to the trigger on close (backdrop-click close already existed).
  useDialogFocus(true, onClose, dialogRef)
  const set = <K extends keyof ScheduleForm>(key: K, value: ScheduleForm[K]): void => setForm((current) => ({ ...current, [key]: value }))
  const errorChrome = buildErrorChrome(text)
  const errorRecord = error === null ? null : scheduleDialogErrorToSx(error, text)

  const previewCron = async (): Promise<boolean> => {
    setPreviewingCron(true)
    const result = await window.desktopApi.schedules.previewCron({
      cronExpression: form.cronExpression,
      timezone: form.timezone,
      after: Date.now()
    })
    setPreviewingCron(false)
    if (!result.ok) {
      setCronPreview([])
      setCronPreviewError({ path: result.error.path, message: toSxError(result.error).why })
      return false
    }
    setCronPreviewError(null)
    setCronPreview(result.data.nextOccurrences)
    return true
  }

  const save = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    const intervalValue = Number(form.intervalValue)
    const timeoutMinutes = Number(form.timeoutMinutes)
    const retryCount = Number(form.retryCount)
    const runAt = new Date(form.runAt).getTime()
    if (form.kind === 'once' && (!Number.isFinite(runAt) || runAt <= Date.now())) { setError(opError('validate', text.schedErrFuture)); return }
    if (form.kind === 'interval' && (!Number.isInteger(intervalValue) || intervalValue < 1)) { setError(opError('validate', text.schedErrInterval)); return }
    if (form.kind === 'cron' && !(await previewCron())) { setError(opError('validate', text.schedErrCron)); return }
    if (!Number.isInteger(timeoutMinutes) || timeoutMinutes < 1 || timeoutMinutes > 30) { setError(opError('validate', text.schedErrTimeout)); return }
    const multiplier = form.intervalUnit === 'days' ? 86_400_000 : form.intervalUnit === 'hours' ? 3_600_000 : 60_000
    const draft: ScheduleDraft = {
      name: form.name.trim(), kind: form.kind,
      cronExpression: form.kind === 'cron' ? form.cronExpression.trim() : null,
      intervalMs: form.kind === 'interval' ? intervalValue * multiplier : null,
      runAt: form.kind === 'once' ? runAt : null, timezone: form.timezone.trim(),
      prompt: form.prompt.trim(), model: form.model.trim() || null,
      deliveryKind: 'app', deliveryTarget: null, enabled: form.enabled,
      timeoutMs: timeoutMinutes * 60_000, retryCount,
      overlapPolicy: form.overlapPolicy, missedRunPolicy: form.missedRunPolicy
    }
    setSaving(true)
    const result = schedule
      ? await window.desktopApi.schedules.update({ id: schedule.id, revision: schedule.revision, patch: draft })
      : await window.desktopApi.schedules.create(draft)
    setSaving(false)
    if (result.ok) onSaved(result.data)
    else setError(opError('save', result.error))
  }

  return <div className="schedule-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section className="schedule-dialog" role="dialog" aria-modal="true" aria-labelledby="schedule-dialog-title" ref={dialogRef} tabIndex={-1}>
      <header><div><small>{text.schedEyebrow}</small><h2 id="schedule-dialog-title">{schedule ? text.schedEditTask : text.schedAddTask}</h2></div><button aria-label={text.schedCloseDialog} onClick={onClose}><X size={16} /></button></header>
      <form onSubmit={(event) => void save(event)}>
        <label>{text.schedName}<input required maxLength={64} data-autofocus value={form.name} onChange={(event) => set('name', event.target.value)} /></label>
        <fieldset><legend>{text.schedTypeLegend}</legend><div className="schedule-segments"><button type="button" data-active={form.kind === 'interval'} onClick={() => set('kind', 'interval')}>{text.schedKindInterval}</button><button type="button" data-active={form.kind === 'once'} onClick={() => set('kind', 'once')}>{text.schedKindOnce}</button><button type="button" data-active={form.kind === 'cron'} onClick={() => set('kind', 'cron')}>{text.schedKindCron}</button></div></fieldset>
        {form.kind === 'interval' ? <div className="schedule-inline"><label>{text.schedRepeatEvery}<input required type="number" min="1" step="1" value={form.intervalValue} onChange={(event) => set('intervalValue', event.target.value)} /></label><label>{text.schedUnit}<NativeSelect value={form.intervalUnit} onChange={(event) => set('intervalUnit', event.target.value as ScheduleForm['intervalUnit'])}><option value="minutes">{text.schedUnitMinutes}</option><option value="hours">{text.schedUnitHours}</option><option value="days">{text.schedUnitDays}</option></NativeSelect></label></div> : form.kind === 'once' ? <label>{text.schedDateTime}<input required type="datetime-local" min={localDateTime(Date.now() + 60_000)} value={form.runAt} onChange={(event) => set('runAt', event.target.value)} /></label> : <div><label>{text.schedCronExpr}<input required aria-invalid={cronPreviewError?.path === 'cronExpression'} placeholder="0 0 9 * * 1-5" value={form.cronExpression} onChange={(event) => { set('cronExpression', event.target.value); setCronPreview([]); setCronPreviewError(null) }} /></label><small>{text.schedCronHelp}</small><button type="button" disabled={previewingCron} onClick={() => void previewCron()}>{previewingCron ? text.schedValidating : text.schedValidatePreview}</button>{cronPreviewError && <div className="inline-error" role="alert"><strong>{cronPreviewError.path === 'timezone' ? text.schedTimezoneLabel : text.schedCronExpr}:</strong> {cronPreviewError.message}</div>}{cronPreview.length > 0 && <div><strong>{text.schedNext5}</strong><ol>{cronPreview.map((occurrence) => <li key={occurrence}>{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'long', timeZone: form.timezone }).format(occurrence)}</li>)}</ol><small>{text.schedDst}</small></div>}</div>}
        <label>{text.schedPromptLabel}<textarea required rows={5} value={form.prompt} onChange={(event) => set('prompt', event.target.value)} /></label>
        <div className="schedule-inline"><label>{text.schedModel}<NativeSelect searchable aria-label={text.schedModel} value={form.model} onChange={(event) => set('model', event.target.value)}><option value="">{text.schedModelPlaceholder}</option>{form.model !== '' && !models.some(model => model.ref === form.model) && <option value={form.model}>{form.model}</option>}{models.map(model => <option key={model.ref} value={model.ref} data-search-only={model.searchOnly}>{model.label}</option>)}</NativeSelect></label><label>{text.schedTimezoneLabel}<input required aria-invalid={cronPreviewError?.path === 'timezone'} placeholder="America/New_York" value={form.timezone} onChange={(event) => { set('timezone', event.target.value); setCronPreview([]); setCronPreviewError(null) }} /></label></div>
        <fieldset><legend>{text.schedDelivery}</legend><label className="schedule-radio"><input type="radio" checked readOnly /> {text.schedShowInApp}</label><label className="schedule-radio schedule-unsupported"><input type="radio" disabled /> {text.schedSendChannel}</label></fieldset>
        <details><summary>{text.schedAdvanced}</summary><div className="schedule-inline"><label>{text.schedTimeout}<input type="number" min="1" max="30" step="1" value={form.timeoutMinutes} onChange={(event) => set('timeoutMinutes', event.target.value)} /></label><label>{text.schedRetryCount}<NativeSelect value={form.retryCount} onChange={(event) => set('retryCount', event.target.value)}><option value="0">0</option><option value="1">1</option><option value="2">2</option><option value="3">3</option></NativeSelect></label></div><label>{text.schedOverlapPolicy}<NativeSelect value={form.overlapPolicy} onChange={(event) => set('overlapPolicy', event.target.value as ScheduleForm['overlapPolicy'])}><option value="skip">{text.schedOverlapSkip}</option><option value="queue">{text.schedOverlapQueue}</option></NativeSelect></label><label>{text.schedMissedPolicy}<NativeSelect value={form.missedRunPolicy} onChange={(event) => set('missedRunPolicy', event.target.value as ScheduleForm['missedRunPolicy'])}><option value="skip">{text.schedMissedSkip}</option><option value="catch_up">{text.schedMissedCatchUp}</option></NativeSelect></label></details>
        <label className="schedule-checkbox"><input type="checkbox" checked={form.enabled} onChange={(event) => set('enabled', event.target.checked)} /> {text.schedEnabledCheckbox}</label>
        {errorRecord !== null && (
          <ErrorAnatomy key={`${errorRecord.what}\u0000${errorRecord.why}`} error={errorRecord} chrome={errorChrome} />
        )}
        <footer><button type="button" onClick={onClose}>{text.schedCancel}</button><button className="small-primary" disabled={saving}>{saving ? text.schedSaving : text.schedSaveTask}</button></footer>
      </form>
    </section>
  </div>
}

function ScheduleHistory({ schedule, runs, loading, onClose, onCancel, text }: { schedule: Schedule; runs: readonly ScheduleRun[]; loading: boolean; onClose: () => void; onCancel: (runId: string) => void; text: LocalizedText }): React.JSX.Element {
  const historyRef = useRef<HTMLElement>(null)
  useDialogFocus(true, onClose, historyRef)
  return <aside ref={historyRef} tabIndex={-1} className="schedule-history" role="dialog" aria-modal="true" aria-labelledby="schedule-history-title"><header><div><small>{text.schedHistoryEyebrow}</small><h2 id="schedule-history-title">{schedule.name}</h2></div><button aria-label={text.schedCloseHistory} onClick={onClose}><X size={16} /></button></header>{loading ? <p className="tutorial-loading" role="status"><LoaderCircle size={13} className="spin" /> {text.schedLoadingHistory}</p> : runs.length === 0 ? <div className="schedule-empty"><History size={28} /><h3>{text.schedNoRuns}</h3></div> : <div className="schedule-runs">{runs.map((run) => <article key={run.id}><header><strong data-status={run.status}>{runStatusLabel(run.status, text)}</strong><small>{fill(text.schedAttempt, { n: String(run.attempt) })} · {new Date(run.queuedAt).toLocaleString()}</small></header><dl><div><dt>{text.schedStarted}</dt><dd>{run.startedAt ? new Date(run.startedAt).toLocaleString() : text.notStarted}</dd></div><div><dt>{text.schedFinished}</dt><dd>{run.finishedAt ? new Date(run.finishedAt).toLocaleString() : text.schedInProgress}</dd></div></dl>{run.outputSummary && <p>{run.outputSummary}</p>}{run.error && <p className="schedule-run-error">{run.error}</p>}{(run.status === 'queued' || run.status === 'running') && <button onClick={() => onCancel(run.id)}>{run.cancellationRequested ? text.schedCancellationRequested : text.schedCancelRun}</button>}</article>)}</div>}</aside>
}

function SchedulesPanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const [schedules, setSchedules] = useState<readonly Schedule[]>([])
  const [heartbeatEnabled, setHeartbeatEnabled] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<OpError<SchedulesPanelOp> | null>(null)
  const [dialogSchedule, setDialogSchedule] = useState<Schedule | null | undefined>(undefined)
  const [historySchedule, setHistorySchedule] = useState<Schedule | null>(null)
  const [runs, setRuns] = useState<readonly ScheduleRun[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [feedback, setFeedback] = useState<Record<string, string>>({})
  const errorChrome = buildErrorChrome(text)
  const errorRecord = error === null ? null : schedulesPanelErrorToSx(error, text)
  // The Command Line's "New scheduled task" row raises this transient intent and
  // switches to the Schedules tab; this panel lazy-mounts with that tab, so the
  // effect runs on mount (or when the flag flips while already mounted), opens the
  // SAME create dialog the visible "Add task" button opens, and clears the flag so
  // closing the dialog never re-triggers it (§397).
  const scheduleComposeIntent = useShellStore((state) => state.scheduleComposeIntent)
  const setScheduleComposeIntent = useShellStore((state) => state.setScheduleComposeIntent)

  const load = useCallback(async (): Promise<void> => {
    const [scheduleResult, heartbeatResult] = await Promise.all([window.desktopApi.schedules.list(), window.desktopApi.heartbeat.get()])
    if (scheduleResult.ok) setSchedules(scheduleResult.data)
    if (heartbeatResult.ok) setHeartbeatEnabled(heartbeatResult.data.enabled)
    if (!scheduleResult.ok) setError(opError('load', scheduleResult.error))
    else if (!heartbeatResult.ok) setError(opError('load', heartbeatResult.error))
    else setError(null)
    setLoading(false)
  }, [])

  const replaceSchedule = (schedule: Schedule): void => setSchedules((current) => current.some((item) => item.id === schedule.id) ? current.map((item) => item.id === schedule.id ? schedule : item) : [...current, schedule])

  useEffect(() => {
    void load()
    return window.desktopApi.gateway.onEvent((event) => {
      if (event.type === 'schedule_changed') replaceSchedule(event.schedule)
      else if (event.type === 'schedule_deleted') setSchedules((current) => current.filter((schedule) => schedule.id !== event.scheduleId))
      else if (event.type === 'heartbeat_changed') setHeartbeatEnabled(event.heartbeat.enabled)
      else if (event.type === 'run_changed' && historySchedule?.id === event.run.scheduleId) setRuns((current) => [event.run, ...current.filter((run) => run.id !== event.run.id)].slice(0, 50))
    })
  }, [historySchedule?.id, load])

  useEffect(() => {
    if (!scheduleComposeIntent) return
    setDialogSchedule(null)
    setScheduleComposeIntent(false)
  }, [scheduleComposeIntent, setScheduleComposeIntent])

  const toggleHeartbeat = async (): Promise<void> => {
    const result = await window.desktopApi.heartbeat.setEnabled(!heartbeatEnabled)
    if (result.ok) { setHeartbeatEnabled(result.data.enabled); setError(null) } else setError(opError('heartbeat', result.error))
  }

  const toggleSchedule = async (schedule: Schedule): Promise<void> => {
    const result = await window.desktopApi.schedules.update({ id: schedule.id, revision: schedule.revision, patch: { enabled: !schedule.enabled } })
    if (result.ok) { replaceSchedule(result.data); setError(null) } else { setError(opError('toggle', result.error)); if (result.error.code === 'E-SCHEDULE-CONFLICT') void load() }
  }

  const runNow = async (schedule: Schedule): Promise<void> => {
    setFeedback((current) => ({ ...current, [schedule.id]: text.schedStarting }))
    const result = await window.desktopApi.schedules.runNow({ id: schedule.id })
    setFeedback((current) => ({ ...current, [schedule.id]: result.ok ? text.schedRunQueued : text.schedRunFailed }))
    setError(result.ok ? null : opError('run', result.error))
  }

  const remove = async (schedule: Schedule): Promise<void> => {
    if (!window.confirm(fill(text.schedDeleteConfirm, { name: schedule.name }))) return
    const result = await window.desktopApi.schedules.delete({ id: schedule.id })
    if (result.ok) setSchedules((current) => current.filter((item) => item.id !== schedule.id))
    else setError(opError('remove', result.error))
  }

  const showHistory = async (schedule: Schedule): Promise<void> => {
    setHistorySchedule(schedule); setRuns([]); setHistoryLoading(true)
    const result = await window.desktopApi.schedules.listRuns({ id: schedule.id })
    setHistoryLoading(false)
    if (result.ok) setRuns(result.data)
    else setError(opError('history', result.error))
  }

  const cancelRun = async (runId: string): Promise<void> => {
    const result = await window.desktopApi.schedules.cancelRun({ runId })
    if (!result.ok) setError(opError('cancel', result.error))
    else setRuns((current) => current.map((run) => run.id === runId ? { ...run, cancellationRequested: true } : run))
  }

  return <>
    <SectionTitle eyebrow={text.schedEyebrow} title={text.schedTitle} action={<button className="small-primary schedule-add" onClick={() => setDialogSchedule(null)}><Plus size={13} /> {text.schedAddTask}</button>} />
    <div className="heartbeat-card"><span><HeartPulse size={19} /></span><div><strong>{text.heartbeat}</strong><small>{text.schedHeartbeatDesc}</small></div><button role="switch" aria-label={text.schedHeartbeatToggle} aria-checked={heartbeatEnabled} data-active={heartbeatEnabled} disabled={loading} onClick={() => void toggleHeartbeat()}><i /></button></div>
    {errorRecord !== null && <div role="alert"><ErrorAnatomy key={`${errorRecord.what}\u0000${errorRecord.why}`} error={errorRecord} chrome={errorChrome} /><button className="inline-retry" onClick={() => void load()}>{text.retry}</button></div>}
    {loading ? <p className="tutorial-loading" role="status"><LoaderCircle size={13} className="spin" /> {text.schedLoading}</p> : schedules.length === 0 ? <div className="schedule-empty"><CalendarClock size={30} /><h3>{text.schedEmptyTitle}</h3><p>{text.schedEmptyBody}</p><button className="small-primary" onClick={() => setDialogSchedule(null)}><Plus size={13} /> {text.schedAddTask}</button></div> : <div className="schedule-list">{schedules.map((schedule) => <article key={schedule.id} className="schedule-card" data-enabled={schedule.enabled}><button className="schedule-switch" role="switch" aria-label={fill(schedule.enabled ? text.schedDisableAria : text.schedEnableAria, { name: schedule.name })} aria-checked={schedule.enabled} data-active={schedule.enabled} onClick={() => void toggleSchedule(schedule)}><i /></button><span className="schedule-card-copy"><strong>{schedule.name}</strong><small>{scheduleDescription(schedule, text)} · {text.schedNext}: {schedule.nextRunAt ? new Date(schedule.nextRunAt).toLocaleString() : text.schedNotScheduled}</small><small>{text.schedLast}: {schedule.lastRunAt ? new Date(schedule.lastRunAt).toLocaleString() : text.schedNever} {feedback[schedule.id] ? ` · ${feedback[schedule.id]}` : ''}</small></span><span className="schedule-state">{schedule.enabled ? text.schedEnabledState : text.schedPausedState}</span><span className="schedule-actions"><button aria-label={fill(text.schedRunNowAria, { name: schedule.name })} title={text.schedRunNow} onClick={() => void runNow(schedule)}><Play size={13} /></button><button aria-label={fill(text.schedEditAria, { name: schedule.name })} title={text.edit} onClick={() => setDialogSchedule(schedule)}><Pencil size={13} /></button><button aria-label={fill(text.schedHistoryAria, { name: schedule.name })} title={text.schedHistoryTitle} onClick={() => void showHistory(schedule)}><History size={13} /></button><button aria-label={fill(text.schedDeleteAria, { name: schedule.name })} title={text.schedDeleteTitle} onClick={() => void remove(schedule)}><Trash2 size={13} /></button></span></article>)}</div>}
    {dialogSchedule !== undefined && <ScheduleDialog schedule={dialogSchedule} text={text} onClose={() => setDialogSchedule(undefined)} onSaved={(saved) => { replaceSchedule(saved); setDialogSchedule(undefined); setError(null) }} />}
    {historySchedule && <ScheduleHistory schedule={historySchedule} runs={runs} loading={historyLoading} text={text} onClose={() => setHistorySchedule(null)} onCancel={(runId) => void cancelRun(runId)} />}
  </>
}
