// Palette → Shell bridge tests (§12.2). Pure/node: asserts the Action registry projects into the palette
// index, the task ledger + files project into searchable items, and that every activation resolves to the
// intent the Shell can honestly perform (or 'none'). Fixtures are inline (no screenFixtures import) so the
// suite stays node-pure — no DOM, no clock.
import { describe, expect, it } from 'vitest'
import {
  paletteSearchItems, paletteTaskItems, paletteFileItems, paletteContextItems, paletteWorkspaceItems, paletteSkillItems, paletteAgentItems, paletteModelItems,
  paletteAutomationItems, paletteSettingItems, paletteSuggestions, resolvePaletteCommand, resolvePaletteResult, paletteContextLine,
  paletteAlternateLabel, ASK_CONTEXT_LINE,
} from './paletteCommands'
import { COMMAND_REGISTRY } from '../palette/commandRegistry'
import type { PaletteResult } from '../palette/paletteSearch'
import type { ResultType } from '../palette/commandRegistry'
import type { ScreenId } from './routerModel'
import type { Task } from '../tasks/taskModel'
import type { FileItem, FolderScope } from '../files/filesModel'
import { CONTEXT_KIND_LABEL, contextScopeLabel, type ContextItem } from '../files/contextModel'
import type { Skill } from '../skills/skillsModel'
import type { ModelEntry, ProviderEntry } from '../models/modelsModel'
import { RESIDENCY_LABEL as WS_RESIDENCY_LABEL, workspaceActivityLine, type Workspace } from '../workspaces/workspacesModel'
import { emptyTrigger, type Automation } from '../automations/automationsModel'
import { BUILTIN_PROFILES } from '../agents/agentsModel'
import { SETTINGS_SECTION_ORDER, SETTINGS_SECTION_LABEL, settingsPaletteEntries } from '../settings/settingsModel'

const NOW = 1_700_000_000_000
const MIN = 60_000
const HOUR = 3_600_000
const task = (over: Partial<Task> & Pick<Task, 'id' | 'title' | 'state'>): Task => ({
  workspaceId: 'ws-x', residency: 'on-device', outputCount: 0, hadError: false,
  createdAt: NOW, updatedAt: NOW, ...over,
})

describe('paletteSearchItems', () => {
  it('projects every registry command into a searchable action item', () => {
    const items = paletteSearchItems()
    expect(items).toHaveLength(COMMAND_REGISTRY.length)
    expect(items.every((i) => i.type === 'action')).toBe(true)
    const tasks = items.find((i) => i.id === 'go.tasks')
    expect(tasks).toMatchObject({ id: 'go.tasks', title: 'Go to Tasks', keywords: ['runs', 'history'] })
  })
  it('carries the live-context boost through so ranking is unchanged', () => {
    const stop = paletteSearchItems().find((i) => i.id === 'run.stop')
    expect(stop?.boostOn).toBe('run-live')
  })
  it('omits keywords/boostOn rather than emitting undefined (exactOptionalPropertyTypes)', () => {
    const newWs = paletteSearchItems().find((i) => i.id === 'workspace.new')
    expect(newWs && 'keywords' in newWs).toBe(false)
    expect(newWs && 'boostOn' in newWs).toBe(false)
  })
})

