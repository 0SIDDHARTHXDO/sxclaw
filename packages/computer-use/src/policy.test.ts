import { describe, it, expect } from 'vitest'
import { PolicyEngine } from './policy'

function decideAt(autonomy: number, action: string, args: Record<string, unknown> = {}) {
  return new PolicyEngine(autonomy).decide(action, args)
}

describe('PolicyEngine — autonomy clamp (constructor)', () => {
  it('defaults to autonomy 0', () => {
    expect(new PolicyEngine().autonomy).toBe(0)
  })

  it('clamps a level above 3 down to 3', () => {
    expect(new PolicyEngine(99).autonomy).toBe(3)
  })

  it('clamps a negative level up to 0', () => {
    expect(new PolicyEngine(-5).autonomy).toBe(0)
  })

  it('floors a fractional level (2.7 → 2)', () => {
    expect(new PolicyEngine(2.7).autonomy).toBe(2)
  })
})

describe('PolicyEngine — ratchetDown (one-way downward)', () => {
  it('lowers autonomy toward the given level', () => {
    const engine = new PolicyEngine(3)
    engine.ratchetDown(1)
    expect(engine.autonomy).toBe(1)
  })

  it('never raises autonomy above the current level', () => {
    const engine = new PolicyEngine(1)
    engine.ratchetDown(3)
    expect(engine.autonomy).toBe(1)
  })

  it('floors the target at 0', () => {
    const engine = new PolicyEngine(2)
    engine.ratchetDown(-5)
    expect(engine.autonomy).toBe(0)
  })

  it('floors a fractional target (1.9 → 1)', () => {
    const engine = new PolicyEngine(3)
    engine.ratchetDown(1.9)
    expect(engine.autonomy).toBe(1)
  })
})

describe('PolicyEngine.decide — low risk', () => {
  it('allows a low-risk action even at autonomy 0', () => {
    const d = decideAt(0, 'screenshot')
    expect(d.allow).toBe(true)
    expect(d.requiresGrant).toBe(false)
    expect(d.risk).toBe('low')
    expect(d.reason).toBe('allowed by table')
  })
})

describe('PolicyEngine.decide — medium risk', () => {
  it('requires a grant at autonomy 0', () => {
    const d = decideAt(0, 'open_application')
    expect(d.allow).toBe(false)
    expect(d.requiresGrant).toBe(true)
    expect(d.risk).toBe('medium')
    expect(d.reason).toContain('Autonomy 0 requires confirmation')
  })

  it('allows at autonomy 1 and above', () => {
    expect(decideAt(1, 'open_application').allow).toBe(true)
    expect(decideAt(2, 'scroll').allow).toBe(true)
    expect(decideAt(3, 'open_application').allow).toBe(true)
  })
})

describe('PolicyEngine.decide — high risk (generic)', () => {
  it('denies at autonomy 0', () => {
    const d = decideAt(0, 'type')
    expect(d.allow).toBe(false)
    expect(d.risk).toBe('high')
  })

  it('denies at autonomy 1', () => {
    const d = decideAt(1, 'type')
    expect(d.allow).toBe(false)
    expect(d.reason).toContain('Autonomy 1 confirms high-risk')
  })

  it('allows a generic high action (type) at autonomy 2', () => {
    const d = decideAt(2, 'type')
    expect(d.allow).toBe(true)
    expect(d.requiresGrant).toBe(false)
  })

  it('allows at autonomy 3', () => {
    expect(decideAt(3, 'left_click').allow).toBe(true)
  })
})

describe('PolicyEngine.decide — high risk code_patch special-case', () => {
  it('still denies code_patch at autonomy 2', () => {
    const d = decideAt(2, 'code_patch')
    expect(d.allow).toBe(false)
    expect(d.risk).toBe('high')
    expect(d.reason).toContain('Autonomy 2 still confirms')
  })

  it('allows code_patch at autonomy 3', () => {
    expect(decideAt(3, 'code_patch').allow).toBe(true)
  })
})

describe('PolicyEngine.decide — critical risk', () => {
  it('denies a critical action at autonomy 0', () => {
    const d = decideAt(0, 'adobe_run_script')
    expect(d.allow).toBe(false)
    expect(d.requiresGrant).toBe(true)
    expect(d.risk).toBe('critical')
    expect(d.reason).toContain('CRITICAL actions require typed confirmation')
  })

  it('denies a critical action even at autonomy 3', () => {
    const d = decideAt(3, 'adobe_run_script')
    expect(d.allow).toBe(false)
    expect(d.requiresGrant).toBe(true)
  })
})

describe('PolicyEngine.decide — decision invariants', () => {
  it('keeps allow as the exact negation of requiresGrant across a sweep', () => {
    const actions = ['screenshot', 'open_application', 'type', 'code_patch', 'adobe_run_script']
    for (let autonomy = 0; autonomy <= 3; autonomy += 1) {
      for (const action of actions) {
        const d = decideAt(autonomy, action)
        expect(d.allow).toBe(!d.requiresGrant)
      }
    }
  })

  it('threads the classified risk into the decision', () => {
    expect(decideAt(0, 'screenshot').risk).toBe('low')
    expect(decideAt(3, 'adobe_run_script').risk).toBe('critical')
  })
})

describe('PolicyEngine — ratchet changes decisions end-to-end', () => {
  it('turns an allowed high action into a grant-required one after ratchetDown(0)', () => {
    const engine = new PolicyEngine(3)
    expect(engine.decide('type', {}).allow).toBe(true)
    engine.ratchetDown(0)
    const d = engine.decide('type', {})
    expect(d.allow).toBe(false)
    expect(d.requiresGrant).toBe(true)
  })
})