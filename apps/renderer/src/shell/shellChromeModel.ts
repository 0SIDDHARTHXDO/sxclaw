// Shell chrome projection (PRD §4.2 Rail badges + Recent, §4.11 Spine run counts). Pure, node-tested,
// DOM-free. The Rail's destination badges, its Recent-task pool, and the Spine's run counts must all be
// the SAME view of the task ledger the Tasks screen shows — otherwise the chrome contradicts the Stage.
// This module derives that shared chrome from a Task[] (+ the Computer's custody state) so Shell.tsx no
// longer hand-writes magic numbers. No Date.now/Math.random — callers pass the deterministic fixtures.
import type { Task } from '../tasks/taskModel'
import type { CustodyState } from '../aperture/custodyModel'
import type { Residency } from '../aperture'
import type { RailBadges, RailTask } from './Rail'
import type { AgentStatusInput } from './chromeModel'
import type { ModelEntry, ProviderEntry, RoleDefault, ProviderConnection } from '../models/modelsModel'
import type { ModelStatus } from './spineModel'
import { workspaceTintVar, type Workspace, type WorkspaceResidency } from '../workspaces/workspacesModel'

/** Running + needs-you tallies, shared by the Rail badges and the Spine's run pips. */
export interface TaskRunCounts {
  running: number
  needsYou: number
}

/** Count the live task states the chrome surfaces (running, needs-you). Terminal/scheduled ignored. */
export function taskRunCounts(tasks: readonly Task[]): TaskRunCounts {
  let running = 0
  let needsYou = 0
  for (const t of tasks) {
    if (t.state === 'running') running += 1
    else if (t.state === 'needs-you') needsYou += 1
  }
  return { running, needsYou }
}

/** The next task awaiting the user (§12.7 Ctrl+J / nav.needsYou), cycling through the needs-you tasks in
 *  ledger order. Given the task currently open (if any), returns the id of the NEXT needs-you task after it,
 *  wrapping to the first; when the open task isn't itself needs-you (or is null) returns the first needs-you
 *  task; null when nothing needs the user — so Ctrl+J honestly does nothing rather than navigating nowhere. */
export function nextNeedsYouTaskId(tasks: readonly Task[], currentTaskId?: string | null): string | null {
  const ids = tasks.filter((t) => t.state === 'needs-you').map((t) => t.id)
  if (ids.length === 0) return null
  const at = currentTaskId != null ? ids.indexOf(currentTaskId) : -1
  return at === -1 ? ids[0]! : ids[(at + 1) % ids.length]!
}

// Custody states that mean a Computer session is engaged (→ paint the Computer destination badge).
// 'off' (no session) and 'denied' (access refused) do not warrant the indicator.
const CUSTODY_ENGAGED: ReadonlySet<CustodyState> = new Set<CustodyState>([
  'permission', 'ready', 'agent', 'user', 'paused', 'approval',
])

/** True while the Computer is in a live custody session (drives the §4.2 Computer badge). */
export function isCustodyEngaged(custody: CustodyState): boolean {
  return CUSTODY_ENGAGED.has(custody)
}

/** The Rail's destination badges, derived from the task ledger + custody. A zero count is OMITTED
 *  (absent = no badge, per RailBadges), so a quiet workspace paints no numbers. */
export function railBadges(tasks: readonly Task[], custody: CustodyState): RailBadges {
  const { running, needsYou } = taskRunCounts(tasks)
  const badges: RailBadges = {}
  if (running > 0) badges.tasksRunning = running
  if (needsYou > 0) badges.tasksNeedsYou = needsYou
  if (isCustodyEngaged(custody)) badges.computerCustody = true
  return badges
}

/** Project the task ledger into the Rail's Recent/Pinned pool. `openedAt` uses `updatedAt` (last activity)
 *  so ordering tracks recency; the Rail model itself keeps running tasks pinned and caps the list at 5. */
export function railTasks(tasks: readonly Task[]): RailTask[] {
  return tasks.map((t) => ({
    id: t.id,
    title: t.title,
    openedAt: t.updatedAt,
    running: t.state === 'running',
    ...(t.state === 'needs-you' ? { needsYou: true } : {}),
  }))
}

