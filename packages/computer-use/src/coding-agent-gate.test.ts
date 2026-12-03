import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MAX_REPAIR_ATTEMPTS,
  gateAgentTool,
  nextRepairDecision,
  type AgentToolCapability,
  type CodePermissionLevel
} from './coding-agent'

describe('gateAgentTool — permission levels (§7.4)', () => {
  it('denies any capability above the workspace level', () => {
    expect(gateAgentTool({ capability: 'edit', level: 'propose' }).outcome).toBe('deny')
    expect(gateAgentTool({ capability: 'execute', level: 'edit' }).outcome).toBe('deny')
    expect(gateAgentTool({ capability: 'propose', level: 'read-only' }).outcome).toBe('deny')
  })

  it('allows inspection at every level', () => {
    const levels: CodePermissionLevel[] = ['read-only', 'propose', 'edit', 'execute']
    for (const level of levels) {
      expect(gateAgentTool({ capability: 'inspect', level }).outcome).toBe('allow')
    }
  })

  it('allows generating a patch at PROPOSE but requires consent to APPLY it', () => {
    expect(gateAgentTool({ capability: 'propose', level: 'propose' }).outcome).toBe('allow')
    expect(gateAgentTool({ capability: 'propose', level: 'propose', isApply: true }).outcome).toBe('confirm')
    // Even at EXECUTE, applying a patch still asks.
    expect(gateAgentTool({ capability: 'propose', level: 'execute', isApply: true }).outcome).toBe('confirm')
  })

  it('allows a plain file edit at EDIT without asking', () => {
    expect(gateAgentTool({ capability: 'edit', level: 'edit' }).outcome).toBe('allow')
  })

  it('always asks for network-affecting actions, even at EXECUTE', () => {
    expect(gateAgentTool({ capability: 'execute', level: 'execute', networkAffecting: true }).outcome).toBe('confirm')
    expect(gateAgentTool({ capability: 'edit', level: 'edit', networkAffecting: true }).outcome).toBe('confirm')
  })

  it('allows execute at EXECUTE for a non-network command', () => {
    expect(gateAgentTool({ capability: 'execute', level: 'execute' }).outcome).toBe('allow')
  })

  it('is total — an unmapped-looking capability still yields a defined verdict', () => {
    // Every capability in the union has a mapping; this guards the exhaustiveness.
    const caps: AgentToolCapability[] = ['inspect', 'propose', 'edit', 'execute']
    for (const capability of caps) {
      const verdict = gateAgentTool({ capability, level: 'execute' })
      expect(['allow', 'confirm', 'deny']).toContain(verdict.outcome)
    }
  })
})

describe('nextRepairDecision — bounded repair (§7.5)', () => {
  it('permits attempts up to the cap then stops', () => {
    expect(nextRepairDecision({ maxAttempts: 3, attemptsUsed: 0 })).toMatchObject({ proceed: true, attempt: 1 })
    expect(nextRepairDecision({ maxAttempts: 3, attemptsUsed: 2 })).toMatchObject({ proceed: true, attempt: 3 })
    expect(nextRepairDecision({ maxAttempts: 3, attemptsUsed: 3 }).proceed).toBe(false)
  })

  it('never repairs when the cap is zero', () => {
    expect(nextRepairDecision({ maxAttempts: 0, attemptsUsed: 0 }).proceed).toBe(false)
  })

  it('falls back to the default cap for an invalid maxAttempts', () => {
    const decision = nextRepairDecision({ maxAttempts: -5, attemptsUsed: DEFAULT_MAX_REPAIR_ATTEMPTS })
    expect(decision.proceed).toBe(false)
  })
})
