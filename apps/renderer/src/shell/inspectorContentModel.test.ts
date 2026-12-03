// Inspector content model (§4.7/§4.8) — node-tested, pure. Verifies every per-kind builder
// branch (model/skill/file/task/live-run/nothing across their tabs) and each empty-state note,
// plus inspectorTitle. Deterministic: fixed NOW, no Date.now/Math.random. Domain objects are
// built inline; the live run tabs reuse the deterministic FIXTURE_RUN_STORE demo run.
import { describe, expect, it } from 'vitest'
import {
  inspectorBody,
  inspectorTitle,
  type InspectorContentData,
  type InspectorBody,
  type InspectorRow,
  type InspectorListItem,
} from './inspectorContentModel'
import type { InspectorSelectionKind } from './inspectorModel'
import type { ModelEntry, ProviderEntry } from '../models/modelsModel'
import type { Skill } from '../skills/skillsModel'
import type { FileItem } from '../files/filesModel'
import { FIXTURE_INSPECTOR_DATA, FIXTURE_RUN_STORE } from './screenFixtures'

const NOW = 1_700_000_000_000

// ── Block accessors — the body is a discriminated union; these narrow + project it. ──
const rowsOf = (body: InspectorBody): readonly InspectorRow[] => {
  const b = body.blocks.find((x) => x.block === 'rows')
  return b && b.block === 'rows' ? b.rows : []
}
const listOf = (body: InspectorBody): readonly InspectorListItem[] => {
  const b = body.blocks.find((x) => x.block === 'list')
  return b && b.block === 'list' ? b.items : []
}
const proseOf = (body: InspectorBody): string[] =>
  body.blocks.flatMap((b) => (b.block === 'prose' ? [b.text] : []))
const noteOf = (body: InspectorBody): string[] =>
  body.blocks.flatMap((b) => (b.block === 'note' ? [b.text] : []))
const rowVal = (rows: readonly InspectorRow[], label: string): string | undefined =>
  rows.find((r) => r.label === label)?.value

// ── Minimal deterministic domain objects (one populated, one bare, per kind). ──
const MODEL: ModelEntry = {
  id: 'm-opus', providerId: 'p-anthropic', name: 'Opus 4.8', residency: 'cloud',
  capabilities: ['tools', 'vision', 'long-context'], contextTokens: 200_000,
  quant: 'Q4_K_M', sizeBytes: 4_800_000_000, isDefaultFor: ['reasoning', 'vision'],
}
const MODEL_BARE: ModelEntry = {
  id: 'm-mini', providerId: 'p-local', name: 'Mini', residency: 'on-device',
  capabilities: [], contextTokens: 8192,
}
const PROVIDER: ProviderEntry = {
  id: 'p-anthropic', name: 'Anthropic', kind: 'cloud', connection: 'connected', residency: 'cloud',
}
const SKILL: Skill = {
  id: 's-brief', name: 'Daily Brief', version: '1.2.0', className: 'documents',
  description: 'Summarises your day.', slashCommand: '/brief',
  permissions: ['read-files', 'network'], residency: 'on-device', source: 'verified',
  publisher: 'Acme', verified: true, installed: true, enabledHere: true,
  runsLast30Days: 12, lastUsedMs: NOW - 3_600_000, wantsNewPermission: 'network access to api.acme.com',
}
const SKILL_BARE: Skill = {
  id: 's-plain', name: 'Plain', version: '0.1.0', className: 'custom',
  description: 'Nothing much.', slashCommand: '/plain', permissions: [],
  residency: 'cloud', source: 'community', publisher: 'You', verified: false,
  installed: true, enabledHere: false, runsLast30Days: 0,
}
const FILE: FileItem = {
  id: 'f-readme', name: 'README', ext: 'md', kind: 'document', sizeBytes: 4096,
  modifiedMs: NOW - 86_400_000, usedByCount: 3, access: 'read-write',
  writtenBy: { taskId: 't-1', taskTitle: 'Draft release notes' },
}
const FILE_PLAIN: FileItem = {
  id: 'f-data', name: 'data', ext: 'csv', kind: 'spreadsheet', sizeBytes: 128,
  modifiedMs: NOW, usedByCount: 1, access: 'read',
}

const modelData = (m: ModelEntry | null): InspectorContentData => ({ nowMs: NOW, model: m, provider: PROVIDER })
const skillData = (s?: Skill): InspectorContentData => (s ? { nowMs: NOW, skill: s } : { nowMs: NOW })
const fileData = (f?: FileItem): InspectorContentData =>
  f ? { nowMs: NOW, file: { item: f, folderName: 'Source' } } : { nowMs: NOW }

