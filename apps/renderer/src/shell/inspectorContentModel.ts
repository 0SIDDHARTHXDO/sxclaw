// Inspector content model (PRD §4.7 tab table + §4.8 "Inspect" depth). Pure, node-tested logic that
// turns the Stage selection + its domain object into the blocks the Inspector body renders — so the
// contextual panel shows real content (rows, lists, prose) instead of an empty placeholder. No DOM,
// no Date.now (callers pass `nowMs`); every branch is a deterministic projection of its input.
import type { ModelEntry, ProviderEntry } from '../models/modelsModel'
import type { Skill } from '../skills/skillsModel'
import type { FileItem } from '../files/filesModel'
import {
  type RunStore, type Id, type Residency,
  getRun, runSteps, runProgress, accessLedger, runApprovals,
  activeStepNumber, elapsedMs, formatRunDuration,
} from '../runtime'
import { formatBytes } from '../components/format-bytes'
import { formatRelativeTime } from '../tasks/taskFormat'
import type { InspectorSelectionKind } from './inspectorModel'

/** A label→value pair in a definition-list block. */
export interface InspectorRow {
  label: string
  value: string
  /** Render the value in the mono type ramp (ids, paths, counts). */
  mono?: boolean
}
/** A single line in a list block (outputs, files, approvals, steps…). */
export interface InspectorListItem {
  primary: string
  secondary?: string
  /** Visual tone: 'strike' committed effect, 'ok' success, 'warn' attention, 'muted' incidental. */
  tone?: 'strike' | 'ok' | 'warn' | 'muted'
}
/** One block of a tab body; a tab stacks a lead prose + rows + a list as needed. */
export type InspectorBlock =
  | { block: 'rows'; rows: readonly InspectorRow[] }
  | { block: 'list'; items: readonly InspectorListItem[] }
  | { block: 'prose'; text: string }
  | { block: 'note'; text: string }
/** The resolved body for one Inspector tab. */
export interface InspectorBody {
  blocks: readonly InspectorBlock[]
}

/** Everything the Inspector may need for the current selection; only the matching fields are read. */
export interface InspectorContentData {
  nowMs: number
  workspace?: {
    name: string
    /** Free-form residency label (workspace residency vocab differs from the run Residency union). */
    residency: string
    defaultAgent?: string
    defaultModel?: string
    folderCount?: number
  }
  contextCount?: number
  model?: ModelEntry | null
  provider?: ProviderEntry
  skill?: Skill
  file?: { item: FileItem; folderName: string }
  run?: { store: RunStore; runId: Id; objective: string }
}

const RESIDENCY_LABEL: Record<Residency, string> = {
  local: 'On device',
  lan: 'Local network',
  cloud: 'Cloud',
}

/** Turn a kebab/underscore status token into a human label ("needs-input" → "Needs input"). */
function humanize(token: string): string {
  const s = token.replace(/[-_]+/g, ' ').trim()
  return s.length === 0 ? s : s[0]!.toUpperCase() + s.slice(1)
}

const note = (text: string): InspectorBlock => ({ block: 'note', text })
const emptyBody = (text: string): InspectorBody => ({ blocks: [note(text)] })

// @APPEND-INSPECTOR-CONTENT

// ---- Model (§4.8: Capabilities, context window, speed) -----------------------------------------
function modelBody(tabId: string, data: InspectorContentData): InspectorBody {
  const m = data.model
  if (!m) return emptyBody('No model selected.')
  const p = data.provider
  if (tabId === 'capabilities') {
    if (m.capabilities.length === 0) return emptyBody('No special capabilities.')
    return { blocks: [{ block: 'list', items: m.capabilities.map((c) => ({ primary: humanize(c) })) }] }
  }
  if (tabId === 'usage') {
    const roles = m.isDefaultFor ?? []
    if (roles.length === 0) return emptyBody('Not the default for any role yet.')
    return {
      blocks: [
        { block: 'prose', text: 'Default model for:' },
        { block: 'list', items: roles.map((r) => ({ primary: humanize(r), tone: 'ok' as const })) },
      ],
    }
  }
  // details (default)
  const rows: InspectorRow[] = [
    { label: 'Provider', value: p?.name ?? '—' },
    { label: 'Residency', value: humanize(m.residency) },
    { label: 'Status', value: humanize(p?.connection ?? 'unknown') },
    { label: 'Context window', value: `${m.contextTokens.toLocaleString('en-US')} tokens`, mono: true },
  ]
  if (m.quant) rows.push({ label: 'Quantisation', value: m.quant, mono: true })
  if (m.sizeBytes) rows.push({ label: 'On-disk size', value: formatBytes(m.sizeBytes), mono: true })
  return { blocks: [{ block: 'rows', rows }] }
}