/** The Top-Chrome Core agent-status (§4.3), projected from the SAME task ledger + custody the Rail badges
 *  read — so the headline glyph beside the Core can't contradict the Rail. Precedence: a task needing you
 *  wins (that IS the attention-demanding state the amber Core surfaces), then active work ('executing'),
 *  then a live custody session with nothing running reads 'ready', else 'idle'. A lone task lends its title
 *  as the detail line ("Needs you: Draft release notes"); several collapse to a count ("2 tasks"). */
export function agentStatusFromTasks(tasks: readonly Task[], custody: CustodyState): AgentStatusInput {
  const { running, needsYou } = taskRunCounts(tasks)
  if (needsYou > 0) {
    const only = needsYou === 1 ? tasks.find((t) => t.state === 'needs-you') : undefined
    return { state: 'waiting', detail: only ? only.title : `${needsYou} tasks` }
  }
  if (running > 0) {
    const only = running === 1 ? tasks.find((t) => t.state === 'running') : undefined
    return { state: 'executing', detail: only ? only.title : `${running} tasks` }
  }
  if (isCustodyEngaged(custody)) return { state: 'ready' }
  return { state: 'idle' }
}

/** The Spine's active-model segment (§4.4): the provider label, model name and reachability the ledge
 *  shows. Derived from the SAME model catalogue the Models screen renders, so the Spine can't disagree. */
export interface SpineModelSegment {
  providerLabel: string
  modelName: string
  status: ModelStatus
}

// A provider's connection maps 1:1 onto the model segment's reachability dot; when no provider resolves
// (the active model or its provider is missing) the segment reads 'idle' — no endpoint to report on.
function connectionToModelStatus(c: ProviderConnection): ModelStatus {
  switch (c) {
    case 'connected': return 'connected'
    case 'connecting': return 'connecting'
    case 'unreachable': return 'unreachable'
  }
}

/** Resolve the Spine's active model: the Reasoning role's primary model (the one that plans + replies,
 *  §11.6) and its provider. Falls back to an empty/idle segment when no reasoning default is set or the
 *  model/provider can't be found, so the Spine honestly shows "No model" rather than a stale name. */
export function spineModelSegment(
  models: readonly ModelEntry[],
  providers: readonly ProviderEntry[],
  roles: readonly RoleDefault[],
): SpineModelSegment {
  const idle: SpineModelSegment = { providerLabel: '', modelName: '', status: 'idle' }
  const reasoning = roles.find((r) => r.role === 'reasoning')
  const modelId = reasoning?.primaryModelId ?? null
  if (modelId === null) return idle
  const model = models.find((m) => m.id === modelId)
  if (model === undefined) return idle
  const provider = providers.find((p) => p.id === model.providerId)
  return {
    providerLabel: provider?.name ?? '',
    modelName: model.name,
    status: provider !== undefined ? connectionToModelStatus(provider.connection) : 'idle',
  }
}

/** The active workspace's chrome identity (§11.4): the name the TopChrome/Spine label shows, the tint
 *  CSS var the shell paints its accent from, and the data-residency the Spine's egress segment reads.
 *  Derived from the SAME Workspace ledger the Workspaces screen renders, so the shell's accent + residency
 *  can't drift from the workspace the user is actually inside. */
export interface WorkspaceChrome {
  name: string
  tintVar: string
  residency: Residency
}

// A Workspace's residency vocabulary (§11.4 'on-device'|'hybrid') maps onto the Aperture Residency the
// Spine/EgressMeter render: 'on-device' → 'local' (nothing leaves the machine), 'hybrid' → 'hybrid'.
const WS_RESIDENCY_TO_SPINE: Record<WorkspaceResidency, Residency> = {
  'on-device': 'local',
  hybrid: 'hybrid',
}

/** Resolve the active workspace's name + tint var + residency. Falls back to the first workspace when the id
 *  is unknown, and to a neutral 'Workspace' / volt / local identity only when the pool is empty — so the
 *  shell always has an honest accent + residency rather than a hand-written 'var(--volt-400)' magic string. */
export function activeWorkspaceChrome(workspaces: readonly Workspace[], activeId: string): WorkspaceChrome {
  const ws = workspaces.find((w) => w.id === activeId) ?? workspaces[0]
  if (ws === undefined) return { name: 'Workspace', tintVar: workspaceTintVar('volt'), residency: 'local' }
  return { name: ws.name, tintVar: workspaceTintVar(ws.tint), residency: WS_RESIDENCY_TO_SPINE[ws.residency] }
}
