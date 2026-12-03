import { z } from 'zod'
import type { RunLedgerMode } from '../run-ledger'
import { type ActionCategory } from './policy'

/**
 * The seven execution modes from arreui §17.1. Modes are behaviour profiles enforced by
 * the runtime — each defines a tool allowlist and a permission ceiling — not prompt labels.
 * The mode allowlist is step 1 of the §30.3 evaluation order: the tool router rejects any
 * call outside the mode's allowlist BEFORE the permission engine runs, logged as
 * "Blocked by mode." This is a hard cap, so a read-only mode can never be escalated by a
 * grant or a permissive permission mode.
 */
export const executionModeSchema = z.enum([
  'ask',
  'plan',
  'agent',
  'code',
  'debug',
  'review',
  'automate'
])
export type ExecutionMode = z.infer<typeof executionModeSchema>

/** Read-only modes can never write; user-selected modes defer to the permission engine;
 * recipe modes derive their allowlist from the automation manifest intersected with the mode. */
export type ModePermissionCeiling = 'read-only' | 'user-selected' | 'recipe'

export interface ModeCapability {
  readonly ceiling: ModePermissionCeiling
  /** Action categories this mode's tool allowlist admits before the permission engine runs. */
  readonly allowedCategories: readonly ActionCategory[]
}

const ALL_CATEGORIES: readonly ActionCategory[] = [
  'read', 'write', 'delete', 'external_send', 'payment', 'credential', 'system_change', 'computer_input',
  'runtime.install', 'package.install', 'env.system_change', 'script.approve'
]
// Code/Debug operate on the workspace: file R/W, delete, and in-workspace exec. They exclude
// computer control and network — those tools are not in the Code/Debug tool list (§17.1).
// E25's env.ensure/deps.install are available here, so runtime/package installs and script
// approvals are admitted by the mode; the policy still requires an explicit confirmation.
// `env.system_change` (system-scope mutation) stays an Agent-only category.
const CODE_CATEGORIES: readonly ActionCategory[] = [
  'read', 'write', 'delete', 'system_change', 'runtime.install', 'package.install', 'script.approve'
]
const READ_ONLY_CATEGORIES: readonly ActionCategory[] = ['read']

/**
 * The enforced capability of each mode. `allowedCategories` is the mode's tool allowlist
 * expressed in the Sentinel action taxonomy; a category absent here is blocked by mode
 * regardless of workspace trust, grants, or permission mode. Agent admits every category —
 * the permission engine (not the mode) then blocks model-driven credential entry and gates
 * payment/destructive actions. Reading is permitted in every mode (workspace scoping and the
 * policy engine still apply to out-of-workspace or sensitive reads).
 */
export const MODE_CAPABILITIES: Readonly<Record<ExecutionMode, ModeCapability>> = {
  ask: { ceiling: 'read-only', allowedCategories: READ_ONLY_CATEGORIES },
  plan: { ceiling: 'read-only', allowedCategories: READ_ONLY_CATEGORIES },
  review: { ceiling: 'read-only', allowedCategories: READ_ONLY_CATEGORIES },
  code: { ceiling: 'user-selected', allowedCategories: CODE_CATEGORIES },
  debug: { ceiling: 'user-selected', allowedCategories: CODE_CATEGORIES },
  agent: { ceiling: 'user-selected', allowedCategories: ALL_CATEGORIES },
  // Without a recipe manifest an Automate run is fail-closed to read-only; a manifest widens it.
  automate: { ceiling: 'recipe', allowedCategories: READ_ONLY_CATEGORIES }
}

export type ModeCapabilityDecision =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reason: 'blocked_by_mode' }

const BLOCKED_BY_MODE: ModeCapabilityDecision = { allowed: false, reason: 'blocked_by_mode' }
const ALLOWED: ModeCapabilityDecision = { allowed: true }

export interface ModeCapabilityOptions {
  /** Automate only: the action categories the triggering recipe manifest declares. The effective
   * allowlist is the mode's own categories unioned with these (manifest ∩ user mode, §17.1). */
  readonly recipeCategories?: readonly ActionCategory[]
}

/**
 * Decides whether a mode's allowlist admits an action category, fail-closed. This runs before
 * the permission engine; a `blocked_by_mode` result must be reported as "Blocked by mode." and
 * must NOT fall through to policy, grants, or an approval prompt.
 */
export function evaluateModeCapability(
  mode: ExecutionMode,
  category: ActionCategory,
  options: ModeCapabilityOptions = {}
): ModeCapabilityDecision {
  const capability = MODE_CAPABILITIES[mode]
  if (capability === undefined) return BLOCKED_BY_MODE
  if (capability.allowedCategories.includes(category)) return ALLOWED
  if (capability.ceiling === 'recipe' && options.recipeCategories?.includes(category) === true) {
    return ALLOWED
  }
  return BLOCKED_BY_MODE
}

/** True when the mode can never perform a non-read action, whatever the permission mode or grants. */
export function isReadOnlyMode(mode: ExecutionMode): boolean {
  return MODE_CAPABILITIES[mode]?.ceiling === 'read-only'
}

/**
 * Maps the legacy persisted Run Ledger mode enum (ask/plan/act/autopilot) onto an execution
 * mode. The ledger column migration to the seven-mode vocabulary is deferred, so this alias
 * lets the runtime enforce the real allowlist today without a breaking schema change:
 * `act`/`autopilot` behaved as a full-tool agent, so they resolve to Agent.
 */
export function resolveExecutionMode(ledgerMode: RunLedgerMode): ExecutionMode {
  switch (ledgerMode) {
    case 'ask':
      return 'ask'
    case 'plan':
      return 'plan'
    case 'act':
      return 'agent'
    case 'autopilot':
      return 'agent'
  }
}

/** A chat turn with no explicit user choice keeps behaving as today's full-tool Agent run. */
export const DEFAULT_EXECUTION_MODE: ExecutionMode = 'agent'

/**
 * The seven execution modes do not fit the legacy `runs.mode` CHECK enum
 * (`ask`/`plan`/`act`/`autopilot`). New runs persist their real §17.1 mode in the additive
 * `runs.execution_mode` column and keep `mode` as the closest legacy alias, so the existing
 * enum, the run-list rows, and any older reader stay valid without a table rewrite. The
 * reverse is `resolveExecutionMode` (legacy `mode` → seven-mode), used only when a run has
 * no explicit execution mode.
 */
export function legacyRunModeFor(mode: ExecutionMode): RunLedgerMode {
  switch (mode) {
    case 'ask':
    case 'review':
      return 'ask'
    case 'plan':
      return 'plan'
    case 'automate':
      return 'autopilot'
    case 'agent':
    case 'code':
    case 'debug':
      return 'act'
  }
}
