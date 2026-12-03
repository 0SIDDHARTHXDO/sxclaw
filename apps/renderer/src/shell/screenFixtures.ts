// Deterministic demo fixtures for mounting the built PRD screens into the Aperture Shell Stage
// (§4.5). Every screen component is presentational — data + callbacks arrive as props — so the
// shell needs valid, typed sample data to render them. These fixtures are DETERMINISTIC: a fixed
// NOW constant (no Date.now / Math.random, per the repo determinism rule) so renders are stable
// and testable. They are demo data for the additive Aperture shell only; real feeds replace them
// when the runtime wiring lands. One exported const per screen, plus the shared NOW.
import type { ContextItem } from '../files/contextModel'
import type { Workspace } from '../workspaces/workspacesModel'
import type { Task } from '../tasks/taskModel'
import type { Skill } from '../skills/skillsModel'
import type { WorkspaceRef } from '../skills/PermissionReviewModal'
import type { FolderScope, FileItem } from '../files/filesModel'
import type {
  ProviderEntry, ModelEntry, LocalCompute, RoleDefault, OsPlatform,
} from '../models/modelsModel'
import type { CustodyState } from '../aperture/custodyModel'
import type { DisplayInput } from '../computer/displayArrangementModel'
import type { AccessScope, AlwaysAskKey, SafetyToggleKey } from '../computer/safetyModel'
import type { AppEntry } from '../computer/appAccessModel'
import type {
  PermissionStatus, OsPlatform as ComputerOsPlatform,
} from '../computer/osPermissionModel'
import type { ReadoutInput } from '../command/sectionsModel'
import type { ContextWorkspace } from '../command/ContextRow'
import type { Model } from '../command/modelSelectorModel'
import type { AgentProfile } from '../command/composerModel'
import { BUILTIN_PROFILES, type AgentProfile as AgentEditorProfile } from '../agents/agentsModel'
import type { AgentRowModelRef } from '../agents/AgentRow'
import { sampleAutomations, type Automation } from '../automations/automationsModel'
import type { AutomationSentenceRef } from '../automations/AutomationSentence'
import type { InspectorContentData } from './inspectorContentModel'
import { applyEvents, emptyRunStore, type AgentEvent, type RunStore, type Id } from '../runtime'

/** Fixed "now" for every fixture (2023-11-14T22:13:20Z). Keeps relative-time renders stable. */
export const FIXTURE_NOW = 1_700_000_000_000

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

// ---- Context screen (§11.3) --------------------------------------------------------------------
export const FIXTURE_CONTEXT_ITEMS: readonly ContextItem[] = [
  {
    id: 'ctx-naming', kind: 'instruction', title: 'Use British spelling in prose',
    content: 'Prefer "colour", "behaviour", "organise" in docs and UI copy.',
    scope: 'workspace', enabled: true, updatedMs: FIXTURE_NOW - 2 * DAY,
    lastUsedMs: FIXTURE_NOW - 3 * HOUR, lastUsedByTask: 'Draft release notes',
  },
  {
    id: 'ctx-stack', kind: 'fact', title: 'Primary stack',
    content: 'Electron + React 19 + TypeScript strict. Vitest for tests.',
    scope: 'workspace', enabled: true, updatedMs: FIXTURE_NOW - 5 * DAY,
    lastUsedMs: FIXTURE_NOW - 1 * DAY,
  },
  {
    id: 'ctx-note', kind: 'note', title: 'Release cadence',
    content: 'We cut a build at the close of every milestone, not on a calendar.',
    scope: 'workspace', enabled: false, updatedMs: FIXTURE_NOW - 8 * DAY,
  },
  {
    id: 'ctx-mem', kind: 'memory', title: 'Owner prefers concise summaries',
    content: 'Proposed after "Audit auth flow": keep end-of-task summaries to a few sentences.',
    scope: 'agent-profile', agentProfile: 'Builder', enabled: true, proposed: true,
    updatedMs: FIXTURE_NOW - 1 * HOUR,
  },
]

