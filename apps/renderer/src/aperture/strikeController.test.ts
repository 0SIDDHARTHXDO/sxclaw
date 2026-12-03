import { describe, expect, it } from 'vitest'
import { StrikeRateLimiter, shouldStrike, strikeTone } from './strikeController'

describe('strikeTone', () => {
  it('never strikes on read-only actions (the Strike only means "something changed")', () => {
    for (const t of ['file.read', 'screenshot', 'page.read', 'search']) {
      expect(strikeTone(t)).toBeNull()
      expect(shouldStrike(t)).toBe(false)
    }
  })
  it('strikes amber on destructive or outbound actions', () => {
    for (const t of ['file.delete', 'shell.write', 'message.send', 'form.submit', 'purchase']) {
      expect(strikeTone(t)).toBe('amber')
    }
  })
  it('strikes volt on ordinary mutating actions', () => {
    for (const t of ['click', 'type', 'scroll', 'file.write', 'app.launch', 'browser.navigate']) {
      expect(strikeTone(t)).toBe('volt')
    }
  })
})

describe('StrikeRateLimiter', () => {
  it('fires immediately when outside the 160 ms window', () => {
    const rl = new StrikeRateLimiter()
    expect(rl.submit(0)).toEqual({ emit: true, count: 1 })
    expect(rl.submit(200)).toEqual({ emit: true, count: 1 })
  })

  it('coalesces commits inside the window and flushes the count when it elapses', () => {
    const rl = new StrikeRateLimiter()
    expect(rl.submit(0)).toEqual({ emit: true, count: 1 })
    expect(rl.submit(50)).toEqual({ emit: false, dueMs: 160 })
    expect(rl.submit(120)).toEqual({ emit: false, dueMs: 160 })
    expect(rl.hasPending).toBe(true)
    // Before the window elapses, flush is a no-op.
    expect(rl.flush(150)).toEqual({ emit: false })
    // At the window edge the two coalesced commits emit as one mark labelled x2.
    expect(rl.flush(160)).toEqual({ emit: true, count: 2 })
    expect(rl.hasPending).toBe(false)
  })

  it('rolls pending commits into the next immediate emit', () => {
    const rl = new StrikeRateLimiter()
    rl.submit(0) // emit count 1
    rl.submit(40) // pending 1
    rl.submit(80) // pending 2
    // Next submit past the window emits and carries the pending count with it.
    expect(rl.submit(300)).toEqual({ emit: true, count: 3 })
  })
})
