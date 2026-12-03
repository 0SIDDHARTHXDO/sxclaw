import { describe, expect, it } from 'vitest'
import type { ActionCategory } from './policy'
import {
  DEFAULT_EXECUTION_MODE,
  MODE_CAPABILITIES,
  evaluateModeCapability,
  executionModeSchema,
  isReadOnlyMode,
  legacyRunModeFor,
  resolveExecutionMode,
  type ExecutionMode
} from './modes'

const ALL: readonly ActionCategory[] = [
  'read', 'write', 'delete', 'external_send', 'payment', 'credential', 'system_change', 'computer_input'
]
const permitted = (mode: ExecutionMode): ActionCategory[] =>
  ALL.filter((category) => evaluateModeCapability(mode, category).allowed)

describe('execution mode allowlist (arreui §17.1 / §30.3 rule 1)', () => {
  it('accepts the seven PRD modes and rejects the legacy ledger vocabulary', () => {
    expect(executionModeSchema.options).toEqual(['ask', 'plan', 'agent', 'code', 'debug', 'review', 'automate'])
    expect(executionModeSchema.safeParse('act').success).toBe(false)
    expect(executionModeSchema.safeParse('autopilot').success).toBe(false)
  })

  it('permits reading in every mode', () => {
    for (const mode of executionModeSchema.options) {
      expect(evaluateModeCapability(mode, 'read').allowed).toBe(true)
    }
  })

  it('yields the exact permitted tool set for each mode', () => {
    // Read-only modes: a hard cap at read, whatever the permission mode or grants.
    expect(permitted('ask')).toEqual(['read'])
    expect(permitted('plan')).toEqual(['read'])
    expect(permitted('review')).toEqual(['read'])
    // Code/Debug: workspace file R/W, delete, and in-workspace exec; no computer control, no network.
    expect(permitted('code')).toEqual(['read', 'write', 'delete', 'system_change'])
    expect(permitted('debug')).toEqual(['read', 'write', 'delete', 'system_change'])
    // Agent admits every category; the permission engine, not the mode, blocks credential/payment.
    expect(permitted('agent')).toEqual(ALL)
    // Automate with no recipe manifest is fail-closed to read-only.
    expect(permitted('automate')).toEqual(['read'])
  })

  it('blocks the same write/exec/control request outside each mode allowlist', () => {
    const guarded: readonly ActionCategory[] = ['write', 'delete', 'system_change', 'computer_input', 'external_send']
    for (const category of guarded) {
      for (const mode of ['ask', 'plan', 'review'] as const) {
        expect(evaluateModeCapability(mode, category)).toEqual({ allowed: false, reason: 'blocked_by_mode' })
      }
    }
    // Computer control and network are excluded from Code/Debug even though writes are allowed.
    for (const mode of ['code', 'debug'] as const) {
      expect(evaluateModeCapability(mode, 'write').allowed).toBe(true)
      expect(evaluateModeCapability(mode, 'computer_input').allowed).toBe(false)
      expect(evaluateModeCapability(mode, 'external_send').allowed).toBe(false)
    }
  })

  it('widens Automate only by the recipe manifest categories (manifest ∩ mode)', () => {
    expect(evaluateModeCapability('automate', 'write').allowed).toBe(false)
    expect(evaluateModeCapability('automate', 'write', { recipeCategories: ['write'] }).allowed).toBe(true)
    // A category the manifest does not declare stays blocked.
    expect(evaluateModeCapability('automate', 'delete', { recipeCategories: ['write'] }).allowed).toBe(false)
    // The manifest never widens a read-only mode — it only applies to the recipe ceiling.
    expect(evaluateModeCapability('ask', 'write', { recipeCategories: ['write'] }).allowed).toBe(false)
  })

  it('classifies the read-only ceiling that no grant can escalate', () => {
    expect(isReadOnlyMode('ask')).toBe(true)
    expect(isReadOnlyMode('plan')).toBe(true)
    expect(isReadOnlyMode('review')).toBe(true)
    expect(isReadOnlyMode('code')).toBe(false)
    expect(isReadOnlyMode('debug')).toBe(false)
    expect(isReadOnlyMode('agent')).toBe(false)
    expect(isReadOnlyMode('automate')).toBe(false)
  })

  it('exposes a capability record for every mode so the Ledger can show the allowlist', () => {
    for (const mode of executionModeSchema.options) {
      const capability = MODE_CAPABILITIES[mode]
      expect(capability.allowedCategories).toContain('read')
      expect(['read-only', 'user-selected', 'recipe']).toContain(capability.ceiling)
    }
  })

  it('maps the legacy persisted ledger mode onto an execution mode', () => {
    expect(resolveExecutionMode('ask')).toBe('ask')
    expect(resolveExecutionMode('plan')).toBe('plan')
    expect(resolveExecutionMode('act')).toBe('agent')
    expect(resolveExecutionMode('autopilot')).toBe('agent')
  })

  it('maps each execution mode onto the closest legacy persisted ledger alias', () => {
    // Review is read-only like Ask; Automate behaves like the fully-tooled Autopilot; the
    // mutating workspace modes keep the legacy 'act' alias. This is the inverse of
    // resolveExecutionMode and only ever narrows, never widens, the stored mode.
    expect(legacyRunModeFor('ask')).toBe('ask')
    expect(legacyRunModeFor('review')).toBe('ask')
    expect(legacyRunModeFor('plan')).toBe('plan')
    expect(legacyRunModeFor('automate')).toBe('autopilot')
    expect(legacyRunModeFor('agent')).toBe('act')
    expect(legacyRunModeFor('code')).toBe('act')
    expect(legacyRunModeFor('debug')).toBe('act')
    expect(DEFAULT_EXECUTION_MODE).toBe('agent')
  })
})