describe('resolvePaletteCommand', () => {
  it('maps each go.* command to its param-free screen route', () => {
    expect(resolvePaletteCommand('go.command')).toEqual({ kind: 'navigate', screen: 'command' })
    expect(resolvePaletteCommand('go.tasks')).toEqual({ kind: 'navigate', screen: 'tasks' })
    expect(resolvePaletteCommand('go.settings')).toEqual({ kind: 'navigate', screen: 'settings' })
    expect(resolvePaletteCommand('go.models')).toEqual({ kind: 'navigate', screen: 'models' })
  })
  it('routes New task + Ask SXCLAW to the composer and the switcher to Workspaces', () => {
    expect(resolvePaletteCommand('run.new')).toEqual({ kind: 'navigate', screen: 'command' })
    expect(resolvePaletteCommand('ask:sxclaw')).toEqual({ kind: 'navigate', screen: 'command' })
    expect(resolvePaletteCommand('workspace.switcher')).toEqual({ kind: 'navigate', screen: 'workspaces' })
  })
  it('honours the three layout toggles the shell already owns', () => {
    expect(resolvePaletteCommand('layout.rail')).toEqual({ kind: 'toggle-rail' })
    expect(resolvePaletteCommand('layout.inspector')).toEqual({ kind: 'toggle-inspector' })
    expect(resolvePaletteCommand('layout.focusMode')).toEqual({ kind: 'toggle-focus-mode' })
  })
  it('resolves to none for commands the additive shell cannot yet perform', () => {
    for (const id of ['run.stop', 'compose.model', 'layout.zoomIn', 'layout.computerAccess',
      'system.notifications', 'system.shortcutSheet', 'system.checkUpdates', 'workspace.new', 'unknown.id']) {
      expect(resolvePaletteCommand(id)).toEqual({ kind: 'none' })
    }
  })
})

describe('paletteSuggestions', () => {
  const ALL_SCREENS: ScreenId[] = [
    'command', 'tasks', 'task', 'run', 'computer', 'files', 'context', 'automations',
    'automation', 'skills', 'skill', 'agents', 'agent', 'models', 'model', 'settings', 'workspaces',
  ]
  it('gives every screen a non-empty, deduped, capped list of ONLY honestly-performable commands (§12.3)', () => {
    for (const screen of ALL_SCREENS) {
      const ids = paletteSuggestions(screen)
      expect(ids.length).toBeGreaterThan(0)
      expect(ids.length).toBeLessThanOrEqual(5)
      expect(new Set(ids).size).toBe(ids.length) // no duplicates
      // Honesty rule: nothing the additive shell can't actually perform is ever suggested.
      expect(ids.every((id) => resolvePaletteCommand(id).kind !== 'none')).toBe(true)
      // Never suggest navigating to the screen you are already on.
      expect(ids).not.toContain(`go.${screen}`)
    }
  })
  it('leads a list screen with its most relevant action and drops its own go-command', () => {
    expect(paletteSuggestions('command')[0]).toBe('run.new')
    expect(paletteSuggestions('command')).not.toContain('go.command')
    expect(paletteSuggestions('tasks')).toEqual(expect.arrayContaining(['run.new', 'layout.inspector']))
    expect(paletteSuggestions('tasks')).not.toContain('go.tasks')
    expect(paletteSuggestions('settings')).not.toContain('go.settings')
  })
  it('filters the run screen\'s Mission Control controls out (additive shell can\'t perform them) but stays non-empty', () => {
    const run = paletteSuggestions('run')
    for (const control of ['run.pauseResume', 'run.stop', 'run.takeOver']) expect(run).not.toContain(control)
    expect(run).toEqual(expect.arrayContaining(['go.tasks', 'run.new']))
  })
  it('keeps the list-nav command on a DETAIL route (only the exact list/home screen drops its own go-command)', () => {
    expect(paletteSuggestions('task')).toContain('go.tasks')
  })
  it('honours the limit argument', () => {
    expect(paletteSuggestions('command', 2)).toHaveLength(2)
    expect(paletteSuggestions('workspaces', 1)).toHaveLength(1)
  })
})

describe('paletteTaskItems', () => {
  const items = paletteTaskItems([
    task({ id: 't-audit', title: 'Audit auth flow', state: 'running', workspaceName: 'Core Platform', model: 'Opus 4.8', updatedAt: NOW - 2 * MIN }),
    task({ id: 't-reindex', title: 'Reindex workspace', state: 'scheduled', workspaceName: 'Core Platform', scheduledFor: NOW + 2 * HOUR }),
    task({ id: 't-bare', title: 'Bare task', state: 'queued', updatedAt: NOW }),
  ], NOW)
  it('projects one searchable "task" item per task', () => {
    expect(items).toHaveLength(3)
    expect(items.every((i) => i.type === 'task')).toBe(true)
  })
  it('carries title, workspace · relative-time subtitle, and state/workspace/model keywords', () => {
    expect(items[0]).toMatchObject({
      id: 't-audit', type: 'task', title: 'Audit auth flow',
      subtitle: 'Core Platform · 2m ago', keywords: ['running', 'Core Platform', 'Opus 4.8'],
    })
  })
  it('renders a future scheduled time as "scheduled", omits an absent model, and drops the workspace when bare', () => {
    expect(items[1]).toMatchObject({ subtitle: 'Core Platform · scheduled', keywords: ['scheduled', 'Core Platform'] })
    expect(items[2]).toMatchObject({ subtitle: 'just now', keywords: ['queued'] })
  })
})

