import { describe, expect, it } from 'vitest'
import {
  actionCategorySchema,
  evaluateActionPolicy,
  policyContextSchema,
  policyDecisionSchema,
  policyDecisionTypeSchema,
  riskLevelSchema,
  type PolicyContext
} from './policy'

const baseContext: PolicyContext = {
  actionCategory: 'read',
  riskLevel: 'low',
  isModelDriven: true,
  hasExplicitUserConfirmation: false,
  hasPreviewConfirmation: false,
  isTargetAppBlocked: false
}

const evaluate = (overrides: Partial<PolicyContext> = {}) =>
  evaluateActionPolicy({ ...baseContext, ...overrides })

describe('Sentinel policy schemas', () => {
  it('accepts every supported risk level', () => {
    expect(
      riskLevelSchema.options.map((riskLevel) =>
        riskLevelSchema.parse(riskLevel)
      )
    ).toEqual(['low', 'medium', 'high', 'destructive'])
  })

  it('accepts every supported action category', () => {
    expect(
      actionCategorySchema.options.map((category) =>
        actionCategorySchema.parse(category)
      )
    ).toEqual([
      'read',
      'write',
      'delete',
      'external_send',
      'payment',
      'credential',
      'system_change',
      'computer_input',
      // E25: the environment/provisioning categories.
      'runtime.install',
      'package.install',
      'env.system_change',
      'script.approve'
    ])
  })

  it('accepts only allow, confirm, and block decision types', () => {
    expect(policyDecisionTypeSchema.options).toEqual([
      'allow',
      'confirm',
      'block'
    ])
    expect(policyDecisionTypeSchema.safeParse('ask').success).toBe(false)
  })

  it('validates a complete policy context and rejects extra fields', () => {
    expect(policyContextSchema.safeParse(baseContext).success).toBe(true)
    expect(
      policyContextSchema.safeParse({ ...baseContext, untrusted: true }).success
    ).toBe(false)
  })

  it('validates every evaluator decision shape', () => {
    const decisions = [
      evaluate(),
      evaluate({ riskLevel: 'destructive' }),
      evaluate({ actionCategory: 'payment' })
    ]

    expect(
      decisions.every((decision) => policyDecisionSchema.safeParse(decision).success)
    ).toBe(true)
  })
})

describe('evaluateActionPolicy', () => {
  it.each(['low', 'medium', 'high'] as const)(
    'allows an ordinary %s-risk action',
    (riskLevel) => {
      expect(evaluate({ riskLevel })).toEqual({
        decision: 'allow',
        reason: 'policy_requirements_satisfied'
      })
    }
  )

  it('always blocks model-driven credential entry', () => {
    expect(
      evaluate({
        actionCategory: 'credential',
        riskLevel: 'destructive',
        hasExplicitUserConfirmation: true,
        hasPreviewConfirmation: true
      })
    ).toEqual({
      decision: 'block',
      reason: 'model_driven_credential_entry_blocked'
    })
  })

  it('allows user-driven credential entry when no other rule applies', () => {
    expect(
      evaluate({ actionCategory: 'credential', isModelDriven: false })
    ).toEqual({
      decision: 'allow',
      reason: 'policy_requirements_satisfied'
    })
  })

  it('blocks a payment without explicit user confirmation', () => {
    expect(evaluate({ actionCategory: 'payment' })).toEqual({
      decision: 'block',
      reason: 'payment_confirmation_required'
    })
  })

  it('allows a payment after explicit user confirmation', () => {
    expect(
      evaluate({
        actionCategory: 'payment',
        riskLevel: 'high',
        hasExplicitUserConfirmation: true
      })
    ).toEqual({
      decision: 'allow',
      reason: 'policy_requirements_satisfied'
    })
  })

  it('requires explicit confirmation for destructive actions', () => {
    expect(evaluate({ riskLevel: 'destructive' })).toEqual({
      decision: 'confirm',
      reason: 'destructive_confirmation_required',
      confirmation: 'explicit_user'
    })
  })

  it('allows a destructive action after explicit confirmation', () => {
    expect(
      evaluate({
        actionCategory: 'delete',
        riskLevel: 'destructive',
        hasExplicitUserConfirmation: true
      })
    ).toEqual({
      decision: 'allow',
      reason: 'policy_requirements_satisfied'
    })
  })

  it('requires preview confirmation before an external send', () => {
    expect(evaluate({ actionCategory: 'external_send' })).toEqual({
      decision: 'confirm',
      reason: 'external_send_preview_required',
      confirmation: 'preview'
    })
  })

  it('allows an external send after preview confirmation', () => {
    expect(
      evaluate({
        actionCategory: 'external_send',
        hasPreviewConfirmation: true
      })
    ).toEqual({
      decision: 'allow',
      reason: 'policy_requirements_satisfied'
    })
  })

  it('requires both preview and explicit confirmation for a destructive external send', () => {
    expect(
      evaluate({
        actionCategory: 'external_send',
        riskLevel: 'destructive',
        hasPreviewConfirmation: true
      })
    ).toEqual({
      decision: 'confirm',
      reason: 'destructive_confirmation_required',
      confirmation: 'explicit_user'
    })
  })

  it('denies computer input into a blocked app', () => {
    expect(
      evaluate({
        actionCategory: 'computer_input',
        hasExplicitUserConfirmation: true,
        isTargetAppBlocked: true
      })
    ).toEqual({
      decision: 'block',
      reason: 'blocked_app_input_denied'
    })
  })

  it('denies an unknown action category by default', () => {
    expect(
      evaluateActionPolicy({ ...baseContext, actionCategory: 'launch_missiles' })
    ).toEqual({
      decision: 'block',
      reason: 'unknown_action_denied'
    })
  })

  it.each([
    undefined,
    null,
    {},
    { ...baseContext, riskLevel: 'unrated' },
    { ...baseContext, hasExplicitUserConfirmation: 'yes' }
  ])('fails closed for invalid context %#', (context) => {
    expect(evaluateActionPolicy(context)).toEqual({
      decision: 'block',
      reason: 'invalid_policy_context'
    })
  })

  it('is pure and does not mutate its input', () => {
    const context = Object.freeze({
      ...baseContext,
      actionCategory: 'external_send' as const
    })

    const firstDecision = evaluateActionPolicy(context)
    const secondDecision = evaluateActionPolicy(context)

    expect(secondDecision).toEqual(firstDecision)
    expect(context).toEqual({
      ...baseContext,
      actionCategory: 'external_send'
    })
  })
})