// ---- Skill (About, Permissions, Settings, Usage) -----------------------------------------------
function skillBody(tabId: string, data: InspectorContentData): InspectorBody {
  const s = data.skill
  if (!s) return emptyBody('No skill selected.')
  if (tabId === 'permissions') {
    const items: InspectorListItem[] = s.permissions.map((perm) => ({ primary: humanize(perm) }))
    if (s.wantsNewPermission) items.push({ primary: s.wantsNewPermission, secondary: 'Requested', tone: 'warn' })
    return items.length === 0 ? emptyBody('This skill requests no permissions.') : { blocks: [{ block: 'list', items }] }
  }
  if (tabId === 'settings') {
    return {
      blocks: [{ block: 'rows', rows: [
        { label: 'Command', value: s.slashCommand, mono: true },
        { label: 'Runs here', value: s.enabledHere ? 'Enabled' : 'Disabled' },
        { label: 'Residency', value: humanize(s.residency) },
      ] }],
    }
  }
  if (tabId === 'usage') {
    const last = s.lastUsedMs !== undefined ? formatRelativeTime(s.lastUsedMs, data.nowMs) : 'Never'
    return {
      blocks: [{ block: 'rows', rows: [
        { label: 'Runs (30 days)', value: String(s.runsLast30Days), mono: true },
        { label: 'Last used', value: last },
      ] }],
    }
  }
  // about (default)
  return {
    blocks: [
      { block: 'prose', text: s.description },
      { block: 'rows', rows: [
        { label: 'Version', value: s.version, mono: true },
        { label: 'Publisher', value: s.publisher },
        { label: 'Class', value: humanize(s.className) },
        { label: 'Verified', value: s.verified ? 'Yes' : 'No' },
      ] },
    ],
  }
}

// ---- File (Preview, Details, Used by) ----------------------------------------------------------
function fileBody(tabId: string, data: InspectorContentData): InspectorBody {
  if (!data.file) return emptyBody('No file selected.')
  const { item: f, folderName } = data.file
  if (tabId === 'details') {
    return {
      blocks: [{ block: 'rows', rows: [
        { label: 'Kind', value: humanize(f.kind) },
        { label: 'Type', value: `.${f.ext}`, mono: true },
        { label: 'Size', value: formatBytes(f.sizeBytes), mono: true },
        { label: 'Modified', value: formatRelativeTime(f.modifiedMs, data.nowMs) },
        { label: 'Access', value: humanize(f.access) },
        { label: 'Folder', value: folderName },
      ] }],
    }
  }
  if (tabId === 'used-by') {
    const items: InspectorListItem[] = []
    if (f.writtenBy) items.push({ primary: f.writtenBy.taskTitle, secondary: 'Wrote this file', tone: 'strike' })
    if (items.length === 0) return emptyBody(`Used by ${f.usedByCount} task${f.usedByCount === 1 ? '' : 's'}.`)
    return { blocks: [{ block: 'list', items }, note(`Used by ${f.usedByCount} task${f.usedByCount === 1 ? '' : 's'} in all.`)] }
  }
  // preview (default) — no inline file preview in the additive shell demo.
  return {
    blocks: [
      note('No inline preview in the shell demo.'),
      { block: 'rows', rows: [{ label: 'Name', value: `${f.name}.${f.ext}`, mono: true }] },
    ],
  }
}

// ---- Task / live run (§4.8: objective, plan, outputs, files, model, cost) ----------------------
const ledgerItems = (items: readonly { label: string; residency: Residency; offDevice: boolean }[]): InspectorListItem[] =>
  items.map((it) => ({
    primary: it.label,
    secondary: RESIDENCY_LABEL[it.residency],
    ...(it.offDevice ? { tone: 'warn' as const } : {}),
  }))

