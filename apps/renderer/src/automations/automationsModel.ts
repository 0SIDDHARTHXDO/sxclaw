// Automations model (PRD §11.8): pure, DOM-free, deterministic (renderer runs vitest in the node
// env; no Date.now / Math.random / argless new Date — callers pass `now` epoch-ms, and date math
// uses new Date(ms) which is allowed). Automations turn repeated work into triggered tasks: a
// trigger (WHEN), a task template (DO), and delivery (THEN), plus a run history. The scheduler
// itself lives in the main process (§11.8 point 18); this model backs the presentational screen.
import { type Mode, MODE_DEFS } from '../command/modeModel'

// ---- Triggers -----------------------------------------------------------------------------------
export type TriggerKind = 'schedule' | 'folder' | 'app-event' | 'at-login' | 'manual'

/** Schedule cadences, in plain language (§11.8 "Every weekday at 09:00"). */
export type Cadence = 'hourly' | 'daily' | 'weekdays' | 'weekly' | 'monthly'

export interface ScheduleSpec {
  cadence: Cadence
  /** 24-hour "HH:MM"; ignored for hourly. */
  time: string
  /** 0 (Sun)–6 (Sat), for weekly. */
  weekday: number
  /** 1–28, for monthly. */
  dayOfMonth: number
}

export interface FolderSpec {
  folder: string
  pattern: string
}

export interface AppEventSpec {
  /** Human sentence for the event, e.g. "an email from accounting@ arrives". */
  description: string
  /** The integration skill that supplies the event, if any. */
  skillId: string | null
}

export interface Trigger {
  kind: TriggerKind
  schedule: ScheduleSpec
  folder: FolderSpec
  appEvent: AppEventSpec
}
// @APPEND-AUTOMODEL-TYPES

// ---- Task template (DO) + delivery (THEN) ------------------------------------------------------
export interface TaskTemplate {
  intent: string
  contextChips: readonly string[]
  mode: Mode
  agentId: string | null
  modelId: string | null
}

export interface DeliverySpec {
  notify: boolean
  saveToFolder: string | null
  sendSummary: boolean
}

/** Unattended-approval timeout (§11.8 guardrails): wait N minutes, then skip or stop. */
export type TimeoutMinutes = 30 | 120 | 480 | null
export type TimeoutAction = 'skip' | 'stop'
export interface TimeoutPolicy {
  waitMinutes: TimeoutMinutes
  onTimeout: TimeoutAction
}

// ---- Runs --------------------------------------------------------------------------------------
export type RunResult = 'ok' | 'failed' | 'running' | 'skipped'

export interface AutomationRun {
  id: string
  /** Epoch-ms the run started. */
  startedAt: number
  result: RunResult
  durationMs: number
  outputs: readonly string[]
  /** Failure reason, shown on hover (§11.8 point 12). */
  reason?: string
}

// ---- Automation --------------------------------------------------------------------------------
export interface Automation {
  id: string
  name: string
  trigger: Trigger
  task: TaskTemplate
  delivery: DeliverySpec
  enabled: boolean
  /** Autopilot needs explicit confirmation → "Runs without asking" chip (§11.8 guardrails). */
  autopilot: boolean
  timeout: TimeoutPolicy
  /** Runs missed while closed: run once on next launch (default) or skip. */
  runOnMissed: boolean
  /** False → the trigger cannot work (folder deleted, integration signed out) (§11.8 point 12). */
  triggerAvailable: boolean
  /** Most-recent first; capped at MAX_RUN_HISTORY for display. */
  runs: readonly AutomationRun[]
  version: number
}

export interface AutomationFieldErrors {
  name?: string
  time?: string
  folder?: string
  pattern?: string
  appEvent?: string
  intent?: string
}

export type AutomationShortcut = 'open' | 'down' | 'up' | 'toggle' | 'run-now' | 'enter'
// @APPEND-AUTOMODEL-CONST

