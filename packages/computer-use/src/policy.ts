import { classifyRisk } from './safety'

export type RiskLevel = 'low' | 'medium' | 'high' | 'critical'

export interface PolicyDecision {
  readonly allow: boolean
  readonly risk: RiskLevel
  readonly reason: string
  readonly requiresGrant: boolean
}

/**
 * Table-driven policy. The model never classifies risk — this table does.
 * Autonomy is a one-way downward ratchet: a session may lower autonomy, never raise it.
 */
export class PolicyEngine {
  #autonomy = 0

  constructor(autonomyLevel = 0) {
    this.#autonomy = Math.max(0, Math.min(3, Math.floor(autonomyLevel)))
  }

  get autonomy(): number {
    return this.#autonomy
  }

  ratchetDown(level: number): void {
    this.#autonomy = Math.min(this.#autonomy, Math.max(0, Math.floor(level)))
  }

  decide(action: string, args: Record<string, unknown>): PolicyDecision {
    const risk = classifyRisk(action, args)
    if (risk === 'critical') {
      return { allow: false, risk, reason: 'CRITICAL actions require typed confirmation and are never batchable.', requiresGrant: true }
    }
    if (this.#autonomy <= 0 && risk !== 'low') {
      return { allow: false, risk, reason: 'Autonomy 0 requires confirmation for every non-observe action.', requiresGrant: true }
    }
    if (this.#autonomy <= 1 && risk === 'high') {
      return { allow: false, risk, reason: 'Autonomy 1 confirms high-risk actions.', requiresGrant: true }
    }
    if (this.#autonomy <= 2 && risk === 'high' && (action === 'open_application' || action === 'code_patch' || action === 'code_run')) {
      return { allow: false, risk, reason: 'Autonomy 2 still confirms installs, patches, and irreversible launches.', requiresGrant: true }
    }
    return { allow: true, risk, reason: 'allowed by table', requiresGrant: false }
  }
}