// ---- Workspaces screen (§11.4) -----------------------------------------------------------------
export const FIXTURE_WORKSPACES: readonly Workspace[] = [
  {
    id: 'ws-core', name: 'Core Platform', tint: 'volt', folderCount: 6, residency: 'on-device',
    defaultAgent: 'Builder', defaultModel: 'Opus 4.8', computerScope: 'apps',
    runningCount: 2, waitingCount: 1, lastActiveMs: FIXTURE_NOW - 4 * MIN, preset: 'balanced',
  },
  {
    id: 'ws-research', name: 'Research', tint: 'iris', folderCount: 3, residency: 'hybrid',
    defaultAgent: 'Researcher', defaultModel: 'Sonnet 5', computerScope: 'none',
    runningCount: 0, waitingCount: 0, lastActiveMs: FIXTURE_NOW - 2 * HOUR, preset: 'careful',
  },
  {
    id: 'ws-ops', name: 'Ops & Releases', tint: 'signal', folderCount: 9, residency: 'on-device',
    defaultAgent: 'Analyst', defaultModel: 'Haiku 4.5', computerScope: 'full',
    runningCount: 1, waitingCount: 0, lastActiveMs: FIXTURE_NOW - 1 * DAY, preset: 'trusted',
    offlineFolderCount: 2,
  },
]

/** Shared workspace id used by the tasks fixture (matches the first workspace). */
export const FIXTURE_WORKSPACE_ID = 'ws-core'

/** Lightweight {id,name} refs for the Skills install target picker. */
export const FIXTURE_WORKSPACE_REFS: WorkspaceRef[] = [
  { id: 'ws-core', name: 'Core Platform' },
  { id: 'ws-research', name: 'Research' },
  { id: 'ws-ops', name: 'Ops & Releases' },
]

// ---- Tasks screen (§11.1) ----------------------------------------------------------------------
export const FIXTURE_TASKS: readonly Task[] = [
  {
    id: 't-audit', title: 'Audit auth flow', state: 'running', workspaceId: 'ws-core',
    workspaceName: 'Core Platform', workspaceTint: 'volt', model: 'Opus 4.8', residency: 'on-device',
    outputCount: 3, hadError: false, createdAt: FIXTURE_NOW - 40 * MIN, updatedAt: FIXTURE_NOW - 2 * MIN,
    step: { index: 4, total: 7, label: 'Checking token refresh path' }, progress: 0.57,
  },
  {
    id: 't-docs', title: 'Draft release notes', state: 'needs-you', workspaceId: 'ws-core',
    workspaceName: 'Core Platform', workspaceTint: 'volt', model: 'Sonnet 5', residency: 'used-cloud',
    outputCount: 1, hadError: false, createdAt: FIXTURE_NOW - 3 * HOUR, updatedAt: FIXTURE_NOW - 10 * MIN,
    question: 'Should the changelog include the internal tier controller?',
  },
  {
    id: 't-reindex', title: 'Reindex workspace', state: 'scheduled', workspaceId: 'ws-core',
    workspaceName: 'Core Platform', workspaceTint: 'volt', residency: 'on-device',
    outputCount: 0, hadError: false, createdAt: FIXTURE_NOW - 1 * DAY, updatedAt: FIXTURE_NOW - 1 * DAY,
    scheduledFor: FIXTURE_NOW + 2 * HOUR,
  },
  {
    id: 't-migrate', title: 'Migrate settings store', state: 'done', workspaceId: 'ws-core',
    workspaceName: 'Core Platform', workspaceTint: 'volt', model: 'Opus 4.8', residency: 'on-device',
    outputCount: 5, hadError: false, createdAt: FIXTURE_NOW - 6 * HOUR, updatedAt: FIXTURE_NOW - 90 * MIN,
    finishedAt: FIXTURE_NOW - 90 * MIN, durationMs: 42 * MIN,
  },
  {
    id: 't-probe', title: 'Probe flaky GPU path', state: 'failed', workspaceId: 'ws-core',
    workspaceName: 'Core Platform', workspaceTint: 'volt', model: 'Haiku 4.5', residency: 'on-device',
    outputCount: 2, hadError: true, createdAt: FIXTURE_NOW - 5 * HOUR, updatedAt: FIXTURE_NOW - 4 * HOUR,
    finishedAt: FIXTURE_NOW - 4 * HOUR, failureReason: 'Renderer lost the GPU context twice',
  },
]