describe('paletteFileItems', () => {
  const folders: FolderScope[] = [
    { id: 'fld-src', name: 'Source', path: '/x', access: 'read-write',
      index: { status: 'done', indexed: 1, total: 1 }, residency: 'on-device', exclusions: [] },
  ]
  const file = (over: Partial<FileItem> & Pick<FileItem, 'id' | 'name' | 'kind'>): FileItem => ({
    sizeBytes: 10, modifiedMs: NOW, usedByCount: 0, access: 'read', ...over,
  })
  const items = paletteFileItems({
    'fld-src': [file({ id: 'f-shell', name: 'Shell', ext: 'tsx', kind: 'code' }),
                file({ id: 'f-readme', name: 'README', kind: 'document' })],
    'fld-empty': [],
    'fld-unknown': [file({ id: 'f-orphan', name: 'orphan', ext: 'log', kind: 'document' })],
  }, folders)
  it('projects one "file" item per file, skipping empty folders', () => {
    expect(items.map((i) => i.id)).toEqual(['f-shell', 'f-readme', 'f-orphan'])
    expect(items.every((i) => i.type === 'file')).toBe(true)
  })
  it('builds name.ext titles (name only when no ext), folder subtitle, and kind+ext keywords', () => {
    expect(items[0]).toMatchObject({ title: 'Shell.tsx', subtitle: 'Source', keywords: ['code', 'tsx'] })
    expect(items[1]).toMatchObject({ title: 'README', subtitle: 'Source', keywords: ['document'] })
  })
  it('omits the subtitle for a file whose folder is not in the scope list', () => {
    const orphan = items[2]
    expect(orphan?.title).toBe('orphan.log')
    expect(orphan && 'subtitle' in orphan).toBe(false)
  })
})

describe('paletteContextItems', () => {
  const ctx = (over: Partial<ContextItem> & Pick<ContextItem, 'id' | 'kind' | 'title'>): ContextItem => ({
    content: 'body', scope: 'workspace', enabled: true, updatedMs: NOW, ...over,
  })
  const items = paletteContextItems([
    ctx({ id: 'c-rule', kind: 'instruction', title: 'Use British spelling' }),
    ctx({ id: 'c-pin', kind: 'memory', title: 'Prefers dark mode', scope: 'agent-profile',
      agentProfile: 'Researcher', proposed: true }),
  ])
  it('projects one "context" item per item', () => {
    expect(items.map((i) => i.id)).toEqual(['c-rule', 'c-pin'])
    expect(items.every((i) => i.type === 'context')).toBe(true)
  })
  it('builds a "kind · scope" subtitle and folds kind + scope into keywords', () => {
    expect(items[0]).toMatchObject({
      title: 'Use British spelling',
      subtitle: `${CONTEXT_KIND_LABEL.instruction} · This workspace`,
      keywords: [CONTEXT_KIND_LABEL.instruction, 'This workspace'],
    })
  })
  it('surfaces the pinned profile in the scope and a Proposed marker in keywords', () => {
    const pin = items[1]
    expect(pin?.subtitle).toBe(`${CONTEXT_KIND_LABEL.memory} · Pinned to Researcher`)
    expect(pin?.keywords).toEqual([CONTEXT_KIND_LABEL.memory, 'Pinned to Researcher', 'Proposed'])
  })
  it('scope line matches the §11.3 contextScopeLabel for both scopes', () => {
    expect(items[0]?.subtitle?.endsWith(contextScopeLabel({
      id: 'x', kind: 'instruction', title: 't', content: '', scope: 'workspace', enabled: true, updatedMs: NOW,
    }))).toBe(true)
  })
})