function runBody(kind: 'task' | 'live-run', tabId: string, data: InspectorContentData): InspectorBody {
  if (!data.run) return emptyBody('No run selected.')
  const { store, runId, objective } = data.run
  const run = getRun(store, runId)
  if (!run) return emptyBody('This task has no run yet.')
  const ledger = accessLedger(store, runId)

  // Shared tabs across both selections.
  if (tabId === 'messages') {
    return run.agentMessage.trim().length > 0
      ? { blocks: [{ block: 'prose', text: run.agentMessage }] }
      : emptyBody('No messages yet.')
  }
  if (tabId === 'log') {
    const steps = runSteps(store, run)
    return steps.length === 0
      ? emptyBody('No steps recorded yet.')
      : { blocks: [{ block: 'list', items: steps.map((s) => ({
          primary: `${s.index + 1}. ${s.title}`,
          secondary: humanize(s.status),
          ...(s.status === 'done' ? { tone: 'ok' as const } : s.status === 'failed' ? { tone: 'warn' as const } : {}),
        })) }] }
  }
  if (tabId === 'context') {
    const items = [...ledgerItems(ledger.sitesVisited), ...ledgerItems(ledger.dataSentOffDevice)]
    return items.length === 0 ? emptyBody('Nothing left the device.') : { blocks: [{ block: 'list', items }] }
  }

  // Task-only tabs.
  if (kind === 'task') {
    if (tabId === 'outputs') {
      return run.outputs.length === 0
        ? emptyBody('No outputs produced.')
        : { blocks: [{ block: 'list', items: run.outputs.map((o) => ({
            primary: o.label, secondary: o.path ?? o.url ?? humanize(o.kind),
          })) }] }
    }
    if (tabId === 'files') {
      const items = [
        ...ledger.filesWritten.map((it) => ({ primary: it.label, secondary: 'Written', tone: 'strike' as const })),
        ...ledger.filesRead.map((it) => ({ primary: it.label, secondary: 'Read', tone: 'muted' as const })),
      ]
      return items.length === 0 ? emptyBody('No files touched.') : { blocks: [{ block: 'list', items }] }
    }
    // overview (default)
    const { index, total } = activeStepNumber(store, run)
    return {
      blocks: [
        { block: 'prose', text: objective },
        { block: 'rows', rows: [
          { label: 'State', value: humanize(run.status) },
          { label: 'Mode', value: humanize(run.mode) },
          { label: 'Model', value: run.modelId, mono: true },
          { label: 'Progress', value: `${index} of ${total} steps · ${Math.round(runProgress(store, run) * 100)}%` },
          { label: 'Duration', value: formatRunDuration(elapsedMs(run, data.nowMs)) },
          { label: 'Sent off device', value: formatBytes(run.egressBytes), mono: true },
        ] },
      ],
    }
  }

  // Live-run-only tabs.
  if (tabId === 'approvals') {
    const approvals = runApprovals(store, runId)
    return approvals.length === 0
      ? emptyBody('No approvals requested.')
      : { blocks: [{ block: 'list', items: approvals.map((a) => ({
          primary: a.title, secondary: a.decision ? humanize(a.decision) : a.reason,
          ...(a.decision === 'denied' ? { tone: 'warn' as const } : a.decision === 'approved' ? { tone: 'ok' as const } : {}),
        })) }] }
  }
  // now (default)
  const active = run.activeStepId ? store.steps[run.activeStepId] : undefined
  const { index, total } = activeStepNumber(store, run)
  const rows: InspectorRow[] = [
    { label: 'State', value: humanize(run.status) },
    { label: 'Step', value: `${index} of ${total}` },
    { label: 'Custody', value: humanize(run.custody) },
  ]
  if (active) rows.unshift({ label: 'Now', value: active.title })
  return { blocks: [{ block: 'rows', rows }] }
}

// ---- Nothing (Context, Workspace) --------------------------------------------------------------
function nothingBody(tabId: string, data: InspectorContentData): InspectorBody {
  if (tabId === 'workspace') {
    const w = data.workspace
    if (!w) return emptyBody('No workspace.')
    const rows: InspectorRow[] = [
      { label: 'Name', value: w.name },
      { label: 'Residency', value: humanize(w.residency) },
    ]
    if (w.defaultAgent) rows.push({ label: 'Default agent', value: w.defaultAgent })
    if (w.defaultModel) rows.push({ label: 'Default model', value: w.defaultModel })
    if (w.folderCount !== undefined) rows.push({ label: 'Folders', value: String(w.folderCount), mono: true })
    return { blocks: [{ block: 'rows', rows }] }
  }
  // context (default)
  const n = data.contextCount ?? 0
  return {
    blocks: [
      { block: 'rows', rows: [{ label: 'Active items', value: String(n), mono: true }] },
      note('Manage what the agent knows on the Context screen.'),
    ],
  }
}

/** The resolved body for one Inspector tab, given the current selection kind + its data (§4.7/§4.8). */
export function inspectorBody(
  kind: InspectorSelectionKind,
  tabId: string,
  data: InspectorContentData,
): InspectorBody {
  switch (kind) {
    case 'model':
      return modelBody(tabId, data)
    case 'skill':
      return skillBody(tabId, data)
    case 'file':
      return fileBody(tabId, data)
    case 'task':
    case 'live-run':
      return runBody(kind, tabId, data)
    case 'nothing':
      return nothingBody(tabId, data)
    default:
      return emptyBody('Select something to inspect it.')
  }
}


export function inspectorTitle(kind: InspectorSelectionKind, data: InspectorContentData): string {
  switch (kind) {
    case 'model':
      return data.model?.name ?? 'Model'
    case 'skill':
      return data.skill?.name ?? 'Skill'
    case 'file':
      return data.file ? `${data.file.item.name}.${data.file.item.ext}` : 'File'
    case 'task':
    case 'live-run':
      return data.run?.objective ?? (kind === 'task' ? 'Task' : 'Live run')
    case 'nothing':
      return data.workspace?.name ?? 'Inspector'
    default:
      return 'Inspector'
  }
}