// ---- Skills screen (§11.2) ---------------------------------------------------------------------
export const FIXTURE_SKILLS: Skill[] = [
  {
    id: 'sk-webresearch', name: 'Web Research', version: '2.1.0', className: 'browser',
    description: 'Searches the web and summarises sources with citations.',
    slashCommand: '/research', permissions: ['network', 'read-files'], residency: 'cloud',
    source: 'verified', publisher: 'SXCLAW', verified: true, installed: true, enabledHere: true,
    runsLast30Days: 42, lastUsedMs: FIXTURE_NOW - 3 * HOUR,
  },
  {
    id: 'sk-refactor', name: 'Refactor Assistant', version: '1.4.2', className: 'code',
    description: 'Applies mechanical refactors across a codebase with a preview diff.',
    slashCommand: '/refactor', permissions: ['read-files', 'write-files'], residency: 'on-device',
    source: 'built-in', publisher: 'SXCLAW', verified: true, installed: true, enabledHere: true,
    runsLast30Days: 17, lastUsedMs: FIXTURE_NOW - 1 * DAY, updateAvailable: true,
    wantsNewPermission: 'network access to registry.npmjs.org',
  },
  {
    id: 'sk-invoices', name: 'Invoice Parser', version: '0.9.0', className: 'documents',
    description: 'Extracts line items and totals from PDF invoices.',
    slashCommand: '/invoices', permissions: ['read-files'], residency: 'on-device',
    source: 'community', publisher: 'ledger-tools', verified: false, installed: true, enabledHere: false,
    runsLast30Days: 3, lastUsedMs: FIXTURE_NOW - 9 * DAY,
  },
  {
    id: 'sk-inbox', name: 'Inbox Triage', version: '3.0.1', className: 'email',
    description: 'Sorts and drafts replies for a connected mailbox.',
    slashCommand: '/inbox', permissions: ['read-files', 'sends-messages', 'network'], residency: 'cloud',
    source: 'yours', publisher: 'You', verified: false, installed: false, enabledHere: false,
    runsLast30Days: 0,
  },
]

// ---- Files screen (§11.3) ----------------------------------------------------------------------
export const FIXTURE_FOLDERS: readonly FolderScope[] = [
  {
    id: 'fld-src', name: 'Source', path: 'C:\\work\\core\\src', access: 'read-write',
    index: { status: 'done', indexed: 12_800, total: 12_800 }, residency: 'on-device', exclusions: ['node_modules', 'dist'],
  },
  {
    id: 'fld-docs', name: 'Docs', path: 'C:\\work\\core\\docs', access: 'read',
    index: { status: 'indexing', indexed: 4_210, total: 12_800 }, residency: 'on-device', exclusions: [],
  },
  {
    id: 'fld-assets', name: 'Assets', path: 'D:\\shared\\assets', access: 'read',
    index: { status: 'queued' }, residency: 'cloud', exclusions: ['*.tmp'], offline: true,
  },
]
export const FIXTURE_FILES_BY_FOLDER: Record<string, readonly FileItem[]> = {
  'fld-src': [
    {
      id: 'f-shell', name: 'Shell', ext: 'tsx', kind: 'code', sizeBytes: 12_480,
      modifiedMs: FIXTURE_NOW - 20 * MIN, usedByCount: 4, access: 'read-write',
      writtenBy: { taskId: 't-audit', taskTitle: 'Audit auth flow' },
    },
    {
      id: 'f-router', name: 'routerModel', ext: 'ts', kind: 'code', sizeBytes: 8_190,
      modifiedMs: FIXTURE_NOW - 2 * HOUR, usedByCount: 2, access: 'read-write',
    },
  ],
  'fld-docs': [
    {
      id: 'f-prd', name: 'SXCLAW PRD', ext: 'md', kind: 'document', sizeBytes: 402_110,
      modifiedMs: FIXTURE_NOW - 1 * DAY, usedByCount: 9, access: 'read',
    },
    {
      id: 'f-budget', name: 'perf-budgets', ext: 'csv', kind: 'spreadsheet', sizeBytes: 3_240,
      modifiedMs: FIXTURE_NOW - 3 * DAY, usedByCount: 1, access: 'read', indexing: true,
    },
  ],
  'fld-assets': [],
}