// ---- Constants ---------------------------------------------------------------------------------
export const TRIGGER_ORDER: readonly TriggerKind[] = ['schedule', 'folder', 'app-event', 'at-login', 'manual']
export const TRIGGER_LABEL: Record<TriggerKind, string> = {
  schedule: 'Schedule',
  folder: 'Folder change',
  'app-event': 'App event',
  'at-login': 'At login',
  manual: 'Manual only',
}
/** lucide-react icon name per trigger, resolved by the row/editor. */
export const TRIGGER_GLYPH: Record<TriggerKind, string> = {
  schedule: 'CalendarClock',
  folder: 'FolderSync',
  'app-event': 'Webhook',
  'at-login': 'LogIn',
  manual: 'MousePointerClick',
}

export const CADENCE_ORDER: readonly Cadence[] = ['hourly', 'daily', 'weekdays', 'weekly', 'monthly']
export const CADENCE_LABEL: Record<Cadence, string> = {
  hourly: 'Every hour',
  daily: 'Every day',
  weekdays: 'Every weekday',
  weekly: 'Every week',
  monthly: 'Every month',
}

export const WEEKDAY_LABEL: readonly string[] = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const WEEKDAY_SHORT: readonly string[] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export const TIMEOUT_ORDER: readonly TimeoutMinutes[] = [null, 30, 120, 480]
export const TIMEOUT_LABEL: Record<string, string> = {
  null: 'Wait indefinitely',
  '30': 'If no answer within 30 minutes',
  '120': 'If no answer within 2 hours',
  '480': 'If no answer within 8 hours',
}
export const TIMEOUT_ACTION_LABEL: Record<TimeoutAction, string> = {
  skip: 'Skip this run',
  stop: 'Stop the automation',
}

export const AUTOMATIONS_EMPTY_HINT =
  'Automations run tasks for you on a schedule or when something changes. Start from a finished task, or create one here.'
export const MAX_RUN_HISTORY = 50
export const NEXT_RUNS_COUNT = 3
export const RUN_HISTORY_RESPONSIVE_AT = 1280
export const AUTOMATION_AUTOSAVE_DELAY_MS = 500
export const DAY_MS = 86_400_000
// @APPEND-AUTOMODEL-SAMPLES

// ---- Factories ---------------------------------------------------------------------------------
export function defaultSchedule(): ScheduleSpec {
  return { cadence: 'weekdays', time: '09:00', weekday: 1, dayOfMonth: 1 }
}
export function emptyTrigger(kind: TriggerKind = 'schedule'): Trigger {
  return {
    kind,
    schedule: defaultSchedule(),
    folder: { folder: '', pattern: '*.pdf' },
    appEvent: { description: '', skillId: null },
  }
}
export function newAutomation(id: string): Automation {
  return {
    id,
    name: '',
    trigger: emptyTrigger('schedule'),
    task: { intent: '', contextChips: [], mode: 'act', agentId: null, modelId: null },
    delivery: { notify: true, saveToFolder: null, sendSummary: false },
    enabled: false,
    autopilot: false,
    timeout: { waitMinutes: 120, onTimeout: 'skip' },
    runOnMissed: true,
    triggerAvailable: true,
    runs: [],
    version: 1,
  }
}