describe('paletteWorkspaceItems', () => {
  const ws = (over: Partial<Workspace> & Pick<Workspace, 'id' | 'name' | 'residency'>): Workspace => ({
    tint: 'slate', folderCount: 3, defaultAgent: 'General', defaultModel: 'GPT-4o',
    computerScope: 'none', runningCount: 0, waitingCount: 0, lastActiveMs: NOW, ...over,
  })
  const items = paletteWorkspaceItems([
    ws({ id: 'ws-core', name: 'Core', residency: 'on-device', runningCount: 2, waitingCount: 1, defaultAgent: 'Researcher', defaultModel: 'Llama 3' }),
    ws({ id: 'ws-solo', name: 'Solo', residency: 'hybrid', runningCount: 0, waitingCount: 0 }),
  ])
  it('projects one "workspace" item per workspace', () => {
    expect(items.map((i) => i.id)).toEqual(['ws-core', 'ws-solo'])
    expect(items.every((i) => i.type === 'workspace')).toBe(true)
  })
  it('uses the §12.2 running/waiting activity line as subtitle and folds residency + agent + model into keywords', () => {
    expect(items[0]).toMatchObject({
      title: 'Core',
      subtitle: '2 running · 1 waiting',
      keywords: [WS_RESIDENCY_LABEL['on-device'], 'Researcher', 'Llama 3'],
    })
    // Matches the model's own §12.2 activity line, and a quiet workspace reads "Idle" (never an empty line).
    expect(items[0]?.subtitle).toBe(workspaceActivityLine(
      ws({ id: 'ws-core', name: 'Core', residency: 'on-device', runningCount: 2, waitingCount: 1 }),
    ))
    expect(items[1]?.subtitle).toBe('Idle')
  })
})

describe('paletteSkillItems', () => {
  const skill = (over: Partial<Skill> & Pick<Skill, 'id' | 'name' | 'className'>): Skill => ({
    version: '1.0.0', description: '', slashCommand: '/x', permissions: [], residency: 'on-device',
    source: 'built-in', publisher: 'SXCLAW', verified: true, installed: true, enabledHere: true,
    runsLast30Days: 0, ...over,
  })
  const items = paletteSkillItems([
    skill({ id: 's-summarize', name: 'Summarize', className: 'documents', slashCommand: '/summarize' }),
    skill({ id: 's-shell', name: 'Run shell', className: 'code', slashCommand: '/shell' }),
  ])
  it('projects one "skill" item per skill', () => {
    expect(items.map((i) => i.id)).toEqual(['s-summarize', 's-shell'])
    expect(items.every((i) => i.type === 'skill')).toBe(true)
  })
  it('carries name → title, Capability Class → subtitle, and class+slash-command keywords (§12.2 Skill → Class)', () => {
    expect(items[0]).toMatchObject({
      id: 's-summarize', type: 'skill', title: 'Summarize',
      subtitle: 'Documents', keywords: ['Documents', '/summarize'],
    })
    expect(items[1]).toMatchObject({
      title: 'Run shell', subtitle: 'Code and terminal', keywords: ['Code and terminal', '/shell'],
    })
  })
})

describe('paletteAgentItems', () => {
  const items = paletteAgentItems(BUILTIN_PROFILES)
  it('projects one "agent" item per profile', () => {
    expect(items).toHaveLength(BUILTIN_PROFILES.length)
    expect(items.every((i) => i.type === 'agent')).toBe(true)
    expect(items.map((i) => i.id)).toEqual(BUILTIN_PROFILES.map((p) => p.id))
  })
  it('carries name → title, default-mode subtitle, and mode + Built-in keywords (§12.2 Agent → Default mode)', () => {
    expect(items[0]).toMatchObject({
      id: 'builtin.general', type: 'agent', title: 'General', subtitle: 'Act mode', keywords: ['Act', 'Built-in'],
    })
  })
})