describe('model body (§4.8)', () => {
  it('details lists provider, humanized residency/status, context window + local extras', () => {
    const rows = rowsOf(inspectorBody('model', 'details', modelData(MODEL)))
    expect(rowVal(rows, 'Provider')).toBe('Anthropic')
    expect(rowVal(rows, 'Residency')).toBe('Cloud')
    expect(rowVal(rows, 'Status')).toBe('Connected')
    expect(rowVal(rows, 'Context window')).toContain('200,000')
    expect(rowVal(rows, 'Quantisation')).toBe('Q4_K_M')
    expect(rowVal(rows, 'On-disk size')).toBeTruthy()
  })
  it('capabilities renders a humanized list, or a note when there are none', () => {
    const caps = listOf(inspectorBody('model', 'capabilities', modelData(MODEL))).map((i) => i.primary)
    expect(caps).toEqual(['Tools', 'Vision', 'Long context'])
    expect(noteOf(inspectorBody('model', 'capabilities', modelData(MODEL_BARE)))).toContain('No special capabilities.')
  })
  it('usage lists default roles (ok tone), or a note when it is default for none', () => {
    const body = inspectorBody('model', 'usage', modelData(MODEL))
    expect(proseOf(body)).toContain('Default model for:')
    expect(listOf(body).map((i) => i.primary)).toEqual(['Reasoning', 'Vision'])
    expect(listOf(body).every((i) => i.tone === 'ok')).toBe(true)
    expect(noteOf(inspectorBody('model', 'usage', modelData(MODEL_BARE)))).toContain('Not the default for any role yet.')
  })
  it('shows an empty note when no model is selected', () => {
    expect(noteOf(inspectorBody('model', 'details', { nowMs: NOW }))).toContain('No model selected.')
  })
})

describe('skill body (§11.5)', () => {
  it('about shows the description prose + version/publisher/class/verified rows', () => {
    const body = inspectorBody('skill', 'about', skillData(SKILL))
    expect(proseOf(body)).toContain('Summarises your day.')
    const rows = rowsOf(body)
    expect(rowVal(rows, 'Version')).toBe('1.2.0')
    expect(rowVal(rows, 'Publisher')).toBe('Acme')
    expect(rowVal(rows, 'Class')).toBe('Documents')
    expect(rowVal(rows, 'Verified')).toBe('Yes')
  })
  it('permissions humanizes granted perms and flags a requested one as warn', () => {
    const items = listOf(inspectorBody('skill', 'permissions', skillData(SKILL)))
    expect(items.map((i) => i.primary)).toContain('Read files')
    expect(items.map((i) => i.primary)).toContain('Network')
    const requested = items[items.length - 1]
    expect(requested?.primary).toBe('network access to api.acme.com')
    expect(requested?.secondary).toBe('Requested')
    expect(requested?.tone).toBe('warn')
    expect(noteOf(inspectorBody('skill', 'permissions', skillData(SKILL_BARE)))).toContain('This skill requests no permissions.')
  })
  it('settings + usage read the command, enablement, residency, runs, last used', () => {
    const set = rowsOf(inspectorBody('skill', 'settings', skillData(SKILL)))
    expect(rowVal(set, 'Command')).toBe('/brief')
    expect(rowVal(set, 'Runs here')).toBe('Enabled')
    expect(rowVal(set, 'Residency')).toBe('On device')
    expect(rowVal(rowsOf(inspectorBody('skill', 'settings', skillData(SKILL_BARE))), 'Runs here')).toBe('Disabled')
    const use = rowsOf(inspectorBody('skill', 'usage', skillData(SKILL)))
    expect(rowVal(use, 'Runs (30 days)')).toBe('12')
    expect(rowVal(use, 'Last used')).not.toBe('Never')
    expect(rowVal(rowsOf(inspectorBody('skill', 'usage', skillData(SKILL_BARE))), 'Last used')).toBe('Never')
  })
  it('shows an empty note when no skill is selected', () => {
    expect(noteOf(inspectorBody('skill', 'about', skillData()))).toContain('No skill selected.')
  })
})

describe('file body (§11.4)', () => {
  it('details humanizes kind/access and shows type/size/modified/folder', () => {
    const rows = rowsOf(inspectorBody('file', 'details', fileData(FILE)))
    expect(rowVal(rows, 'Kind')).toBe('Document')
    expect(rowVal(rows, 'Type')).toBe('.md')
    expect(rowVal(rows, 'Access')).toBe('Read write')
    expect(rowVal(rows, 'Folder')).toBe('Source')
    expect(rowVal(rows, 'Size')).toBeTruthy()
    expect(rowVal(rows, 'Modified')).toBeTruthy()
  })
  it('used-by names the writing task (strike) with a total note, else a plain count note', () => {
    const body = inspectorBody('file', 'used-by', fileData(FILE))
    const items = listOf(body)
    expect(items[0]?.primary).toBe('Draft release notes')
    expect(items[0]?.secondary).toBe('Wrote this file')
    expect(items[0]?.tone).toBe('strike')
    expect(noteOf(body).some((n) => n.includes('Used by 3 tasks'))).toBe(true)
    expect(noteOf(inspectorBody('file', 'used-by', fileData(FILE_PLAIN)))).toContain('Used by 1 task.')
  })
  it('preview notes the absent inline preview and names the file', () => {
    const body = inspectorBody('file', 'preview', fileData(FILE))
    expect(noteOf(body)).toContain('No inline preview in the shell demo.')
    expect(rowVal(rowsOf(body), 'Name')).toBe('README.md')
  })
  it('shows an empty note when no file is selected', () => {
    expect(noteOf(inspectorBody('file', 'details', fileData()))).toContain('No file selected.')
  })
})