// Seed automations for the presentational screen. Run timestamps are offset from the caller's
// `now` so the history always reads as recent; a host replaces these with real automations.
export function sampleAutomations(now: number): Automation[] {
  const run = (id: string, agoMs: number, result: RunResult, durationMs: number, outputs: string[], reason?: string): AutomationRun =>
    ({ id, startedAt: now - agoMs, result, durationMs, outputs, ...(reason ? { reason } : {}) })
  return [SAMPLE_WEEKLY(run), SAMPLE_FOLDER(run), SAMPLE_EMAIL(run), SAMPLE_LOGIN(run)]
}
type RunMaker = (id: string, agoMs: number, result: RunResult, durationMs: number, outputs: string[], reason?: string) => AutomationRun
// @APPEND-AUTOMODEL-SAMPLES2
function SAMPLE_WEEKLY(run: RunMaker): Automation {
  return {
    id: 'auto-weekly-report', name: 'Weekly report summary',
    trigger: { ...emptyTrigger('schedule'), schedule: { cadence: 'weekly', time: '09:00', weekday: 1, dayOfMonth: 1 } },
    task: { intent: 'Summarise new reports and save the summary to Drafts', contextChips: ['Reports', 'Drafts'], mode: 'act', agentId: null, modelId: null },
    delivery: { notify: true, saveToFolder: '~/SXCLAW/Drafts', sendSummary: true },
    enabled: true, autopilot: false, timeout: { waitMinutes: 120, onTimeout: 'skip' }, runOnMissed: true, triggerAvailable: true,
    runs: [run('r1', 2 * DAY_MS, 'ok', 42_000, ['weekly-summary.md']), run('r2', 9 * DAY_MS, 'ok', 38_500, ['weekly-summary.md']), run('r3', 16 * DAY_MS, 'failed', 5_200, [], 'Reports folder was empty')],
    version: 1,
  }
}
function SAMPLE_FOLDER(run: RunMaker): Automation {
  return {
    id: 'auto-pdf-triage', name: 'PDF triage',
    trigger: { ...emptyTrigger('folder'), folder: { folder: '~/Downloads', pattern: '*.pdf' } },
    task: { intent: 'Extract the key figures from each new PDF and file them', contextChips: ['Downloads'], mode: 'act', agentId: null, modelId: null },
    delivery: { notify: true, saveToFolder: null, sendSummary: false },
    enabled: true, autopilot: true, timeout: { waitMinutes: 30, onTimeout: 'skip' }, runOnMissed: true, triggerAvailable: true,
    runs: [run('r1', 3 * 3_600_000, 'ok', 12_800, ['q3-figures.csv']), run('r2', 27 * 3_600_000, 'ok', 9_100, ['invoice-notes.md'])],
    version: 1,
  }
}
function SAMPLE_EMAIL(run: RunMaker): Automation {
  return {
    id: 'auto-accounting-mail', name: 'Accounting inbox',
    trigger: { ...emptyTrigger('app-event'), appEvent: { description: 'an email from accounting@ arrives', skillId: 'skill-gmail' } },
    task: { intent: 'Draft a reply and flag anything that needs my approval', contextChips: ['Inbox'], mode: 'plan', agentId: null, modelId: null },
    delivery: { notify: true, saveToFolder: null, sendSummary: false },
    enabled: false, autopilot: false, timeout: { waitMinutes: 480, onTimeout: 'stop' }, runOnMissed: false, triggerAvailable: false,
    runs: [run('r1', 5 * DAY_MS, 'skipped', 0, [], 'Integration signed out')],
    version: 1,
  }
}
function SAMPLE_LOGIN(run: RunMaker): Automation {
  return {
    id: 'auto-morning-brief', name: 'Morning brief',
    trigger: emptyTrigger('at-login'),
    task: { intent: 'Gather my calendar and unread priorities into a brief', contextChips: ['Calendar', 'Mail'], mode: 'ask', agentId: null, modelId: null },
    delivery: { notify: true, saveToFolder: null, sendSummary: true },
    enabled: true, autopilot: false, timeout: { waitMinutes: null, onTimeout: 'skip' }, runOnMissed: false, triggerAvailable: true,
    runs: [run('r1', 6 * 3_600_000, 'ok', 7_400, ['brief.md'])],
    version: 1,
  }
}
// @APPEND-AUTOMODEL-FN

