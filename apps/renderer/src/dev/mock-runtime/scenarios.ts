// Mock-runtime Command Center scenarios (PRD §16.5). Dev-only, deterministic seed data: the
// seven §16.5 scenarios expressed as Command Center snapshots (the five sections + system
// readout each surfaces on the default screen), so §9 can be built and demoed before the agent
// runtime and its timed-event replay (§16.3, M6) exist. Pure + DOM-free (node vitest env);
// Recent finish times derive from a passed-in `nowMs`, so the module is deterministic (no
// Date.now). Never imported by production paths.
import type {
  NeedsYouItem, QuickStartItem, ReadinessItem, ReadoutInput, RecentItem, RunningItem,
} from '../../command/sectionsModel'

/** The seven §16.5 scenarios, in PRD table order. */
export type ScenarioId =
  | 'organise-downloads'
  | 'expense-form'
  | 'flaky-browser'
  | 'long-run'
  | 'stress'
  | 'takeover'
  | 'offline-model'

export const SCENARIO_IDS: readonly ScenarioId[] = [
  'organise-downloads', 'expense-form', 'flaky-browser', 'long-run', 'stress', 'takeover', 'offline-model',
]

/** The Command Center data one scenario surfaces (a subset of CommandCenterProps). */
export interface CommandSnapshot {
  readout: ReadoutInput
  needsYou: NeedsYouItem[]
  running: RunningItem[]
  recent: RecentItem[]
  quickStarts: QuickStartItem[]
  readiness: ReadinessItem[]
}

/** Scenario metadata mirroring the §16.5 table. */
export interface ScenarioMeta {
  title: string
  exercises: string
}

export const SCENARIO_META: Record<ScenarioId, ScenarioMeta> = {
  'organise-downloads': { title: 'Organise downloads', exercises: 'Happy path: plan of 5 steps, 40 file actions, checkpoint, completion with outputs' },
  'expense-form': { title: 'Expense form', exercises: 'Computer control, custody, an email approval, hand-back' },
  'flaky-browser': { title: 'Flaky browser', exercises: 'Automatic retries, a final failure, Retry from checkpoint' },
  'long-run': { title: 'Long run', exercises: '1,000 actions across 30 steps (memory and virtualisation)' },
  stress: { title: 'Stress', exercises: '50 events per second for 60 s (frame budget)' },
  takeover: { title: 'Takeover', exercises: 'The user takes over mid-run, then hands back' },
  'offline-model': { title: 'Offline model', exercises: 'Cloud model unreachable, fallback to on-device' },
}

// Readable finish offsets for Recent's relative times.
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

/** Build the Command Center snapshot for one scenario. `nowMs` anchors Recent's relative
 *  times, so the same `nowMs` always yields identical data (deterministic). */
