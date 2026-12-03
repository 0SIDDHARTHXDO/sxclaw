import { createHash } from 'node:crypto'
import type { SettingsRepository } from '@openassist/database'
import { projectPendingStateSchema, type ProjectPendingState, type ProjectSetupPlan } from '../../../../packages/shared-contracts/src/project-setup'

/** Uses the existing SQLite settings transaction path, never project files or plaintext credentials. */
export class ProjectDependencyState {
  constructor(readonly settings: Pick<SettingsRepository, 'get' | 'set'> | undefined) {}
  readonly #fallback = new Map<string, ProjectPendingState>()

  #key(workspace: string): string {
    return `project.dependencies.v1.${createHash('sha256').update(workspace).digest('hex')}`
  }

  read(workspacePath: string): ProjectPendingState {
    const key = this.#key(workspacePath)
    const stored = this.settings?.get(key, projectPendingStateSchema) ?? this.#fallback.get(key)
    return structuredClone(stored ?? { workspacePath, dependencies: [], history: [] })
  }

  save(state: ProjectPendingState): void {
    const value = projectPendingStateSchema.parse(state)
    const key = this.#key(state.workspacePath)
    if (this.settings) this.settings.set(key, value)
    else this.#fallback.set(key, structuredClone(value))
  }

  reconcile(plan: ProjectSetupPlan, now: number): void {
    const state = this.read(plan.workspacePath)
    const prior = new Map(state.dependencies.map(row => [row.entry.id, row]))
    const activeIds = new Set(plan.entries.map(entry => entry.id))
    for (const entry of plan.entries) {
      const old = prior.get(entry.id)
      const installed = entry.state === 'ready'
      const failed = entry.state === 'failed'
      const interrupted = entry.state === 'cancelled'
      const status = installed ? 'installed' : failed ? 'failed' : interrupted ? 'interrupted' : old?.status === 'deferred' ? 'deferred' : 'pending'
      prior.set(entry.id, { entry: structuredClone(entry), status,
        reason: installed ? 'Approved tool passed its verification and probe.' : failed || interrupted ? entry.message ?? 'Setup did not complete; review before retrying.' : old?.status === 'deferred' ? old.reason : entry.reason ?? entry.message ?? 'Required by the detected project. Review setup before installation.',
        updatedAt: now, required: entry.tier !== 'optional', ...(old?.installation === undefined ? {} : { installation: old.installation }) })
    }
    // Keep no-longer-required rows visible/removable, never delete installed software.
    state.dependencies = [...prior.values()].map(row => activeIds.has(row.entry.id) ? row : { ...row, required: false }).slice(-200)
    state.history = [structuredClone(plan), ...state.history.filter(item => item.id !== plan.id)].slice(0, 20)
    this.save(state)
  }
}