// ---- Sentences + labels ------------------------------------------------------------------------
function lowerFirst(s: string): string {
  return s.length > 0 ? s.charAt(0).toLowerCase() + s.slice(1) : s
}
/** "09:00" → "09:00" (validated elsewhere); kept as a helper for symmetry / future formatting. */
export function timeLabel(time: string): string {
  return time.trim()
}
export function scheduleLabel(s: ScheduleSpec): string {
  const at = `at ${timeLabel(s.time)}`
  switch (s.cadence) {
    case 'hourly': return 'Every hour'
    case 'daily': return `Every day ${at}`
    case 'weekdays': return `Every weekday ${at}`
    case 'weekly': return `Every ${WEEKDAY_LABEL[s.weekday] ?? 'Monday'} ${at}`
    case 'monthly': return `On day ${s.dayOfMonth} each month ${at}`
  }
}
export function triggerSentence(t: Trigger): string {
  switch (t.kind) {
    case 'schedule': return scheduleLabel(t.schedule)
    case 'folder': return `When a file matching ${t.folder.pattern || '*'} appears in ${t.folder.folder || 'a folder'}`
    case 'app-event': return `When ${t.appEvent.description || 'an event arrives'}`
    case 'at-login': return 'At login'
    case 'manual': return 'Manually'
  }
}
/** The full row sentence, e.g. "Every weekday at 09:00, summarise new PDFs in Reports" (§11.8). */
export function automationSentence(a: Automation): string {
  const when = triggerSentence(a.trigger)
  const intent = a.task.intent.trim()
  return intent.length > 0 ? `${when}, ${lowerFirst(intent)}` : when
}
export function modeChipLabel(mode: Mode): string {
  return MODE_DEFS[mode].label
}
export function isEventDriven(kind: TriggerKind): boolean {
  return kind === 'folder' || kind === 'app-event' || kind === 'manual'
}
// @APPEND-AUTOMODEL-NEXTRUNS

// ---- Next runs (schedule triggers only) --------------------------------------------------------
function clampInt(n: number, lo: number, hi: number): number {
  if (Number.isNaN(n)) return lo
  return Math.max(lo, Math.min(hi, Math.trunc(n)))
}
export function parseHHMM(time: string): { h: number; m: number } {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim())
  if (!match) return { h: 9, m: 0 }
  return { h: clampInt(Number(match[1] ?? '9'), 0, 23), m: clampInt(Number(match[2] ?? '0'), 0, 59) }
}
export function isValidHHMM(time: string): boolean {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim())
  if (!match) return false
  const h = Number(match[1] ?? 'x'); const m = Number(match[2] ?? 'x')
  return Number.isInteger(h) && h >= 0 && h <= 23 && Number.isInteger(m) && m >= 0 && m <= 59
}
/** The next `count` scheduled run epoch-ms strictly after `now`. Event-driven triggers return []. */
export function nextRuns(trigger: Trigger, now: number, count = NEXT_RUNS_COUNT): number[] {
  if (trigger.kind !== 'schedule') return []
  const s = trigger.schedule
  const { h, m } = parseHHMM(s.time)
  const out: number[] = []
  if (s.cadence === 'hourly') {
    const base = new Date(now)
    let t = new Date(base.getFullYear(), base.getMonth(), base.getDate(), base.getHours(), 0, 0, 0).getTime()
    while (out.length < count) { t += 3_600_000; if (t > now) out.push(t) }
    return out
  }
  const start = new Date(now)
  const y = start.getFullYear(); const mo = start.getMonth(); const d = start.getDate()
  for (let i = 0; i < 800 && out.length < count; i++) {
    const cand = new Date(y, mo, d + i, h, m, 0, 0)
    const ts = cand.getTime()
    if (ts <= now) continue
    const dow = cand.getDay(); const dom = cand.getDate()
    const matches =
      s.cadence === 'daily' ? true
        : s.cadence === 'weekdays' ? dow >= 1 && dow <= 5
          : s.cadence === 'weekly' ? dow === s.weekday
            : s.cadence === 'monthly' ? dom === s.dayOfMonth
              : false
    if (matches) out.push(ts)
  }
  return out
}
// @APPEND-AUTOMODEL-TIMELABELS