export function buildScenario(id: ScenarioId, nowMs: number): CommandSnapshot {
  switch (id) {
    case 'organise-downloads':
      return {
        readout: { workspaceName: 'Personal', workspaceTint: 'volt', residency: 'local', computerAccess: 'ready', runningCount: 1 },
        needsYou: [],
        running: [
          { id: 'od-run-1', title: 'Organise my Downloads folder', step: 4, totalSteps: 5, stepLabel: 'Sorting files into folders', progress: 0.82, elapsedSeconds: 143, holdsComputer: false, state: 'executing' },
        ],
        recent: [
          { id: 'od-rec-1', title: 'Clean up the Desktop', state: 'completed', outputCount: 3, finishedAtMs: nowMs - 6 * MIN },
          { id: 'od-rec-2', title: 'Rename scanned receipts', state: 'completed', outputCount: 12, finishedAtMs: nowMs - 52 * MIN },
        ],
        quickStarts: [
          { id: 'od-qs-1', phrase: 'Organise my Downloads folder by type', capability: 'files', source: 'repeat' },
          { id: 'od-qs-2', phrase: 'Weekly: summarise new PDFs in Reports', capability: 'files', source: 'automation' },
        ],
        readiness: [],
      }
    case 'expense-form':
      return {
        readout: { workspaceName: 'Finance', workspaceTint: 'seal', residency: 'local', computerAccess: 'ready', runningCount: 1 },
        needsYou: [
          { id: 'ef-ny-1', taskId: 'ef-run-1', title: 'Q3 expense report', question: 'Send the expense report to finance@acme.com?', lowRisk: false },
        ],
        running: [
          { id: 'ef-run-1', title: 'File Q3 expense report', step: 3, totalSteps: 6, stepLabel: 'Filling the expense form', progress: 0.5, elapsedSeconds: 187, holdsComputer: true, state: 'executing' },
        ],
        recent: [
          { id: 'ef-rec-1', title: 'File Q2 expense report', state: 'completed', outputCount: 1, finishedAtMs: nowMs - 3 * DAY },
        ],
        quickStarts: [
          { id: 'ef-qs-1', phrase: 'Monthly: file my expense report', capability: 'email', source: 'automation' },
        ],
        readiness: [],
      }
    case 'flaky-browser':
      return {
        readout: { workspaceName: 'Research', workspaceTint: 'iris', residency: 'hybrid', computerAccess: 'ready', runningCount: 0 },
        needsYou: [],
        running: [],
        recent: [
          { id: 'fb-rec-1', title: 'Scrape competitor prices', state: 'error', outputCount: 0, finishedAtMs: nowMs - 11 * MIN },
          { id: 'fb-rec-2', title: 'Collect release notes', state: 'completed', outputCount: 5, finishedAtMs: nowMs - 2 * HOUR },
        ],
        quickStarts: [
          { id: 'fb-qs-1', phrase: 'Retry: scrape competitor prices', capability: 'browser', source: 'repeat' },
        ],
        readiness: [],
      }
    case 'long-run':
      return {
        readout: { workspaceName: 'Data', workspaceTint: 'signal', residency: 'local', computerAccess: 'off', runningCount: 1 },
        needsYou: [],
        running: [
          { id: 'lr-run-1', title: 'Migrate 1,000 CRM records', step: 18, totalSteps: 30, stepLabel: 'Processing record batch 612 of 1,000', progress: 0.61, elapsedSeconds: 1523, holdsComputer: false, state: 'executing' },
        ],
        recent: [],
        quickStarts: [],
        readiness: [
          { id: 'lr-rd-1', kind: 'index', label: 'Indexing 12,400 files', actionLabel: 'Pause', progress: 0.72 },
        ],
      }
    case 'takeover':
      return {
        readout: { workspaceName: 'Ops', workspaceTint: 'coral', residency: 'local', computerAccess: 'ready', runningCount: 1 },
        needsYou: [],
        running: [
          { id: 'to-run-1', title: 'Reconcile the invoice portal', step: 4, totalSteps: 7, stepLabel: "Paused — you're driving", progress: 0.42, elapsedSeconds: 254, holdsComputer: false, state: 'paused' },
        ],
        recent: [
          { id: 'to-rec-1', title: 'Update vendor records', state: 'completed', outputCount: 2, finishedAtMs: nowMs - 33 * MIN },
        ],
        quickStarts: [],
        readiness: [],
      }
    case 'offline-model':
      return {
        readout: { workspaceName: 'Personal', workspaceTint: 'volt', residency: 'local', computerAccess: 'ready', runningCount: 0 },
        needsYou: [],
        running: [],
        recent: [
          { id: 'om-rec-1', title: 'Draft reply to the landlord', state: 'completed', outputCount: 1, finishedAtMs: nowMs - 7 * MIN },
        ],
        quickStarts: [
          { id: 'om-qs-1', phrase: 'Summarise this PDF on-device', capability: 'files', source: 'pinned-skill' },
        ],
        readiness: [
          { id: 'om-rd-1', kind: 'model', label: 'Cloud model unreachable — running on-device', actionLabel: 'Reconnect' },
        ],
      }
    case 'stress':
      return {
        readout: { workspaceName: 'All workspaces', workspaceTint: 'slate', residency: 'hybrid', computerAccess: 'ready', runningCount: 4 },
        needsYou: [
          { id: 'st-ny-1', taskId: 'st-run-1', title: 'Publish blog post', question: 'Publish "Q3 recap" to the live site?', lowRisk: false, workspaceTint: 'coral' },
          { id: 'st-ny-2', taskId: 'st-run-2', title: 'Archive old tickets', question: 'Archive 38 resolved tickets?', lowRisk: true, workspaceTint: 'iris' },
          { id: 'st-ny-3', taskId: 'st-run-3', title: 'Rename export files', question: 'Rename 12 files to the new convention?', lowRisk: true, workspaceTint: 'volt' },
          { id: 'st-ny-4', taskId: 'st-run-4', title: 'Send digest', question: 'Send the weekly digest to 240 subscribers?', lowRisk: false, workspaceTint: 'amber' },
          { id: 'st-ny-5', taskId: 'st-run-5', title: 'Delete temp branch', question: 'Delete the merged branch feature/old?', lowRisk: true, workspaceTint: 'seal' },
        ],
        running: [
          { id: 'st-run-1', title: 'Draft the Q3 recap post', step: 2, totalSteps: 4, stepLabel: 'Writing the summary', progress: 0.45, elapsedSeconds: 63, holdsComputer: false, state: 'thinking' },
          { id: 'st-run-2', title: 'Sync ticket statuses', step: 5, totalSteps: 8, stepLabel: 'Updating the tracker', progress: 0.62, elapsedSeconds: 210, holdsComputer: true, state: 'executing' },
          { id: 'st-run-3', title: 'Rename export files', step: 1, totalSteps: 3, stepLabel: 'Scanning the export folder', progress: 0.2, elapsedSeconds: 12, holdsComputer: false, state: 'executing' },
          { id: 'st-run-4', title: 'Build the weekly digest', step: 3, totalSteps: 5, stepLabel: 'Assembling sections', progress: 0.7, elapsedSeconds: 95, holdsComputer: false, state: 'executing' },
        ],
        recent: [
          { id: 'st-rec-1', title: 'Export subscribers CSV', state: 'completed', outputCount: 1, finishedAtMs: nowMs - 4 * MIN, workspaceTint: 'amber' },
          { id: 'st-rec-2', title: 'Compress screenshots', state: 'completed', outputCount: 24, finishedAtMs: nowMs - 9 * MIN, workspaceTint: 'volt' },
          { id: 'st-rec-3', title: 'Fetch API changelog', state: 'error', outputCount: 0, finishedAtMs: nowMs - 18 * MIN, workspaceTint: 'iris' },
          { id: 'st-rec-4', title: 'Summarise standup notes', state: 'completed', outputCount: 2, finishedAtMs: nowMs - 41 * MIN, workspaceTint: 'coral' },
          { id: 'st-rec-5', title: 'Tag new leads', state: 'stopped', outputCount: 0, finishedAtMs: nowMs - 1 * HOUR, workspaceTint: 'seal' },
          { id: 'st-rec-6', title: 'Resize hero images', state: 'completed', outputCount: 6, finishedAtMs: nowMs - 2 * HOUR, workspaceTint: 'signal' },
          { id: 'st-rec-7', title: 'Back up the vault', state: 'completed', outputCount: 1, finishedAtMs: nowMs - 5 * HOUR, workspaceTint: 'slate' },
          { id: 'st-rec-8', title: 'Draft release notes', state: 'completed', outputCount: 3, finishedAtMs: nowMs - 1 * DAY, workspaceTint: 'rose' },
        ],
        quickStarts: [
          { id: 'st-qs-1', phrase: 'Summarise my unread email', capability: 'email', source: 'pinned-skill' },
          { id: 'st-qs-2', phrase: 'Weekly: back up the vault', capability: 'files', source: 'automation' },
          { id: 'st-qs-3', phrase: 'Fetch the latest API changelog', capability: 'browser', source: 'repeat' },
          { id: 'st-qs-4', phrase: 'Build the sales dashboard', capability: 'spreadsheet', source: 'pinned-skill' },
          { id: 'st-qs-5', phrase: 'Deploy the docs site', capability: 'terminal', source: 'repeat' },
          { id: 'st-qs-6', phrase: 'Compress new screenshots', capability: 'files', source: 'automation' },
        ],
        readiness: [
          { id: 'st-rd-1', kind: 'model', label: 'No model connected', actionLabel: 'Connect a model' },
          { id: 'st-rd-2', kind: 'computer', label: 'Computer access is off', actionLabel: 'Grant access' },
          { id: 'st-rd-3', kind: 'index', label: 'Indexing 12,400 files', actionLabel: 'Pause', progress: 0.72 },
          { id: 'st-rd-4', kind: 'reauth', label: 'Google sign-in expired', actionLabel: 'Reconnect' },
        ],
      }
  }
}
/* @APPEND-SCN-ALL */

/** All seven scenarios keyed by id, sharing one `nowMs` so Recent times line up. */
export function buildAllScenarios(nowMs: number): Record<ScenarioId, CommandSnapshot> {
  const out = {} as Record<ScenarioId, CommandSnapshot>
  for (const id of SCENARIO_IDS) out[id] = buildScenario(id, nowMs)
  return out
}