// ---- Models screen (§11.6) ---------------------------------------------------------------------
export const FIXTURE_OS_PLATFORM: OsPlatform = 'win32'
export const FIXTURE_PROVIDERS: readonly ProviderEntry[] = [
  { id: 'p-anthropic', name: 'Anthropic', kind: 'cloud', connection: 'connected', residency: 'cloud', managed: true },
  { id: 'p-local', name: 'On-device (llama.cpp)', kind: 'on-device', connection: 'connected', residency: 'on-device', managed: true },
  { id: 'p-endpoint', name: 'Team endpoint', kind: 'endpoint', connection: 'unreachable', residency: 'local-network' },
]
export const FIXTURE_MODELS: readonly ModelEntry[] = [
  {
    id: 'm-opus', providerId: 'p-anthropic', name: 'Opus 4.8', residency: 'cloud',
    capabilities: ['tools', 'vision', 'reasoning', 'long-context'], contextTokens: 200_000,
    maxContextTokens: 200_000, isDefaultFor: ['reasoning'],
  },
  {
    id: 'm-haiku', providerId: 'p-anthropic', name: 'Haiku 4.5', residency: 'cloud',
    capabilities: ['tools', 'vision'], contextTokens: 200_000, isDefaultFor: ['vision'],
  },
  {
    id: 'm-qwen', providerId: 'p-local', name: 'Qwen2.5 14B', quant: 'Q4_K_M', residency: 'on-device',
    capabilities: ['tools', 'long-context'], contextTokens: 32_768, layerCount: 48,
    sizeBytes: 8_900_000_000,
  },
  {
    id: 'm-embed', providerId: 'p-local', name: 'nomic-embed-text', residency: 'on-device',
    capabilities: [], contextTokens: 8_192, isDefaultFor: ['embeddings'],
  },
]
export const FIXTURE_COMPUTE: LocalCompute = {
  hasGpu: true, gpuName: 'NVIDIA RTX 4070', vramUsedGb: 5.2, vramTotalGb: 12,
  ramUsedGb: 18.4, ramTotalGb: 64, backend: 'cuda', status: 'idle',
}
export const FIXTURE_ROLES: readonly RoleDefault[] = [
  { role: 'reasoning', primaryModelId: 'm-opus', fallbackModelIds: ['m-qwen'] },
  { role: 'vision', primaryModelId: 'm-haiku', fallbackModelIds: [] },
  { role: 'embeddings', primaryModelId: 'm-embed', fallbackModelIds: [] },
]

// ---- Computer screen (§11.2) -------------------------------------------------------------------
export const FIXTURE_CUSTODY: CustodyState = 'ready'
export const FIXTURE_COMPUTER_PLATFORM: ComputerOsPlatform = 'windows'
export const FIXTURE_DISPLAYS: readonly DisplayInput[] = [
  { id: 'disp-1', name: 'Built-in display', bounds: { x: 0, y: 0, width: 2560, height: 1440 }, primary: true },
  { id: 'disp-2', name: 'External 4K', bounds: { x: 2560, y: 0, width: 3840, height: 2160 } },
]
export const FIXTURE_SCOPE: AccessScope = 'ask-first'
export const FIXTURE_ALWAYS_ASK: Record<AlwaysAskKey, boolean> = {
  'password-fields': true,
  purchases: true,
  'sending-messages': true,
  'deleting-files': true,
  'system-settings': false,
  'installing-software': true,
}
export const FIXTURE_SAFETY_TOGGLES: Record<SafetyToggleKey, boolean> = {
  'pause-on-touch': true,
  'show-each-action': true,
  'hide-sensitive-fields': true,
}
export const FIXTURE_ACTION_GAP_MS = 800
export const FIXTURE_APPS: readonly AppEntry[] = [
  { id: 'app-browser', name: 'Chrome', level: 'ask-each-time', residency: 'cloud', lastUsed: '2 h ago' },
  { id: 'app-editor', name: 'VS Code', level: 'allowed-during-runs', residency: 'local', lastUsed: '4 min ago' },
  { id: 'app-vault', name: '1Password', level: 'not-allowed', residency: 'local' },
]
export const FIXTURE_PERMISSION_STATUSES: Record<string, PermissionStatus> = {
  screen: 'granted',
  accessibility: 'granted',
  input: 'pending',
}

