import { z } from 'zod'

export const riskLevelSchema = z.enum([
  'low',
  'medium',
  'high',
  'destructive'
])

export const actionCategorySchema = z.enum([
  'read',
  'write',
  'delete',
  'external_send',
  'payment',
  'credential',
  'system_change',
  'computer_input',
  // E25: the environment/provisioning categories. They are separate from
  // `system_change` so an install's consent record says what was authorised.
  'runtime.install',
  'package.install',
  'env.system_change',
  'script.approve'
])

export const policyContextSchema = z
  .object({
    actionCategory: actionCategorySchema,
    riskLevel: riskLevelSchema,
    isModelDriven: z.boolean(),
    hasExplicitUserConfirmation: z.boolean(),
    hasPreviewConfirmation: z.boolean(),
    isTargetAppBlocked: z.boolean()
  })
  .strict()

export const policyDecisionTypeSchema = z.enum(['allow', 'confirm', 'block'])

const allowDecisionSchema = z.object({
  decision: z.literal('allow'),
  reason: z.literal('policy_requirements_satisfied')
})

const confirmDecisionSchema = z.object({
  decision: z.literal('confirm'),
  reason: z.enum([
    'destructive_confirmation_required',
    'external_send_preview_required',
    'environment_action_confirmation_required',
    'env_system_change_confirmation_required'
  ]),
  confirmation: z.enum(['explicit_user', 'preview'])
})

const blockDecisionSchema = z.object({
  decision: z.literal('block'),
  reason: z.enum([
    'model_driven_credential_entry_blocked',
    'payment_confirmation_required',
    'blocked_app_input_denied',
    'unknown_action_denied',
    'invalid_policy_context'
  ])
})

export const policyDecisionSchema = z.discriminatedUnion('decision', [
  allowDecisionSchema,
  confirmDecisionSchema,
  blockDecisionSchema
])

export type RiskLevel = z.infer<typeof riskLevelSchema>
export type ActionCategory = z.infer<typeof actionCategorySchema>
export type PolicyContext = z.infer<typeof policyContextSchema>
export type PolicyDecisionType = z.infer<typeof policyDecisionTypeSchema>
export type PolicyDecision = z.infer<typeof policyDecisionSchema>

/**
 * Evaluates an untrusted action request against Sentinel's fail-closed policy.
 * The function accepts unknown input so callers cannot bypass runtime validation.
 */
export function evaluateActionPolicy(context: unknown): PolicyDecision {
  if (
    typeof context === 'object' &&
    context !== null &&
    'actionCategory' in context &&
    !actionCategorySchema.safeParse(context.actionCategory).success
  ) {
    return { decision: 'block', reason: 'unknown_action_denied' }
  }

  const parsedContext = policyContextSchema.safeParse(context)

  if (!parsedContext.success) {
    return { decision: 'block', reason: 'invalid_policy_context' }
  }

  const policy = parsedContext.data

  if (policy.actionCategory === 'credential' && policy.isModelDriven) {
    return {
      decision: 'block',
      reason: 'model_driven_credential_entry_blocked'
    }
  }

  if (
    policy.actionCategory === 'payment' &&
    !policy.hasExplicitUserConfirmation
  ) {
    return { decision: 'block', reason: 'payment_confirmation_required' }
  }

  if (
    policy.actionCategory === 'computer_input' &&
    policy.isTargetAppBlocked
  ) {
    return { decision: 'block', reason: 'blocked_app_input_denied' }
  }

  // E25's environment categories are consent-bearing by construction. An install
  // (tier 2) and an environment/system change (always prompt) may never be allowed
  // by a permissive permission mode alone: the user has to confirm THIS action, after
  // which `hasExplicitUserConfirmation` is true and the action proceeds under the
  // other policy rules. `script.approve` is the same shape: approving a project
  // install script is an explicit decision, not an implicit side effect of a run.
  if (
    (policy.actionCategory === 'runtime.install' ||
      policy.actionCategory === 'package.install' ||
      policy.actionCategory === 'script.approve' ||
      policy.actionCategory === 'env.system_change') &&
    !policy.hasExplicitUserConfirmation
  ) {
    return {
      decision: 'confirm',
      reason:
        policy.actionCategory === 'env.system_change'
          ? 'env_system_change_confirmation_required'
          : 'environment_action_confirmation_required',
      confirmation: 'explicit_user'
    }
  }

  if (
    policy.actionCategory === 'external_send' &&
    !policy.hasPreviewConfirmation
  ) {
    return {
      decision: 'confirm',
      reason: 'external_send_preview_required',
      confirmation: 'preview'
    }
  }

  if (policy.riskLevel === 'destructive' && !policy.hasExplicitUserConfirmation) {
    return {
      decision: 'confirm',
      reason: 'destructive_confirmation_required',
      confirmation: 'explicit_user'
    }
  }

  return { decision: 'allow', reason: 'policy_requirements_satisfied' }
}