describe('paletteModelItems', () => {
  const providers: ProviderEntry[] = [
    { id: 'p-openai', name: 'OpenAI', kind: 'cloud', connection: 'connected', residency: 'cloud' },
  ]
  const model = (over: Partial<ModelEntry> & Pick<ModelEntry, 'id' | 'providerId' | 'name' | 'residency'>): ModelEntry => ({
    capabilities: [], contextTokens: 8192, ...over,
  })
  const items = paletteModelItems([
    model({ id: 'gpt-4o', providerId: 'p-openai', name: 'GPT-4o', residency: 'cloud' }),
    model({ id: 'llama-3', providerId: 'p-local', name: 'Llama 3', residency: 'on-device', quant: 'Q4_K_M',
      placement: { onGpu: true, backend: 'cuda', gpuLayers: 32, totalLayers: 32, vramGb: 5.2, ramGb: 0.8 } }),
  ], providers)
  it('projects one "model" item per model, keyed by providerId/modelId (the two-param route)', () => {
    expect(items.map((i) => i.id)).toEqual(['p-openai/gpt-4o', 'p-local/llama-3'])
    expect(items.every((i) => i.type === 'model')).toBe(true)
  })
  it('carries name → title, Residency subtitle, and residency+provider keywords (§12.2 Model → Residency)', () => {
    expect(items[0]).toMatchObject({
      id: 'p-openai/gpt-4o', type: 'model', title: 'GPT-4o', subtitle: 'Cloud', keywords: ['Cloud', 'OpenAI'],
    })
  })
  it('appends the placement badge to a local model subtitle, and omits an unknown provider from keywords', () => {
    expect(items[1]).toMatchObject({
      title: 'Llama 3', subtitle: 'On-device · GPU, CUDA', keywords: ['On-device', 'Q4_K_M'],
    })
  })
})

describe('paletteAutomationItems', () => {
  const automation = (over: Partial<Automation> & Pick<Automation, 'id' | 'name' | 'trigger'>): Automation => ({
    task: { intent: '', contextChips: [], mode: 'act', agentId: null, modelId: null },
    delivery: { notify: true, saveToFolder: null, sendSummary: false },
    enabled: true, autopilot: false, timeout: { waitMinutes: 120, onTimeout: 'skip' },
    runOnMissed: true, triggerAvailable: true, runs: [], version: 1, ...over,
  })
  const items = paletteAutomationItems([
    automation({ id: 'a-weekly', name: 'Weekly report', trigger: emptyTrigger('schedule') }),
    automation({ id: 'a-pdf', name: 'PDF triage', enabled: false, autopilot: true,
      trigger: { ...emptyTrigger('folder'), folder: { folder: '~/Downloads', pattern: '*.pdf' } } }),
    automation({ id: 'a-blank', name: '', trigger: emptyTrigger('at-login') }),
  ])
  it('projects one searchable "automation" item per automation', () => {
    expect(items.map((i) => i.id)).toEqual(['a-weekly', 'a-pdf', 'a-blank'])
    expect(items.every((i) => i.type === 'automation')).toBe(true)
  })
  it('carries name → title, trigger-sentence subtitle, and trigger-label + Enabled keywords (§12.2 Automation)', () => {
    expect(items[0]).toMatchObject({
      id: 'a-weekly', type: 'automation', title: 'Weekly report',
      subtitle: 'Every weekday at 09:00', keywords: ['Schedule', 'Enabled'],
    })
  })
  it('marks a disabled autopilot automation and describes its folder trigger', () => {
    expect(items[1]).toMatchObject({
      title: 'PDF triage', subtitle: 'When a file matching *.pdf appears in ~/Downloads',
      keywords: ['Folder change', 'Disabled', 'Autopilot'],
    })
  })
  it('falls back to "Untitled automation" for a blank name, and describes an at-login trigger', () => {
    expect(items[2]?.title).toBe('Untitled automation')
    expect(items[2]?.subtitle).toBe('At login')
  })
})

