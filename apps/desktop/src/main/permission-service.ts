import {
  approvedBatchGrantScope,
  approvedBatchItemIds,
  approvedGrantScope,
  evaluateActionPolicy,
  evaluateHardGuards,
  evaluateModeCapability,
  isCredentialReadBlocked,
  permissionModeDefault,
  type ActionCategory,
  type ExecutionMode,
  type HardGuard,
  type PermissionDecision,
  type PermissionDecisionsListInput,
  type PermissionGrant,
  type PermissionGrantRevokeInput,
  type PermissionGrantScope,
  type PermissionGrantsListInput,
  type PermissionMode,
  type RiskLevel
} from '@openassist/shared-contracts'
import type { PermissionRepository } from '@openassist/database'
import { isInsidePath } from '@openassist/tools'
import type { ApprovalDraft, ApprovalGateway, BatchApprovalDraft } from './approval-gateway'

/** The outcome of an authorization, with enough detail for the caller to report honestly. */
export interface AuthorizeResult {
  readonly allowed: boolean
  /** Always set: a decision is recorded on every path, so a Run Ledger event can link to it. */
  readonly decisionId: string
  readonly reason: 'policy_satisfied' | 'granted' | 'approved' | 'blocked' | 'denied'
}

export interface AuthorizeInput {
  readonly runId: string | null
  /** The §30.1 permission mode governing this action. Optional: absent means Ask (today's
   *  behaviour), so every current caller keeps prompting exactly as before. Enforced here:
   *  Read-only (hard cap + the §30.2 credential-read block), the §30.2 hard guards (rule 3,
   *  in every mode), trust-workspace path scoping, and the rule-6 default (`full` allows
   *  non-env categories once the guards have passed). */
  readonly permissionMode?: PermissionMode
  /** The durable task this run belongs to; a task-scoped grant binds to it. Null when the
   *  action is not part of a task-run (e.g. a one-off), so a task grant can never be minted
   *  without both a workspace and a task. */
  readonly taskId: string | null
  readonly category: ActionCategory
  readonly risk: RiskLevel
  /** Exact scope key (the tool name). Grants match this exactly; no key widens itself. */
  readonly toolKey: string
  readonly requiresApproval: boolean
  readonly title: string
  readonly description: string
  readonly scopes: readonly string[]
  readonly paths: readonly string[]
  readonly preview?: string
  /** The workspace path; hashed to a stable id so no raw path enters an authorization record. */
  readonly workspaceRoot: string
}

/** One candidate for a grouped §30.2 approval: the input plus the caller's item id. */
export interface BatchAuthorizeEntry {
  readonly itemId: string
  readonly input: AuthorizeInput
}

export interface AuthorizeBatchOptions {
  /** The run's §17.1 execution mode; applied per item so mode-blocked calls never prompt. */
  readonly mode?: ExecutionMode
  /** Untrusted workspaces block non-read actions before any consent prompt. */
  readonly workspaceTrust?: 'trusted' | 'untrusted'
}

/** What authorizeBatch decided for one item. `precluded` means an earlier rule (mode/trust)
 *  owns the decision, so the caller must let the ToolRunner report it as such. */
export type AuthorizeBatchOutcome =
  | { readonly kind: 'allowed'; readonly decisionId: string; readonly reason: 'policy_satisfied' | 'granted' | 'approved' }
  | { readonly kind: 'blocked'; readonly decisionId: string }
  | { readonly kind: 'denied'; readonly decisionId: string }
  | { readonly kind: 'precluded'; readonly why: 'mode' | 'trust' }

export interface PermissionServiceDependencies {
  readonly repository: PermissionRepository
  readonly approvals: ApprovalGateway
  /** Hashes a workspace path to the stable id used by grants; null when no workspace. */
  readonly workspaceIdFor: (workspaceRoot: string) => string | null
  readonly now?: () => number
}

/**
 * Unifies model-driven authorization: an active grant short-circuits the prompt, the
 * fail-closed Sentinel policy decides the rest, and every outcome — allowed, granted,
 * confirmed, denied, blocked, or timed out — is written to the durable decision trace
 * that backs `events.permission_decision_id`. Grants are remembered only when the user
 * explicitly chooses a scope; the default remains a one-time approval.
 */