// ---- Command Center (§9) -----------------------------------------------------------------------
export const FIXTURE_READOUT: ReadoutInput = {
  workspaceName: 'Core Platform', workspaceTint: 'volt', residency: 'local',
  computerAccess: 'ready', runningCount: 2,
}
export const FIXTURE_CC_WORKSPACE: ContextWorkspace = {
  id: 'ws-core', name: 'Core Platform', tint: 'var(--tint-volt)',
}
export const FIXTURE_CC_MODELS: Model[] = [
  {
    id: 'm-opus', name: 'Opus 4.8', provider: 'anthropic', providerLabel: 'Anthropic',
    residency: 'cloud', contextWindow: 200_000, tokensPerSecond: 68, status: 'connected', vision: true,
  },
  {
    id: 'm-qwen', name: 'Qwen2.5 14B', provider: 'local', providerLabel: 'On-device',
    residency: 'local', contextWindow: 32_768, tokensPerSecond: 42, status: 'available',
  },
]
export const FIXTURE_CC_AGENTS: AgentProfile[] = [
  { id: 'ag-builder', name: 'Builder' },
  { id: 'ag-researcher', name: 'Researcher' },
  { id: 'ag-analyst', name: 'Analyst' },
]

// ---- Mission Control / Run (§10) ---------------------------------------------------------------
// A fully-seeded, DETERMINISTIC demo run so the `run` route renders a real Mission Control (Run
// Header, Step Track, Completion Summary, Outputs tray, "What changed", Timeline Scrubber) instead
// of an empty store. It is built the PRODUCTION way — a fixed AgentEvent stream (§16.3) folded
// through the runtime's own `applyEvents`; no dev/mock-runtime is imported, so nothing here can
// reach a production runtime path. A COMPLETED run is used on purpose: terminal runs freeze their
// clock at the last event (elapsedMs pins to lastEventAtMs), so the header duration ("Done in
// 6m 12s") stays deterministic — a live run would read Date.now() and drift.
export const FIXTURE_RUN_ID: Id = 'run-demo'

/** ISO timestamp from a fixed epoch — pure (no Date.now), so the whole stream is reproducible. */
const isoAt = (ms: number): string => new Date(ms).toISOString()
/** The run began 8 min before FIXTURE_NOW and finished 6m 12s later (108 s before "now"). */
const RUN_START = FIXTURE_NOW - 8 * MIN

// Every AgentEvent minus the shared Base envelope (runId/taskId/workspaceId/seq/at), distributed
// across the union so each variant keeps its own field checking at the call site.
type BaseKey = 'runId' | 'taskId' | 'workspaceId' | 'seq' | 'at'
type RunEventBody<E = AgentEvent> = E extends unknown ? Omit<E, BaseKey> : never