describe('paletteSettingItems', () => {
  it('projects every settings entry as a typed setting item whose id encodes section::key', () => {
    const items = paletteSettingItems()
    expect(items.length).toBe(settingsPaletteEntries().length)
    expect(items.length).toBeGreaterThan(0)
    for (const item of items) {
      expect(item.type).toBe('setting')
      expect(item.id).toContain('::')
    }
    const uiZoom = items.find((i) => i.id === 'appearance::appearance.uiZoom')
    expect(uiZoom?.title).toBe('UI zoom')
    expect(uiZoom?.subtitle).toBe('Appearance') // §12.2 Setting context line = its section
  })
  it('carries the section label + slug as keywords so the `:` scope matches by section', () => {
    const density = paletteSettingItems().find((i) => i.id.endsWith('::appearance.density'))
    expect(density?.keywords).toContain('Appearance')
    expect(density?.keywords).toContain('appearance')
  })
  it('every projected id round-trips back to its own declared section through resolvePaletteResult', () => {
    for (const item of paletteSettingItems()) {
      const intent = resolvePaletteResult(item.id, 'setting')
      expect(intent.kind).toBe('open-setting')
      if (intent.kind === 'open-setting') {
        expect(SETTINGS_SECTION_ORDER).toContain(intent.section)
        expect(SETTINGS_SECTION_LABEL[intent.section].length).toBeGreaterThan(0)
      }
    }
  })
})

describe('resolvePaletteResult', () => {
  it('opens a task detail for a task result', () => {
    expect(resolvePaletteResult('t-audit', 'task')).toEqual({ kind: 'open-task', taskId: 't-audit' })
  })
  it('opens a skill inspector for a skill result', () => {
    expect(resolvePaletteResult('s-summarize', 'skill')).toEqual({ kind: 'open-skill', skillId: 's-summarize' })
  })
  it('opens a profile editor for an agent result', () => {
    expect(resolvePaletteResult('builtin.general', 'agent')).toEqual({ kind: 'open-agent', profileId: 'builtin.general' })
  })
  it('opens the automation detail for an automation result', () => {
    expect(resolvePaletteResult('auto-weekly-report', 'automation'))
      .toEqual({ kind: 'open-automation', automationId: 'auto-weekly-report' })
  })
  it('opens a model inspector for a model result, splitting providerId/modelId from the composite id', () => {
    expect(resolvePaletteResult('p-openai/gpt-4o', 'model'))
      .toEqual({ kind: 'open-model', providerId: 'p-openai', modelId: 'gpt-4o' })
  })
  it('resolves a malformed model id (no providerId/modelId split) to none', () => {
    for (const id of ['nogap', '/leading', 'trailing/']) {
      expect(resolvePaletteResult(id, 'model')).toEqual({ kind: 'none' })
    }
  })
  it('routes a file result to the Files screen (no per-file route yet)', () => {
    expect(resolvePaletteResult('f-shell', 'file')).toEqual({ kind: 'navigate', screen: 'files' })
  })
  it('delegates action + the Ask SXCLAW fallback to resolvePaletteCommand', () => {
    expect(resolvePaletteResult('go.tasks', 'action')).toEqual({ kind: 'navigate', screen: 'tasks' })
    expect(resolvePaletteResult('ask:sxclaw', 'ask')).toEqual({ kind: 'navigate', screen: 'command' })
  })
  it('opens the hosting section for a setting result (id encodes section::key)', () => {
    expect(resolvePaletteResult('appearance::appearance.uiZoom', 'setting'))
      .toEqual({ kind: 'open-setting', section: 'appearance' })
    expect(resolvePaletteResult('notifications::sound.cue.ping', 'setting'))
      .toEqual({ kind: 'open-setting', section: 'notifications' })
  })
  it('falls back to general for a setting id whose section is unknown, and to none when the id has no delimiter', () => {
    expect(resolvePaletteResult('bogus::whatever', 'setting')).toEqual({ kind: 'open-setting', section: 'general' })
    expect(resolvePaletteResult('nodelim', 'setting')).toEqual({ kind: 'none' })
  })
  it('routes a context result to the Context screen (no per-item route yet — honest best-effort)', () => {
    expect(resolvePaletteResult('ctx-naming', 'context')).toEqual({ kind: 'navigate', screen: 'context' })
  })
  it('routes a workspace result to the Workspaces overview (no live switch — honest best-effort)', () => {
    expect(resolvePaletteResult('ws-core', 'workspace')).toEqual({ kind: 'navigate', screen: 'workspaces' })
  })
  it('resolves every declared ResultType to a real (non-none) action — none is left dead', () => {
    // Regression guard: the shell now projects + resolves ALL declared result types, so none should fall
    // through to {kind:'none'} for a well-formed id. (Malformed ids are covered by the setting/model tests.)
    const idFor: Record<ResultType, string> = {
      action: 'go.tasks', task: 't-1', file: 'f-1', skill: 's-1', setting: 'appearance::appearance.uiZoom',
      agent: 'a-1', model: 'p/m', automation: 'au-1', context: 'c-1', workspace: 'w-1', ask: 'ask:sxclaw',
    }
    for (const type of Object.keys(idFor) as ResultType[]) {
      expect(resolvePaletteResult(idFor[type], type).kind).not.toBe('none')
    }
  })
})

