import { describe, expect, it } from 'vitest'
import {
  ACTION_KIND_GLYPH, actionVerb, aggregateVerb, hostOf, actionLocation, actionDescription,
  showsResidency, residencyGlyphKind, formatActionDuration,
} from './actionRowModel'
import type { ActionState } from './runsStore'
import type { ActionKind, Target } from './events'

const act = (p: Partial<ActionState> & { kind: ActionKind; target: Target }): ActionState => ({
  actionId: 'a', stepId: 's', residency: 'local', destructive: false, status: 'completed',
  committed: false, attempt: 1, maxAttempts: 1, retrying: false, seq: 0, ...p,
})

describe('§10.3 action row model', () => {
  it('maps every action kind to a glyph name and a verb', () => {
    const kinds: ActionKind[] = ['click', 'type', 'read', 'write', 'navigate', 'command', 'screenshot', 'wait', 'ask', 'request']
    for (const k of kinds) {
      expect(ACTION_KIND_GLYPH[k].length).toBeGreaterThan(0)
      expect(actionVerb(k).length).toBeGreaterThan(0)
      expect(aggregateVerb(k).length).toBeGreaterThan(0)
    }
    expect(actionVerb('click')).toBe('Click')
    expect(aggregateVerb('read')).toBe('Read')
  })

  it('extracts a host without throwing on malformed urls', () => {
    expect(hostOf('https://expenses.acme.com/expense/new?tab=1')).toBe('expenses.acme.com')
    expect(hostOf('not-a-url')).toBeUndefined()
  })

  it('builds the location suffix from app + host/path', () => {
    expect(actionLocation({ label: 'Submit', app: 'Chrome', url: 'https://expenses.acme.com/x' })).toBe('Chrome · expenses.acme.com')
    expect(actionLocation({ label: 'invoice.pdf', path: '/Invoices/2026-08' })).toBe('/Invoices/2026-08')
    expect(actionLocation({ label: 'Submit', app: 'Chrome' })).toBe('Chrome')
    expect(actionLocation({ label: 'bare' })).toBeUndefined()
  })

  it('describes a single action and flags off-device residency only', () => {
    const d = actionDescription(act({ kind: 'click', target: { label: 'Submit expense', app: 'Chrome', url: 'https://expenses.acme.com/x' } }))
    expect(d).toEqual({ verb: 'Click', target: 'Submit expense', location: 'Chrome · expenses.acme.com' })
    expect(showsResidency({ residency: 'local' })).toBe(false)
    expect(showsResidency({ residency: 'cloud' })).toBe(true)
    expect(residencyGlyphKind('local')).toBe('local')
    expect(residencyGlyphKind('lan')).toBe('hybrid')
    expect(residencyGlyphKind('cloud')).toBe('cloud')
  })

  it('formats action durations in mono', () => {
    expect(formatActionDuration(1200)).toBe('1.2s')
    expect(formatActionDuration(800)).toBe('800ms')
    expect(formatActionDuration(0)).toBe('0ms')
  })
})
