import { randomUUID } from 'node:crypto'
import type BetterSqlite3 from 'better-sqlite3'
import {
  permissionDecisionSchema,
  permissionGrantSchema,
  type ActionCategory,
  type PermissionDecision,
  type PermissionDecisionDecidedBy,
  type PermissionDecisionOutcome,
  type PermissionGrant,
  type PermissionGrantScope,
  type RiskLevel
} from '@openassist/shared-contracts'

interface GrantRow {
  id: string
  scope: PermissionGrantScope
  category: ActionCategory
  tool_key: string
  workspace_id: string | null
  task_id: string | null
  created_at: number
  expires_at: number | null
  revoked_at: number | null
}

interface DecisionRow {
  id: string
  run_id: string | null
  category: ActionCategory
  target: string
  tier: RiskLevel
  rule_id: string | null
  outcome: PermissionDecisionOutcome
  decided_by: PermissionDecisionDecidedBy
  grant_scope: PermissionGrantScope | null
  expires_at: number | null
  decided_at: number
}

const fromGrantRow = (row: GrantRow): PermissionGrant =>
  permissionGrantSchema.parse({
    id: row.id,
    scope: row.scope,
    category: row.category,
    toolKey: row.tool_key,
    workspaceId: row.workspace_id,
    taskId: row.task_id,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at
  })

const fromDecisionRow = (row: DecisionRow): PermissionDecision =>
  permissionDecisionSchema.parse({
    id: row.id,
    runId: row.run_id,
    category: row.category,
    target: row.target,
    tier: row.tier,
    ruleId: row.rule_id,
    outcome: row.outcome,
    decidedBy: row.decided_by,
    grantScope: row.grant_scope,
    expiresAt: row.expires_at,
    decidedAt: row.decided_at
  })

export interface CreateGrantInput {
  readonly scope: PermissionGrantScope
  readonly category: ActionCategory
  readonly toolKey: string
  readonly workspaceId: string | null
  readonly taskId: string | null
  readonly expiresAt?: number | null
  readonly now?: number
  readonly id?: string
}

export interface FindActiveGrantInput {
  readonly category: ActionCategory
  readonly toolKey: string
  readonly workspaceId: string | null
  readonly taskId: string | null
  readonly now?: number
}

export interface RecordDecisionInput {
  readonly runId: string | null
  readonly category: ActionCategory
  readonly target: string
  readonly tier: RiskLevel
  readonly ruleId: string | null
  readonly outcome: PermissionDecisionOutcome
  readonly decidedBy: PermissionDecisionDecidedBy
  readonly grantScope: PermissionGrantScope | null
  readonly expiresAt: number | null
  readonly now?: number
  readonly id?: string
}

export interface ListGrantsOptions {
  readonly workspaceId?: string | null
  readonly includeRevoked?: boolean
  readonly now?: number
}

/**
 * Durable authorization store (arreui §§34–35): remembered scoped grants and the
 * append-only decision trace behind `events.permission_decision_id`. Grants bind a
 * workspace/task id so a scoped "remember" can never leak across roots or tasks;
 * matching is on an exact tool key, so no grant can widen itself.
 */
export class PermissionRepository {
  constructor(private readonly db: BetterSqlite3.Database) {}

  /** The most specific active grant that authorizes this exact action, if any. */
  findActiveGrant(input: FindActiveGrantInput): PermissionGrant | undefined {
    const now = input.now ?? Date.now()
    const row = this.db
      .prepare<[string, string, number, string | null, string | null], GrantRow>(
        `SELECT * FROM permission_grants
         WHERE category = ? AND tool_key = ? AND revoked_at IS NULL
           AND (expires_at IS NULL OR expires_at > ?)
           AND (
             scope = 'global'
             OR (scope = 'workspace' AND workspace_id = ?)
             OR (scope = 'task' AND task_id = ?)
           )
         ORDER BY CASE scope WHEN 'task' THEN 0 WHEN 'workspace' THEN 1 ELSE 2 END, created_at DESC
         LIMIT 1`
      )
      .get(input.category, input.toolKey, now, input.workspaceId, input.taskId)
    return row === undefined ? undefined : fromGrantRow(row)
  }

  createGrant(input: CreateGrantInput): PermissionGrant {
    const now = input.now ?? Date.now()
    const grant = permissionGrantSchema.parse({
      id: input.id ?? randomUUID(),
      scope: input.scope,
      category: input.category,
      toolKey: input.toolKey,
      workspaceId: input.workspaceId,
      taskId: input.taskId,
      createdAt: now,
      expiresAt: input.expiresAt ?? null,
      revokedAt: null
    })
    this.db
      .prepare(
        `INSERT INTO permission_grants
           (id, scope, category, tool_key, workspace_id, task_id, created_at, expires_at, revoked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        grant.id,
        grant.scope,
        grant.category,
        grant.toolKey,
        grant.workspaceId,
        grant.taskId,
        grant.createdAt,
        grant.expiresAt,
        grant.revokedAt
      )
    return grant
  }

  listGrants(options: ListGrantsOptions = {}): PermissionGrant[] {
    const now = options.now ?? Date.now()
    const includeRevoked = options.includeRevoked ?? false
    const workspaceId = options.workspaceId
    return this.db
      .prepare<[], GrantRow>('SELECT * FROM permission_grants ORDER BY created_at DESC, id')
      .all()
      .map(fromGrantRow)
      .filter(
        (grant) =>
          includeRevoked ||
          (grant.revokedAt === null && (grant.expiresAt === null || grant.expiresAt > now))
      )
      .filter((grant) => {
        if (workspaceId === undefined || workspaceId === null) return true
        return grant.scope === 'global' || grant.workspaceId === workspaceId
      })
  }

  /** Idempotent: revoking an already-revoked or unknown grant reports false. */
  revokeGrant(id: string, now = Date.now()): boolean {
    const info = this.db
      .prepare('UPDATE permission_grants SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')
      .run(now, id)
    return info.changes > 0
  }

  recordDecision(input: RecordDecisionInput): PermissionDecision {
    const decision = permissionDecisionSchema.parse({
      id: input.id ?? randomUUID(),
      runId: input.runId,
      category: input.category,
      target: input.target,
      tier: input.tier,
      ruleId: input.ruleId,
      outcome: input.outcome,
      decidedBy: input.decidedBy,
      grantScope: input.grantScope,
      expiresAt: input.expiresAt,
      decidedAt: input.now ?? Date.now()
    })
    this.db
      .prepare(
        `INSERT INTO permission_decisions
           (id, run_id, category, target, tier, rule_id, outcome, decided_by, grant_scope, expires_at, decided_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        decision.id,
        decision.runId,
        decision.category,
        decision.target,
        decision.tier,
        decision.ruleId,
        decision.outcome,
        decision.decidedBy,
        decision.grantScope,
        decision.expiresAt,
        decision.decidedAt
      )
    return decision
  }

  listDecisions(input: { readonly runId?: string | null; readonly limit?: number }): PermissionDecision[] {
    const limit = input.limit ?? 1_000
    if (input.runId === undefined || input.runId === null) {
      return this.db
        .prepare<[number], DecisionRow>(
          'SELECT * FROM permission_decisions ORDER BY decided_at, rowid LIMIT ?'
        )
        .all(limit)
        .map(fromDecisionRow)
    }
    return this.db
      .prepare<[string, number], DecisionRow>(
        'SELECT * FROM permission_decisions WHERE run_id = ? ORDER BY decided_at, rowid LIMIT ?'
      )
      .all(input.runId, limit)
      .map(fromDecisionRow)
  }
}