function buildDemoRunStore(): RunStore {
  const base = { runId: FIXTURE_RUN_ID, taskId: 't-audit', workspaceId: 'ws-core' }
  const events: AgentEvent[] = []
  let seq = 0
  // Append one event: `seq` auto-increments (contiguous, per §16.3 rule 1), `at` is derived from a
  // fixed offset (seconds) after RUN_START, and the variant body carries the rest.
  const add = (offsetSec: number, body: RunEventBody): void => {
    events.push({ ...base, seq: seq++, at: isoAt(RUN_START + offsetSec * 1000), ...body } as AgentEvent)
  }
  const P = 'C:\\work\\core\\src\\auth\\'

  add(0, { type: 'run.started', mode: 'act', modelId: 'm-opus', profileId: 'ag-builder', origin: 'composer' })
  add(2, { type: 'message.agent', messageId: 'msg-1', delta: 'Auditing the auth flow — mapping the token lifecycle first.', final: true })
  add(3, { type: 'plan.proposed', steps: [
    { stepId: 's1', title: 'Map the token lifecycle', rationale: 'Read the client + store to see how tokens are issued and refreshed.' },
    { stepId: 's2', title: 'Trace the silent-refresh path', rationale: 'Follow the 401 retry to find where the guard is (not) re-armed.' },
    { stepId: 's3', title: 'Add a regression test', rationale: 'Reproduce the race before changing behaviour.' },
    { stepId: 's4', title: 'Patch the refresh guard', rationale: 'Re-arm the guard inside the retry path.' },
    { stepId: 's5', title: 'Run the suite and report', rationale: 'Confirm lint + auth tests pass, open a PR.' },
  ] })
  add(4, { type: 'custody.changed', custody: 'agent', displayIds: ['disp-1'] })

  // Step 1 — read-only exploration (dots, no committed effects).
  add(6, { type: 'step.started', stepId: 's1', index: 0, total: 5 })
  add(8, { type: 'action.started', actionId: 'a1', stepId: 's1', kind: 'read', target: { label: 'authClient.ts', app: 'Files', path: `${P}authClient.ts` }, residency: 'local', destructive: false })
  add(11, { type: 'action.completed', actionId: 'a1', durationMs: 900 })
  add(13, { type: 'action.started', actionId: 'a2', stepId: 's1', kind: 'read', target: { label: 'tokenStore.ts', app: 'Files', path: `${P}tokenStore.ts` }, residency: 'local', destructive: false })
  add(16, { type: 'action.completed', actionId: 'a2', durationMs: 700 })
  add(18, { type: 'step.completed', stepId: 's1', status: 'done' })

  // Step 2 — one cloud navigate (page visited) + a read; egress recorded.
  add(28, { type: 'step.started', stepId: 's2', index: 1, total: 5 })
  add(31, { type: 'action.started', actionId: 'a3', stepId: 's2', kind: 'navigate', target: { label: 'OAuth 2.0 refresh (RFC 6749 §6)', url: 'https://www.rfc-editor.org/rfc/rfc6749#section-6' }, residency: 'cloud', destructive: false })
  add(33, { type: 'action.committed', actionId: 'a3' })
  add(35, { type: 'action.completed', actionId: 'a3', durationMs: 1200 })
  add(36, { type: 'egress', bytes: 82_140, destination: 'rfc-editor.org', modelId: 'm-opus' })
  add(40, { type: 'action.started', actionId: 'a4', stepId: 's2', kind: 'read', target: { label: 'refreshGuard.ts', app: 'Files', path: `${P}refreshGuard.ts` }, residency: 'local', destructive: false })
  add(44, { type: 'action.completed', actionId: 'a4', durationMs: 600 })
  add(46, { type: 'message.agent', messageId: 'msg-2', delta: '\nFound it: the guard is never re-armed after a 401 retry, so a second in-flight request can use a stale token.', final: false })
  add(55, { type: 'step.completed', stepId: 's2', status: 'done' })

  // Step 3 — write the test (file changed) + checkpoint.
  add(70, { type: 'step.started', stepId: 's3', index: 2, total: 5 })
  add(74, { type: 'action.started', actionId: 'a5', stepId: 's3', kind: 'write', target: { label: 'refreshGuard.test.ts', app: 'Files', path: `${P}refreshGuard.test.ts` }, residency: 'local', destructive: true })
  add(78, { type: 'action.committed', actionId: 'a5' })
  add(95, { type: 'action.completed', actionId: 'a5', durationMs: 1500 })
  add(98, { type: 'checkpoint.created', checkpointId: 'cp-1', stepId: 's3', filesChanged: 1 })
  add(100, { type: 'step.completed', stepId: 's3', status: 'done' })

  // Step 4 — patch (file changed) + lint (command run) + checkpoint.
  add(120, { type: 'step.started', stepId: 's4', index: 3, total: 5 })
  add(126, { type: 'action.started', actionId: 'a6', stepId: 's4', kind: 'write', target: { label: 'refreshGuard.ts', app: 'Files', path: `${P}refreshGuard.ts` }, residency: 'local', destructive: true })
  add(130, { type: 'action.committed', actionId: 'a6' })
  add(150, { type: 'action.completed', actionId: 'a6', durationMs: 1100 })
  add(155, { type: 'action.started', actionId: 'a7', stepId: 's4', kind: 'command', target: { label: 'npm run lint', app: 'Terminal' }, residency: 'local', destructive: false })
  add(158, { type: 'action.committed', actionId: 'a7' })
  add(185, { type: 'action.completed', actionId: 'a7', durationMs: 2100 })
  add(188, { type: 'checkpoint.created', checkpointId: 'cp-2', stepId: 's4', filesChanged: 2 })
  add(190, { type: 'step.completed', stepId: 's4', status: 'done' })

  // Step 5 — run tests (command), fill the PR field (field filled), post telemetry (request sent).
  add(210, { type: 'step.started', stepId: 's5', index: 4, total: 5 })
  add(214, { type: 'action.started', actionId: 'a8', stepId: 's5', kind: 'command', target: { label: 'npm run test -- auth', app: 'Terminal' }, residency: 'local', destructive: false })
  add(218, { type: 'action.committed', actionId: 'a8' })
  add(300, { type: 'action.completed', actionId: 'a8', durationMs: 6200 })
  add(305, { type: 'action.started', actionId: 'a9', stepId: 's5', kind: 'type', target: { label: 'PR description', app: 'Chrome' }, residency: 'cloud', destructive: false })
  add(308, { type: 'action.committed', actionId: 'a9' })
  add(315, { type: 'action.completed', actionId: 'a9', durationMs: 800 })
  add(320, { type: 'action.started', actionId: 'a10', stepId: 's5', kind: 'request', target: { label: 'POST /api/runs/telemetry', url: 'https://api.internal/telemetry' }, residency: 'lan', destructive: true })
  add(323, { type: 'action.committed', actionId: 'a10' })
  add(330, { type: 'action.completed', actionId: 'a10', durationMs: 400 })
  add(332, { type: 'egress', bytes: 12_480, destination: 'api.internal' })
  add(345, { type: 'step.completed', stepId: 's5', status: 'done' })

  // End — hand the computer back, then complete with outputs + a multi-line summary.
  add(360, { type: 'custody.changed', custody: 'off', displayIds: [] })
  add(372, { type: 'run.completed',
    outputs: [
      { outputId: 'o1', kind: 'file', label: 'refreshGuard.ts', path: `${P}refreshGuard.ts` },
      { outputId: 'o2', kind: 'file', label: 'refreshGuard.test.ts', path: `${P}refreshGuard.test.ts` },
      { outputId: 'o3', kind: 'text', label: 'Audit summary' },
      { outputId: 'o4', kind: 'link', label: 'PR #482 — Fix silent token refresh', url: 'https://git.internal/core/pull/482' },
    ],
    summary: [
      'The auth flow refreshes tokens silently, but the refresh guard was never re-armed after a',
      '401 retry — so a second concurrent request could slip through with a stale token.',
      '',
      'I added a regression test that reproduces the race, then patched refreshGuard.ts to re-arm',
      'the guard inside the retry path. Lint and the auth suite pass.',
      '',
      'Recommend cherry-picking this onto the 2.0 release branch before the next build.',
    ].join('\n'),
  })

  return applyEvents(emptyRunStore(), events)
}