// ---- Time + result labels ----------------------------------------------------------------------
function plural(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? '' : 's'}`
}
function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}
/** `to` relative to `from`: "in 2 days", "5 minutes ago", "just now". */
export function relativeTimeLabel(from: number, to: number): string {
  const delta = to - from
  const future = delta >= 0
  const abs = Math.abs(delta)
  const wrap = (body: string): string => (future ? `in ${body}` : `${body} ago`)
  if (abs < 60_000) return future ? 'in under a minute' : 'just now'
  const mins = Math.round(abs / 60_000)
  if (mins < 60) return wrap(plural(mins, 'minute'))
  const hours = Math.round(abs / 3_600_000)
  if (hours < 24) return wrap(plural(hours, 'hour'))
  const days = Math.round(abs / DAY_MS)
  if (days < 7) return wrap(plural(days, 'day'))
  if (days < 30) return wrap(plural(Math.round(days / 7), 'week'))
  const months = Math.round(days / 30)
  if (months < 12) return wrap(plural(months, 'month'))
  return wrap(plural(Math.round(months / 12), 'year'))
}
/** "2026-09-28 09:00" — local, for the next-run tooltip (§11.8 point 8). */
export function absoluteTimeLabel(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}
export function durationLabel(ms: number): string {
  if (ms <= 0) return '—'
  if (ms < 1000) return `${ms}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  const mins = Math.floor(ms / 60_000)
  const secs = Math.round((ms % 60_000) / 1000)
  return `${mins}m ${pad2(secs)}s`
}
// @APPEND-AUTOMODEL-RESULT

export const RESULT_WORD: Record<RunResult, string> = {
  ok: 'Succeeded', failed: 'Failed', running: 'Running', skipped: 'Skipped',
}
/** lucide-react icon name per run result, resolved by the row/history. */
export const RESULT_GLYPH: Record<RunResult, string> = {
  ok: 'CheckCircle2', failed: 'XCircle', running: 'Loader', skipped: 'MinusCircle',
}
/** Most-recent run by start time, or null. */
export function lastRun(a: Automation): AutomationRun | null {
  let best: AutomationRun | null = null
  for (const r of a.runs) if (!best || r.startedAt > best.startedAt) best = r
  return best
}
export function lastResultLabel(a: Automation, now: number): string {
  const r = lastRun(a)
  if (!r) return 'Never run'
  return `${RESULT_WORD[r.result]} · ${relativeTimeLabel(now, r.startedAt)}`
}
export function nextRunLabel(a: Automation, now: number): string {
  if (!a.enabled) return 'Disabled'
  const k = a.trigger.kind
  if (k === 'manual') return 'Manual only'
  if (k === 'at-login') return 'At next login'
  if (k === 'folder' || k === 'app-event') return a.triggerAvailable ? 'On trigger' : 'Trigger unavailable'
  const runs = nextRuns(a.trigger, now, 1)
  const first = runs[0]
  return first === undefined ? '—' : relativeTimeLabel(now, first)
}
/** Absolute next-run time for the tooltip, or '' when there is no scheduled time. */
export function nextRunAbsoluteLabel(a: Automation, now: number): string {
  if (a.trigger.kind !== 'schedule' || !a.enabled) return ''
  const first = nextRuns(a.trigger, now, 1)[0]
  return first === undefined ? '' : absoluteTimeLabel(first)
}
/** Red Rail badge count (§11.8): failed runs across all automations in the last 24 h. */
export function failuresLast24h(list: readonly Automation[], now: number): number {
  let n = 0
  for (const a of list) for (const r of a.runs) if (r.result === 'failed' && r.startedAt >= now - DAY_MS) n += 1
  return n
}
export function runOutputsLabel(run: AutomationRun): string {
  if (run.outputs.length === 0) return 'No outputs'
  if (run.outputs.length === 1) return run.outputs[0] ?? ''
  return `${run.outputs.length} outputs`
}
// @APPEND-AUTOMODEL-MUTATORS

