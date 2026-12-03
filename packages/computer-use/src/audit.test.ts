import { describe, expect, it } from 'vitest'
import { AuditChain } from './audit'

describe('AuditChain append observers', () => {
  it('observes the committed event without changing chain integrity', () => {
    const observed: string[] = []
    const chain = new AuditChain({
      onAppend: (event) => observed.push(`${event.seq}:${event.type}`)
    })

    const event = chain.append('action', 'session-1', { name: 'left_click', ok: true })

    expect(observed).toEqual(['1:action'])
    expect(event.prevHash).toBe('0'.repeat(64))
    expect(chain.verify()).toEqual({ ok: true, brokenAt: null })
  })

  it('keeps appending when an observer fails', () => {
    const chain = new AuditChain({ onAppend: () => { throw new Error('telemetry unavailable') } })

    chain.append('one', 'session-1', {})
    chain.append('two', 'session-1', {})

    expect(chain.length).toBe(2)
    expect(chain.verify()).toEqual({ ok: true, brokenAt: null })
  })
})