/** A seeded, deterministic completed run (see the note above). */
export const FIXTURE_RUN_STORE: RunStore = buildDemoRunStore()

// ---- Singular detail routes (§11.5–§11.8) ------------------------------------------------------
// The router treats task/automation/skill/model/agent as full screens. Four of the five have a
// real single-entity component (ModelInspector §11.6, SkillInspector §11.2, AgentProfileEditor
// §11.7, AutomationDetail §11.8); we mount each into its Stage route with a deterministic fixture
// so the route renders the real surface instead of the placeholder. `task` has no single-task
// screen (only TaskBoard/TaskCard/TaskRow), so it honestly stays on the placeholder for now.

/** First element of a non-empty literal fixture, definite-typed (satisfies noUncheckedIndexedAccess). */
function first<T>(arr: readonly T[], what: string): T {
  const v = arr[0]
  if (v === undefined) throw new Error(`empty fixture: ${what}`)
  return v
}

// model → ModelInspector: the flagship cloud model + its provider (ModelInspector accepts null).
export const FIXTURE_MODEL_DETAIL: ModelEntry | null = FIXTURE_MODELS[0] ?? null
export const FIXTURE_MODEL_DETAIL_PROVIDER: ProviderEntry | undefined =
  FIXTURE_PROVIDERS.find((p) => p.id === FIXTURE_MODEL_DETAIL?.providerId)