describe('run body (§4.8) — task + live-run over the deterministic demo run', () => {
  const runData = FIXTURE_INSPECTOR_DATA // carries { store, runId, objective: 'Audit auth flow' }
  const nonEmpty = (body: InspectorBody): boolean => body.blocks.length > 0

  it('task overview shows the objective prose + the run rows', () => {
    const body = inspectorBody('task', 'overview', runData)
    expect(proseOf(body)).toContain('Audit auth flow')
    const rows = rowsOf(body)
    for (const label of ['State', 'Mode', 'Model', 'Progress', 'Duration', 'Sent off device']) {
      expect(rows.some((r) => r.label === label)).toBe(true)
    }
  })
  it('task tabs (outputs/files/messages/log/context) each resolve to content', () => {
    for (const tab of ['outputs', 'files', 'messages', 'log', 'context']) {
      expect(nonEmpty(inspectorBody('task', tab, runData))).toBe(true)
    }
  })
  it('live-run now shows state/step/custody; approvals + shared tabs resolve', () => {
    const rows = rowsOf(inspectorBody('live-run', 'now', runData))
    expect(rows.some((r) => r.label === 'State')).toBe(true)
    expect(rows.some((r) => r.label === 'Step')).toBe(true)
    expect(rows.some((r) => r.label === 'Custody')).toBe(true)
    for (const tab of ['approvals', 'messages', 'log', 'context']) {
      expect(nonEmpty(inspectorBody('live-run', tab, runData))).toBe(true)
    }
  })
  it('notes when no run is attached, and when the store has no such run', () => {
    expect(noteOf(inspectorBody('task', 'overview', { nowMs: NOW }))).toContain('No run selected.')
    const missing: InspectorContentData = {
      nowMs: NOW,
      run: { store: FIXTURE_RUN_STORE, runId: 'no-such-run', objective: 'x' },
    }
    expect(noteOf(inspectorBody('task', 'overview', missing))).toContain('This task has no run yet.')
  })
})

describe('nothing body (§4.7 default selection)', () => {
  it('context shows the active-item count (default 0) + a manage note', () => {
    const body = inspectorBody('nothing', 'context', { nowMs: NOW, contextCount: 4 })
    expect(rowVal(rowsOf(body), 'Active items')).toBe('4')
    expect(noteOf(body).some((n) => n.includes('Context screen'))).toBe(true)
    expect(rowVal(rowsOf(inspectorBody('nothing', 'context', { nowMs: NOW })), 'Active items')).toBe('0')
  })
  it('workspace shows name/residency and optional defaults, else a no-workspace note', () => {
    const body = inspectorBody('nothing', 'workspace', {
      nowMs: NOW,
      workspace: { name: 'Aria', residency: 'On device', defaultAgent: 'General', folderCount: 3 },
    })
    const rows = rowsOf(body)
    expect(rowVal(rows, 'Name')).toBe('Aria')
    expect(rowVal(rows, 'Residency')).toBe('On device')
    expect(rowVal(rows, 'Default agent')).toBe('General')
    expect(rowVal(rows, 'Folders')).toBe('3')
    expect(noteOf(inspectorBody('nothing', 'workspace', { nowMs: NOW }))).toContain('No workspace.')
  })
})

describe('inspectorTitle + dispatch fallbacks', () => {
  it('titles each selection from its object, falling back to a generic label', () => {
    expect(inspectorTitle('model', modelData(MODEL))).toBe('Opus 4.8')
    expect(inspectorTitle('skill', skillData(SKILL))).toBe('Daily Brief')
    expect(inspectorTitle('file', fileData(FILE))).toBe('README.md')
    expect(inspectorTitle('task', FIXTURE_INSPECTOR_DATA)).toBe('Audit auth flow')
    expect(inspectorTitle('live-run', FIXTURE_INSPECTOR_DATA)).toBe('Audit auth flow')
    expect(inspectorTitle('model', { nowMs: NOW })).toBe('Model')
    expect(inspectorTitle('nothing', { nowMs: NOW })).toBe('Inspector')
  })
  it('an unknown selection kind resolves to the catch-all prompt', () => {
    const bogus = 'mystery' as unknown as InspectorSelectionKind
    expect(noteOf(inspectorBody(bogus, 'x', { nowMs: NOW }))).toContain('Select something to inspect it.')
    expect(inspectorTitle(bogus, { nowMs: NOW })).toBe('Inspector')
  })
})