export class PermissionService {
  readonly #repository: PermissionRepository
  readonly #approvals: ApprovalGateway
  readonly #workspaceIdFor: (workspaceRoot: string) => string | null
  readonly #now: () => number

  constructor(dependencies: PermissionServiceDependencies) {
    this.#repository = dependencies.repository
    this.#approvals = dependencies.approvals
    this.#workspaceIdFor = dependencies.workspaceIdFor
    this.#now = dependencies.now ?? (() => Date.now())
  }

  /** The shared §30.3 evaluation for ONE action — read-only, no prompts, no records.
   *  `authorize` and `authorizeBatch` both consume exactly this so the two paths can
   *  never diverge on a safety rule. */
  #evaluate(
    input: AuthorizeInput,
    now: number
  ):
    | { readonly disposition: 'allowed'; readonly ruleId: string | null; readonly grantScope: PermissionGrantScope | null; readonly expiresAt: number | null; readonly granted: boolean }
    | { readonly disposition: 'blocked'; readonly ruleId: string | null }
    | { readonly disposition: 'prompt'; readonly guard: HardGuard | null } {
    // 0. The Read-only permission mode is the §30.1 hard cap: every non-read action is blocked
    // outright — never granted, never prompted — so a standing grant can never widen it. This is
    // the §113 acceptance ("Blocked by Read-only mode: delete `src/old.ts`." — blocked, logged,
    // file survives). §30.2 adds one read case: a credential file (.ssh, .env*) is blocked, not
    // quietly read, in Read-only mode.
    if (input.permissionMode === 'read-only') {
      if (input.category !== 'read') {
        return { disposition: 'blocked', ruleId: 'permission-mode:read-only' }
      }
      if (isCredentialReadBlocked({ category: input.category, paths: input.paths, workspaceRoot: input.workspaceRoot })) {
        return { disposition: 'blocked', ruleId: 'hard-guard:credential-path' }
      }
    }

    // 0b. §30.2 hard guards (§30.3 rule 3): deletes outside the workspace, system
    // directories, and credential paths prompt in EVERY permission mode — including
    // Full — and BEFORE grants, so a standing grant cannot wave them through either.
    const hardGuard = evaluateHardGuards({
      category: input.category,
      paths: input.paths,
      workspaceRoot: input.workspaceRoot
    })

    // 1. A still-active grant authorizes an identical action without re-prompting —
    // but never for a hard-guarded action, which prompts even in Full (§30.2).
    if (hardGuard === null) {
      const workspaceId = input.workspaceRoot.length === 0 ? null : this.#workspaceIdFor(input.workspaceRoot)
      const grant = this.#repository.findActiveGrant({
        category: input.category,
        toolKey: input.toolKey,
        workspaceId,
        taskId: input.taskId,
        now
      })
      if (grant !== undefined) {
        return { disposition: 'allowed', ruleId: null, grantScope: grant.scope, expiresAt: grant.expiresAt, granted: true }
      }
    }

    // 2. Fail-closed policy on the un-confirmed action.
    const policy = evaluateActionPolicy({
      actionCategory: input.category,
      riskLevel: input.risk,
      isModelDriven: true,
      hasExplicitUserConfirmation: false,
      hasPreviewConfirmation: false,
      isTargetAppBlocked: false
    })
    if (policy.decision === 'block') {
      return { disposition: 'blocked', ruleId: null }
    }

    // 2b. Permission-mode default (§30.3 rule 6). "Trust this workspace" scopes trust to the
    // workspace ROOT (§30.2): a path-scoped read/write INSIDE the root is allowed, while the SAME
    // action OUTSIDE the root is not trusted and must prompt. Non-path actions and every other
    // category are unaffected.
    let trustWorkspaceConfirm = false
    if (
      input.permissionMode === 'trust-workspace' &&
      (input.category === 'read' || input.category === 'write') &&
      input.paths.length > 0
    ) {
      const root = input.workspaceRoot
      const inRoot = root.length > 0 && input.paths.every((path) => isInsidePath(root, path))
      if (inRoot) {
        return { disposition: 'allowed', ruleId: 'permission-mode:trust-workspace', grantScope: null, expiresAt: null, granted: false }
      }
      trustWorkspaceConfirm = true
    }

    // 2c. §30.3 rule 6 for the remaining mode/action pairs: `permissionModeDefault`
    // answers what the mode supplies when no earlier rule decided. `full` allows
    // non-read actions here (its only remaining prompts are the rule-2 hard denies
    // above, the rule-3 hard guards below, and the E25 environment categories, which
    // the contract keeps consent-bearing in every mode); `ask`/`trust-task`/
    // `trust-workspace` fall through to the ordinary prompt (rule 7).
    if (hardGuard === null && input.permissionMode !== undefined) {
      const modeDefault = permissionModeDefault(input.permissionMode, input.category)
      if (modeDefault === 'allow') {
        // Full access still respects the policy's own hard blocks — re-evaluate with
        // the mode's standing confirmation so payment/external-send rules answer honestly.
        const confirmed = evaluateActionPolicy({
          actionCategory: input.category,
          riskLevel: input.risk,
          isModelDriven: true,
          hasExplicitUserConfirmation: true,
          hasPreviewConfirmation: true,
          isTargetAppBlocked: false
        })
        if (confirmed.decision === 'block') {
          return { disposition: 'blocked', ruleId: null }
        }
        return { disposition: 'allowed', ruleId: 'permission-mode:full', grantScope: null, expiresAt: null, granted: false }
      }
    }

    // 2d. A hard-guarded action prompts in every mode (including Full): the guard IS the
    // prompt, and it carries the guard's reason on the consent card.
    if (hardGuard !== null) {
      return { disposition: 'prompt', guard: hardGuard }
    }

    // 3. Interactive confirmation when the policy, the tool, or the mode demands it.
    if (policy.decision === 'confirm' || input.requiresApproval || trustWorkspaceConfirm) {
      return { disposition: 'prompt', guard: null }
    }

    // 4. Policy allowed outright.
    return { disposition: 'allowed', ruleId: null, grantScope: null, expiresAt: null, granted: false }
  }

  async authorize(input: AuthorizeInput, signal: AbortSignal): Promise<AuthorizeResult> {
    const now = this.#now()
    const evaluation = this.#evaluate(input, now)

    if (evaluation.disposition === 'allowed') {
      const decision = this.#record(
        input,
        evaluation.granted ? 'granted' : 'allowed',
        evaluation.granted ? 'grant' : 'policy',
        evaluation.granted ? evaluation.grantScope : null,
        evaluation.granted ? evaluation.expiresAt : null,
        now,
        evaluation.ruleId
      )
      return {
        allowed: true,
        decisionId: decision.id,
        reason: evaluation.granted ? 'granted' : 'policy_satisfied'
      }
    }
    if (evaluation.disposition === 'blocked') {
      const decision = this.#record(input, 'blocked', 'policy', null, null, now, evaluation.ruleId)
      return { allowed: false, decisionId: decision.id, reason: 'blocked' }
    }

    // 2d/3. The prompt path. A guarded action carries the guard's reason and never mints
    // a grant; the ordinary path re-evaluates the policy under the user's confirmation
    // and may remember a grant scope the user chose.
    const workspaceId = input.workspaceRoot.length === 0 ? null : this.#workspaceIdFor(input.workspaceRoot)
    if (evaluation.guard !== null) {
      const draft: ApprovalDraft = {
        category: input.category,
        risk: input.risk,
        title: input.title,
        description: evaluation.guard.message,
        scopes: input.scopes,
        paths: input.paths,
        taskScoped: input.taskId !== null,
        ...(input.permissionMode === undefined ? {} : { permissionMode: input.permissionMode }),
        ...(input.preview === undefined ? {} : { preview: input.preview })
      }
      const { approved, response } = await this.#approvals.requestDecision(draft, signal)
      if (!approved) {
        const timedOut = response === null || response.response === 'timeout'
        const decision = this.#record(
          input,
          timedOut ? 'timeout' : 'denied',
          timedOut ? 'system' : 'user',
          null,
          null,
          this.#now(),
          `hard-guard:${evaluation.guard.reason}`
        )
        return { allowed: false, decisionId: decision.id, reason: 'denied' }
      }
      const decision = this.#record(input, 'confirmed', 'user', null, null, this.#now(), `hard-guard:${evaluation.guard.reason}`)
      return { allowed: true, decisionId: decision.id, reason: 'approved' }
    }

    const draft: ApprovalDraft = {
      category: input.category,
      risk: input.risk,
      title: input.title,
      description: input.description,
      scopes: input.scopes,
      paths: input.paths,
      taskScoped: input.taskId !== null,
      ...(input.permissionMode === undefined ? {} : { permissionMode: input.permissionMode }),
      ...(input.preview === undefined ? {} : { preview: input.preview })
    }
    const { approved, response } = await this.#approvals.requestDecision(draft, signal)
    if (!approved) {
      const timedOut = response === null || response.response === 'timeout'
      const decision = this.#record(
        input,
        timedOut ? 'timeout' : 'denied',
        timedOut ? 'system' : 'user',
        null,
        null,
        this.#now()
      )
      return { allowed: false, decisionId: decision.id, reason: 'denied' }
    }

    // Re-evaluate with the explicit confirmation; credential/payment stay blocked.
    const confirmed = evaluateActionPolicy({
      actionCategory: input.category,
      riskLevel: input.risk,
      isModelDriven: true,
      hasExplicitUserConfirmation: true,
      hasPreviewConfirmation: true,
      isTargetAppBlocked: false
    })
    if (confirmed.decision !== 'allow') {
      const decision = this.#record(input, 'blocked', 'policy', null, null, this.#now())
      return { allowed: false, decisionId: decision.id, reason: 'blocked' }
    }

    const scope = approvedGrantScope(response)
    const persisted = this.#persistGrantIfChosen(input, scope, workspaceId, this.#now())
    const decision = this.#record(input, 'confirmed', 'user', persisted?.scope ?? null, persisted?.expiresAt ?? null, this.#now())
    return { allowed: true, decisionId: decision.id, reason: 'approved' }
  }

  /**
   * §30.2 batching: authorize a set of consecutive same-category actions with ONE
   * grouped approval and per-item checkboxes. Every item still gets its own durable
   * decision row; `precluded` items are ones an earlier rule (mode/trust) owns, so
   * the caller reports those exactly as the ToolRunner would.
   *
   * Homogeneity is enforced: when the prompt-needing items do not share category,
   * risk, and tool key, the batch falls back to individual prompts — a grouping a
   * grant could not coherently cover is never coerced into one.
   */
  async authorizeBatch(
    entries: readonly BatchAuthorizeEntry[],
    options: AuthorizeBatchOptions,
    signal: AbortSignal
  ): Promise<readonly AuthorizeBatchOutcome[]> {
    const outcomes: AuthorizeBatchOutcome[] = []
    const prompted: Array<{ index: number; entry: BatchAuthorizeEntry; guard: HardGuard | null }> = []
    const now = this.#now()

    for (const [index, entry] of entries.entries()) {
      // Earlier rules that the runner owns: never prompt for these.
      if (options.mode !== undefined && !evaluateModeCapability(options.mode, entry.input.category).allowed) {
        outcomes[index] = { kind: 'precluded', why: 'mode' }
        continue
      }
      // Trust guards workspace-scoped actions; `computer_input` is desktop-scoped and
      // keeps its own custody lease, allow-list and per-action approvals downstream.
      if (options.workspaceTrust === 'untrusted' && entry.input.category !== 'read' && entry.input.category !== 'computer_input') {
        outcomes[index] = { kind: 'precluded', why: 'trust' }
        continue
      }

      const evaluation = this.#evaluate(entry.input, now)
      if (evaluation.disposition === 'allowed') {
        const decision = this.#record(
          entry.input,
          evaluation.granted ? 'granted' : 'allowed',
          evaluation.granted ? 'grant' : 'policy',
          evaluation.granted ? evaluation.grantScope : null,
          evaluation.granted ? evaluation.expiresAt : null,
          now,
          evaluation.ruleId
        )
        outcomes[index] = {
          kind: 'allowed',
          decisionId: decision.id,
          reason: evaluation.granted ? 'granted' : 'policy_satisfied'
        }
        continue
      }
      if (evaluation.disposition === 'blocked') {
        const decision = this.#record(entry.input, 'blocked', 'policy', null, null, now, evaluation.ruleId)
        outcomes[index] = { kind: 'blocked', decisionId: decision.id }
        continue
      }
      prompted.push({ index, entry, guard: evaluation.guard })
    }

    if (prompted.length === 0) return outcomes

    const firstInput = prompted[0]!.entry.input
    const homogeneous = prompted.every(
      (item) =>
        item.entry.input.category === firstInput.category &&
        item.entry.input.risk === firstInput.risk &&
        item.entry.input.toolKey === firstInput.toolKey
    )

    if (!homogeneous || !this.#approvals.batchAvailable) {
      // Honest fallback: prompt each individually through the single path.
      for (const item of prompted) {
        const result = await this.authorize(item.entry.input, signal)
        outcomes[item.index] = result.allowed
          ? {
              kind: 'allowed',
              decisionId: result.decisionId,
              reason: result.reason === 'approved' ? 'approved' : result.reason === 'granted' ? 'granted' : 'policy_satisfied'
            }
          : result.reason === 'blocked'
            ? { kind: 'blocked', decisionId: result.decisionId }
            : { kind: 'denied', decisionId: result.decisionId }
      }
      return outcomes
    }

    const draft: BatchApprovalDraft = {
      category: firstInput.category,
      risk: firstInput.risk,
      toolKey: firstInput.toolKey,
      title: prompted.length > 1 ? `${prompted.length} ${firstInput.category} actions` : firstInput.title,
      description:
        'Consecutive actions of the same kind were grouped into one approval (arreui §30.2). Unchecked items are denied.',
      items: prompted.map((item) => ({
        id: item.entry.itemId,
        title: item.entry.input.title,
        description: item.guard === null ? item.entry.input.description : item.guard.message,
        scopes: [...item.entry.input.scopes],
        paths: [...item.entry.input.paths],
        ...(item.entry.input.preview === undefined ? {} : { preview: item.entry.input.preview })
      })),
      ...(firstInput.taskId === null ? {} : { taskScoped: true }),
      ...(firstInput.permissionMode === undefined ? {} : { permissionMode: firstInput.permissionMode })
    }

    const { response } = await this.#approvals.requestBatch(draft, signal)
    const approvedIds = approvedBatchItemIds(response)
    const grantScope = approvedBatchGrantScope(response)
    const decidedAt = this.#now()

    const approvedInputs = prompted.filter((item) => approvedIds.has(item.entry.itemId))
    // One grant covers the grouped tool — but a guarded item must re-prompt next time,
    // so a batch containing a guard never mints one.
    const hasGuard = prompted.some((item) => item.guard !== null)
    const persisted = approvedInputs.length === 0 || hasGuard
      ? undefined
      : this.#persistGrantIfChosen(
          approvedInputs[0]!.entry.input,
          grantScope,
          firstInput.workspaceRoot.length === 0 ? null : this.#workspaceIdFor(firstInput.workspaceRoot),
          decidedAt
        )

    for (const item of prompted) {
      const approved = approvedIds.has(item.entry.itemId)
      const input = item.entry.input
      if (!approved) {
        // A response that never arrived (no UI, abort, timeout) is a timeout decision.
        const timedOut = response === null || response.response === 'timeout'
        const decision = this.#record(
          input,
          timedOut ? 'timeout' : 'denied',
          timedOut ? 'system' : 'user',
          null,
          null,
          decidedAt,
          item.guard === null ? 'batch-approval' : `hard-guard:${item.guard.reason}`
        )
        outcomes[item.index] = { kind: 'denied', decisionId: decision.id }
        continue
      }

      // The same post-confirmation policy re-check the single path performs.
      const confirmed = evaluateActionPolicy({
        actionCategory: input.category,
        riskLevel: input.risk,
        isModelDriven: true,
        hasExplicitUserConfirmation: true,
        hasPreviewConfirmation: true,
        isTargetAppBlocked: false
      })
      if (confirmed.decision !== 'allow') {
        const decision = this.#record(input, 'blocked', 'policy', null, null, decidedAt, 'batch-approval')
        outcomes[item.index] = { kind: 'blocked', decisionId: decision.id }
        continue
      }

      const decision = this.#record(
        input,
        'confirmed',
        'user',
        item.guard === null ? persisted?.scope ?? null : null,
        item.guard === null ? persisted?.expiresAt ?? null : null,
        decidedAt,
        item.guard === null ? 'batch-approval' : `hard-guard:${item.guard.reason}`
      )
      outcomes[item.index] = { kind: 'allowed', decisionId: decision.id, reason: 'approved' }
    }

    return outcomes
  }

  listGrants(input: PermissionGrantsListInput = {}): PermissionGrant[] {
    return this.#repository.listGrants({
      ...(input.workspaceId === undefined ? {} : { workspaceId: input.workspaceId }),
      ...(input.includeRevoked === undefined ? {} : { includeRevoked: input.includeRevoked }),
      now: this.#now()
    })
  }

  /** Revokes a grant and returns the refreshed active set so the UI reflects truth, not optimism. */
  revokeGrant(input: PermissionGrantRevokeInput): { readonly revoked: boolean; readonly grants: PermissionGrant[] } {
    const revoked = this.#repository.revokeGrant(input.id, this.#now())
    return { revoked, grants: this.#repository.listGrants({ now: this.#now() }) }
  }

  listDecisions(input: PermissionDecisionsListInput): PermissionDecision[] {
    return this.#repository.listDecisions({
      ...(input.runId === undefined ? {} : { runId: input.runId }),
      ...(input.limit === undefined ? {} : { limit: input.limit })
    })
  }

  /**
   * Persists the grant the user chose, if that scope is satisfiable. Task scope requires BOTH
   * the workspace id (the run is workspace-bound) and the run's task id; when either is missing
   * the choice degrades to one-time (returns undefined → the decision records no remembered scope)
   * rather than minting an unsatisfiable or over-broad grant.
   */
  #persistGrantIfChosen(
    input: AuthorizeInput,
    scope: PermissionGrantScope | null,
    workspaceId: string | null,
    now: number
  ): PermissionGrant | undefined {
    if (scope === 'global') {
      return this.#repository.createGrant({
        scope: 'global',
        category: input.category,
        toolKey: input.toolKey,
        workspaceId: null,
        taskId: null,
        now
      })
    }
    if (scope === 'workspace' && workspaceId !== null) {
      return this.#repository.createGrant({
        scope: 'workspace',
        category: input.category,
        toolKey: input.toolKey,
        workspaceId,
        taskId: null,
        now
      })
    }
    if (scope === 'task' && workspaceId !== null && input.taskId !== null) {
      return this.#repository.createGrant({
        scope: 'task',
        category: input.category,
        toolKey: input.toolKey,
        workspaceId,
        taskId: input.taskId,
        now
      })
    }
    return undefined
  }

  #record(
    input: AuthorizeInput,
    outcome: 'allowed' | 'granted' | 'confirmed' | 'denied' | 'blocked' | 'timeout',
    decidedBy: 'policy' | 'grant' | 'user' | 'system',
    grantScope: PermissionGrantScope | null,
    expiresAt: number | null,
    now: number,
    ruleId: string | null = null
  ): PermissionDecision {
    return this.#repository.recordDecision({
      runId: input.runId,
      category: input.category,
      target: input.toolKey,
      tier: input.risk,
      ruleId,
      outcome,
      decidedBy,
      grantScope,
      expiresAt,
      now
    })
  }
}
