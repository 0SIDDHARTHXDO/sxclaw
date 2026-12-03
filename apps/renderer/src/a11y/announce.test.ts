import { describe, expect, it } from 'vitest'
import { PoliteCoalescer } from './announce'

describe('PoliteCoalescer', () => {
  it('emits the first message immediately', () => {
    const c = new PoliteCoalescer()
    expect(c.submit('a', 0)).toEqual({ emit: 'a' })
  })

  it('defers a second message inside the 1 s window', () => {
    const c = new PoliteCoalescer()
    c.submit('a', 0)
    expect(c.submit('b', 500)).toEqual({ deferUntilMs: 1000 })
    expect(c.hasPending).toBe(true)
  })

  it('coalesces a burst to the newest message (queued after the first deferral)', () => {
    const c = new PoliteCoalescer()
    c.submit('a', 0)
    c.submit('b', 400)
    expect(c.submit('c', 700)).toEqual({ queued: true })
    // Not yet due at 900ms.
    expect(c.flush(900)).toBeNull()
    // At 1000ms the newest ('c') wins, 'b' is dropped.
    expect(c.flush(1000)).toEqual({ emit: 'c' })
    expect(c.hasPending).toBe(false)
  })

  it('emits again immediately once a full second has elapsed', () => {
    const c = new PoliteCoalescer()
    c.submit('a', 0)
    expect(c.submit('b', 1000)).toEqual({ emit: 'b' })
  })

  it('flush is a no-op when nothing is pending', () => {
    const c = new PoliteCoalescer()
    c.submit('a', 0)
    expect(c.flush(2000)).toBeNull()
  })

  it('rate-limits the next message relative to the last actual emit', () => {
    const c = new PoliteCoalescer()
    c.submit('a', 0)
    c.submit('b', 500)
    c.flush(1000) // emits 'b', lastEmit now 1000
    expect(c.submit('d', 1200)).toEqual({ deferUntilMs: 2000 })
  })
})