// ---- Mutators + sorting ------------------------------------------------------------------------
export function toggleEnabled(a: Automation): Automation {
  return { ...a, enabled: !a.enabled, version: a.version + 1 }
}
export function setAutopilot(a: Automation, on: boolean): Automation {
  return { ...a, autopilot: on, version: a.version + 1 }
}
export function duplicateName(base: string, existing: readonly string[]): string {
  const taken = new Set(existing)
  const root = base.trim().length > 0 ? base.trim() : 'Automation'
  let name = `${root} copy`
  let n = 2
  while (taken.has(name)) { name = `${root} copy ${n}`; n += 1 }
  return name
}
export function duplicateAutomation(a: Automation, newId: string, existingNames: readonly string[]): Automation {
  return { ...a, id: newId, name: duplicateName(a.name, existingNames), enabled: false, runs: [], version: 1 }
}
/** Enabled first, then by name (case-insensitive), unnamed last; id breaks ties for stability. */
export function sortAutomations(list: readonly Automation[]): Automation[] {
  return [...list].sort((x, y) => {
    if (x.enabled !== y.enabled) return x.enabled ? -1 : 1
    const xn = x.name.trim().toLowerCase(); const yn = y.name.trim().toLowerCase()
    if (xn === '' && yn !== '') return 1
    if (yn === '' && xn !== '') return -1
    const byName = xn.localeCompare(yn)
    return byName !== 0 ? byName : x.id.localeCompare(y.id)
  })
}
// @APPEND-AUTOMODEL-VALIDATION

// ---- Validation + accessibility ----------------------------------------------------------------
export function automationFieldErrors(a: Automation): AutomationFieldErrors {
  const e: AutomationFieldErrors = {}
  if (a.name.trim().length === 0) e.name = 'Give this automation a name'
  if (a.trigger.kind === 'schedule' && !isValidHHMM(a.trigger.schedule.time)) e.time = 'Enter a time as HH:MM'
  if (a.trigger.kind === 'folder') {
    if (a.trigger.folder.folder.trim().length === 0) e.folder = 'Choose a folder to watch'
    if (a.trigger.folder.pattern.trim().length === 0) e.pattern = 'Enter a file pattern'
  }
  if (a.trigger.kind === 'app-event' && a.trigger.appEvent.description.trim().length === 0) {
    e.appEvent = 'Describe the event that starts this'
  }
  if (a.task.intent.trim().length === 0) e.intent = 'Describe what this automation should do'
  return e
}
export function hasFieldErrors(e: AutomationFieldErrors): boolean {
  return Object.keys(e).length > 0
}
export function canRunNow(a: Automation): boolean {
  return !hasFieldErrors(automationFieldErrors(a))
}
export function automationRowAccessibleLabel(a: Automation, now: number): string {
  const parts = [a.name.trim().length > 0 ? a.name : 'Untitled automation', automationSentence(a)]
  parts.push(a.enabled ? `next run ${nextRunLabel(a, now).toLowerCase()}` : 'disabled')
  if (a.autopilot) parts.push('runs without asking')
  if (!a.triggerAvailable) parts.push('trigger unavailable')
  return parts.join(', ')
}
export function isCustomEmpty(list: readonly Automation[]): boolean {
  return list.length === 0
}
export function runHistoryDocksBeside(width: number): boolean {
  return width >= RUN_HISTORY_RESPONSIVE_AT
}
// @APPEND-AUTOMODEL-SHORTCUTS

// ---- Keyboard (§11.8 point 14: Ctrl+6 opens; J/K; Enter; Space toggles; Ctrl+Enter runs now) ---
export function matchAutomationShortcut(key: string, ctrlOrMeta: boolean): AutomationShortcut | null {
  if (ctrlOrMeta && key === '6') return 'open'
  if (ctrlOrMeta && (key === 'Enter' || key === '\n')) return 'run-now'
  if (ctrlOrMeta) return null
  if (key === 'j' || key === 'J' || key === 'ArrowDown') return 'down'
  if (key === 'k' || key === 'K' || key === 'ArrowUp') return 'up'
  if (key === ' ' || key === 'Spacebar' || key === 'Space') return 'toggle'
  if (key === 'Enter') return 'enter'
  return null
}
/** Step selection through the ordered ids, clamped (no wrap). Returns the next id or null. */
export function moveAutomationSelection(order: readonly string[], current: string, delta: 1 | -1): string | null {
  const i = order.indexOf(current)
  if (i === -1) return order[0] ?? null
  const next = i + delta
  if (next < 0 || next >= order.length) return null
  return order[next] ?? null
}











