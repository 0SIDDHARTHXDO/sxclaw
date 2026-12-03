import { describe, it, expect } from 'vitest'
import { ActuationLease } from './lease'

describe('ActuationLease — initial state', () => {
  it('starts unowned, generation 0, and not stopped', () => {
    const lease = new ActuationLease()
    expect(lease.owner).toBeNull()
    expect(lease.generation).toBe(0)
    expect(lease.stopped).toBe(false)
  })
})

describe('ActuationLease — acquire', () => {
  it('acquires a free lease, records the owner, and bumps generation to 1', () => {
    const lease = new ActuationLease()
    expect(lease.acquire('session-a')).toBe(true)
    expect(lease.owner).toBe('session-a')
    expect(lease.generation).toBe(1)
    expect(lease.stopped).toBe(false)
  })

  it('rejects an empty-owner acquire and leaves state untouched', () => {
    const lease = new ActuationLease()
    expect(lease.acquire('')).toBe(false)
    expect(lease.owner).toBeNull()
    expect(lease.generation).toBe(0)
  })

  it('rejects acquisition while already held, by same or different owner', () => {
    const lease = new ActuationLease()
    expect(lease.acquire('a')).toBe(true)
    expect(lease.acquire('b')).toBe(false)
    expect(lease.acquire('a')).toBe(false)
    expect(lease.owner).toBe('a')
    expect(lease.generation).toBe(1)
  })

  it('can be acquired again after an emergency stop, clearing the stopped flag', () => {
    const lease = new ActuationLease()
    lease.acquire('a')
    lease.emergencyStop()
    expect(lease.stopped).toBe(true)
    expect(lease.acquire('c')).toBe(true)
    expect(lease.owner).toBe('c')
    expect(lease.stopped).toBe(false)
  })
})

describe('ActuationLease — generation counter', () => {
  it('increments on each successful acquire across acquire/release/acquire', () => {
    const lease = new ActuationLease()
    lease.acquire('a')
    lease.release('a')
    lease.acquire('b')
    expect(lease.generation).toBe(2)
  })

  it('does not increment on a rejected acquire', () => {
    const lease = new ActuationLease()
    lease.acquire('a')
    lease.acquire('b')
    expect(lease.generation).toBe(1)
  })

  it('increments on emergencyStop', () => {
    const lease = new ActuationLease()
    lease.acquire('a')
    lease.emergencyStop()
    expect(lease.generation).toBe(2)
  })

  it('does not change on release', () => {
    const lease = new ActuationLease()
    lease.acquire('a')
    lease.release('a')
    expect(lease.generation).toBe(1)
  })
})

describe('ActuationLease — assert', () => {
  it('does not throw for the current holder', () => {
    const lease = new ActuationLease()
    lease.acquire('a')
    expect(() => lease.assert('a')).not.toThrow()
  })

  it('throws "not held" for a different owner while held', () => {
    const lease = new ActuationLease()
    lease.acquire('a')
    expect(() => lease.assert('b')).toThrow('not held by this session')
  })

  it('throws "not held" on a fresh unowned lease', () => {
    const lease = new ActuationLease()
    expect(() => lease.assert('a')).toThrow('not held by this session')
  })

  it('throws "emergency-stopped" after a stop, ahead of the owner check', () => {
    const lease = new ActuationLease()
    lease.acquire('a')
    lease.emergencyStop()
    expect(() => lease.assert('a')).toThrow('emergency-stopped')
  })
})

describe('ActuationLease — emergencyStop', () => {
  it('marks the lease stopped and clears the owner', () => {
    const lease = new ActuationLease()
    lease.acquire('a')
    lease.emergencyStop()
    expect(lease.stopped).toBe(true)
    expect(lease.owner).toBeNull()
  })

  it('bumps the generation again when called a second time', () => {
    const lease = new ActuationLease()
    lease.acquire('a')
    lease.emergencyStop()
    lease.emergencyStop()
    expect(lease.generation).toBe(3)
  })
})

describe('ActuationLease — release', () => {
  it('releases for the holder, returning true and clearing the owner', () => {
    const lease = new ActuationLease()
    lease.acquire('a')
    expect(lease.release('a')).toBe(true)
    expect(lease.owner).toBeNull()
  })

  it('rejects release by a non-holder and keeps the owner', () => {
    const lease = new ActuationLease()
    lease.acquire('a')
    expect(lease.release('b')).toBe(false)
    expect(lease.owner).toBe('a')
  })

  it('returns false when releasing a fresh unowned lease', () => {
    const lease = new ActuationLease()
    expect(lease.release('a')).toBe(false)
  })

  it('leaves the lease re-acquirable by a new owner after release', () => {
    const lease = new ActuationLease()
    lease.acquire('a')
    lease.release('a')
    expect(lease.acquire('b')).toBe(true)
    expect(lease.owner).toBe('b')
    expect(lease.generation).toBe(2)
  })
})

describe('ActuationLease — full lifecycle scenarios', () => {
  it('hands off from one owner to the next and invalidates the old one', () => {
    const lease = new ActuationLease()
    expect(lease.acquire('a')).toBe(true)
    expect(() => lease.assert('a')).not.toThrow()
    expect(lease.release('a')).toBe(true)
    expect(lease.acquire('b')).toBe(true)
    expect(lease.generation).toBe(2)
    expect(() => lease.assert('a')).toThrow('not held by this session')
  })

  it('lets a new owner recover after an emergency stop', () => {
    const lease = new ActuationLease()
    lease.acquire('a')
    lease.emergencyStop()
    expect(() => lease.assert('a')).toThrow('emergency-stopped')
    expect(lease.acquire('c')).toBe(true)
    expect(lease.stopped).toBe(false)
    expect(() => lease.assert('c')).not.toThrow()
  })
})