describe('paletteContextLine', () => {
  const result = (over: Partial<PaletteResult> & Pick<PaletteResult, 'id' | 'type'>): PaletteResult => ({
    title: 'Untitled', score: 0, ranges: [], hasPreview: false, isTopHit: false, ...over,
  })
  it('shows an action command its registry Section (§12.2 context line)', () => {
    expect(paletteContextLine(result({ id: 'go.tasks', type: 'action' }))).toBe('Navigate')
    expect(paletteContextLine(result({ id: 'run.stop', type: 'action' }))).toBe('Run control')
    expect(paletteContextLine(result({ id: 'layout.rail', type: 'action' }))).toBe('Layout')
    expect(paletteContextLine(result({ id: 'workspace.switcher', type: 'action' }))).toBe('Workspaces')
  })
  it('gives every registry action command a non-empty Section context line', () => {
    for (const c of COMMAND_REGISTRY) {
      expect(paletteContextLine(result({ id: c.id, type: 'action' }))).toBeTruthy()
    }
  })
  it('shows the Ask SXCLAW row its fixed reassurance', () => {
    expect(paletteContextLine(result({ id: 'ask:sxclaw', type: 'ask' }))).toBe(ASK_CONTEXT_LINE)
    expect(ASK_CONTEXT_LINE).toBe('Ask mode: changes nothing')
  })
  it('passes through the subtitle the item projection built for tasks + files + skills + agents + models + automations', () => {
    expect(paletteContextLine(result({ id: 't-1', type: 'task', subtitle: 'Core Platform · 2m ago' })))
      .toBe('Core Platform · 2m ago')
    expect(paletteContextLine(result({ id: 'f-1', type: 'file', subtitle: 'Source' }))).toBe('Source')
    expect(paletteContextLine(result({ id: 's-1', type: 'skill', subtitle: 'Documents' }))).toBe('Documents')
    expect(paletteContextLine(result({ id: 'a-1', type: 'agent', subtitle: 'Act mode' }))).toBe('Act mode')
    expect(paletteContextLine(result({ id: 'p/m', type: 'model', subtitle: 'On-device · GPU, CUDA' })))
      .toBe('On-device · GPU, CUDA')
    expect(paletteContextLine(result({ id: 'au-1', type: 'automation', subtitle: 'Every weekday at 09:00' })))
      .toBe('Every weekday at 09:00')
  })
  it('returns undefined when there is no honest secondary line (no subtitle, unknown action id)', () => {
    expect(paletteContextLine(result({ id: 'f-1', type: 'file' }))).toBeUndefined()
    expect(paletteContextLine(result({ id: 'not.a.command', type: 'action' }))).toBeUndefined()
    expect(paletteContextLine(result({ id: 'not.a.command', type: 'action', subtitle: 'x' }))).toBe('x')
  })
})

describe('paletteAlternateLabel', () => {
  const ALL_TYPES: ResultType[] = [
    'action', 'task', 'file', 'skill', 'setting', 'agent', 'model', 'automation', 'context', 'workspace', 'ask',
  ]
  it('advertises NO §12.2 Ctrl+Enter alternate the additive shell cannot perform (every type → null)', () => {
    // Honesty rule: the footer must not promise an alternate the shell would silently ignore, so until a real
    // alternate is wired every type resolves to null (→ <Palette> drops its Ctrl+Enter hint).
    for (const t of ALL_TYPES) expect(paletteAlternateLabel(t)).toBeNull()
  })
})