// skill → SkillInspector: the first installed skill.
export const FIXTURE_SKILL_DETAIL: Skill = first(FIXTURE_SKILLS, 'skills')

// agent → AgentProfileEditor: a built-in profile (read-only) plus the model refs the editor lists.
export const FIXTURE_AGENT_PROFILE: AgentEditorProfile = first(BUILTIN_PROFILES, 'agents')
export const FIXTURE_AGENT_MODEL_REFS: readonly AgentRowModelRef[] = FIXTURE_MODELS.map((m) => ({
  id: m.id,
  name: m.name,
}))

// automation → AutomationDetail: the sample automations (deterministic at FIXTURE_NOW; ids are stable regardless
// of `now` — only run timestamps shift), the first of which backs the singular detail fallback.
export const FIXTURE_AUTOMATIONS: readonly Automation[] = sampleAutomations(FIXTURE_NOW)
export const FIXTURE_AUTOMATION: Automation = first(FIXTURE_AUTOMATIONS, 'automations')
export const FIXTURE_AUTOMATION_AGENT_REFS: readonly AutomationSentenceRef[] = FIXTURE_CC_AGENTS.map(
  (a) => ({ id: a.id, name: a.name }),
)
export const FIXTURE_AUTOMATION_MODEL_REFS: readonly AutomationSentenceRef[] = FIXTURE_MODELS.map(
  (m) => ({ id: m.id, name: m.name }),
)

// ---- Shell Inspector content (§4.7/§4.8) -------------------------------------------------------
// One deterministic bundle feeding the shell Inspector's per-tab body: the current selection's
// domain object for each kind (workspace/context, model, skill, file, run). The shell reads only the
// slice matching the active selection kind. Optional fields use conditional spreads so nothing is
// ever explicitly `undefined` (exactOptionalPropertyTypes).
const FIRST_WORKSPACE = FIXTURE_WORKSPACES[0]
const FIRST_SRC_FILE = FIXTURE_FILES_BY_FOLDER['fld-src']?.[0]

export const FIXTURE_INSPECTOR_DATA: InspectorContentData = {
  nowMs: FIXTURE_NOW,
  contextCount: FIXTURE_CONTEXT_ITEMS.filter((c) => c.enabled).length,
  model: FIXTURE_MODEL_DETAIL,
  skill: FIXTURE_SKILL_DETAIL,
  run: { store: FIXTURE_RUN_STORE, runId: FIXTURE_RUN_ID, objective: 'Audit auth flow' },
  ...(FIXTURE_MODEL_DETAIL_PROVIDER !== undefined ? { provider: FIXTURE_MODEL_DETAIL_PROVIDER } : {}),
  ...(FIRST_WORKSPACE !== undefined
    ? {
        workspace: {
          name: FIRST_WORKSPACE.name,
          residency: FIRST_WORKSPACE.residency,
          defaultAgent: FIRST_WORKSPACE.defaultAgent,
          defaultModel: FIRST_WORKSPACE.defaultModel,
          folderCount: FIRST_WORKSPACE.folderCount,
        },
      }
    : {}),
  ...(FIRST_SRC_FILE !== undefined ? { file: { item: FIRST_SRC_FILE, folderName: 'Source' } } : {}),
}







