// §30.1 permission modes — the user's risk tolerance for an action, orthogonal to the §17
// execution mode (what a MODE may do). Rule 6 of the §30.3 evaluation order: mode allowlist
// (1) → hard denies (2) → hard guards (3) → workspace policy (4) → active grants (5) →
// PERMISSION MODE DEFAULT (6) → prompt (7). Because it is rule 6, every earlier rule has
// already had its say, so this resolver must never widen access a later rule could not.
//
// Pure + shared so the producer (main, the policy engine) and the presentation layer
// (renderer, the Trust Bar chip) can never disagree about a mode's meaning.
import { z } from 'zod'
import type { ActionCategory } from './policy'

export const permissionModeSchema = z.enum([
  'read-only',
  'ask',
  'trust-task',
  'trust-workspace',
  'full'
])

export type PermissionMode = z.infer<typeof permissionModeSchema>

/** Today's behaviour, kept explicit: every non-read action prompts. */
export const DEFAULT_PERMISSION_MODE: PermissionMode = 'ask'

/** What rule 6 decides for one action, given the mode and the action's category. */
export type PermissionModeOutcome = 'allow' | 'prompt' | 'block'

/**
 * The default the permission mode supplies for an action that reached rule 6.
 *
 * - A read is never blocked or prompted by a permission mode (the mode allowlist already
 *   governs reads; a permission mode is a cap on ACTIONS, not on reading).
 * - `read-only` blocks every non-read action outright — never prompted (§30.1) — which is the
 *   §113 acceptance: the action is blocked, logged, and the file still exists.
 * - `ask` and `trust-task` prompt (a task grant covers a repeat approval via rule 5).
 * - `trust-workspace` and `full` are the permissive modes; their in-workspace / hard-guard
 *   nuance is handled by the caller's workspace-policy + hard-guard layers, which run earlier.
 *   This resolver answers only what those layers leave to rule 6: prompt (trust-workspace still
 *   prompts outside the root / for destructive / network) and allow (full, whose only remaining
 *   guards are the rule-3 hard guards).
 */
/**
 * E25 environment categories are consent-bearing in every permission mode. Rule 6
 * may not auto-allow them; an earlier rule already prompts, and this keeps a later
 * resolver from widening it. A recorded grant (rule 5) can still satisfy a repeat.
 */
const ENVIRONMENT_ACTION_CATEGORIES: ReadonlySet<ActionCategory> = new Set<ActionCategory>([
  'runtime.install',
  'package.install',
  'env.system_change',
  'script.approve'
])

export function permissionModeDefault(mode: PermissionMode, category: ActionCategory): 'allow' | 'prompt' | 'block' {
  if (category === 'read') return 'allow'
  switch (mode) {
    case 'read-only':
      return 'block'
    case 'ask':
    case 'trust-task':
    case 'trust-workspace':
      return 'prompt'
    case 'full':
      return ENVIRONMENT_ACTION_CATEGORIES.has(category) ? 'prompt' : 'allow'
  }
}
