import { describe, expect, it } from 'vitest'
import { MachineSessionLock } from './machine-session-lock'

describe('MachineSessionLock', () => {
  it('allows exactly one owner at a time', () => {
    const lock = new MachineSessionLock()

    expect(lock.acquire('session-a')).toBe(true)
    expect(lock.acquire('session-b')).toBe(false)
    expect(lock.owner).toBe('session-a')
    expect(lock.isLocked).toBe(true)
  })

  it('does not allow the same owner to acquire twice', () => {
    const lock = new MachineSessionLock()

    expect(lock.acquire('session-a')).toBe(true)
    expect(lock.acquire('session-a')).toBe(false)
  })

  it('only permits the current owner to release the lock', () => {
    const lock = new MachineSessionLock()
    lock.acquire('session-a')

    expect(lock.release('session-b')).toBe(false)
    expect(lock.isOwnedBy('session-a')).toBe(true)
    expect(lock.release('session-a')).toBe(true)
    expect(lock.isLocked).toBe(false)
    expect(lock.owner).toBeUndefined()
  })

  it('can be acquired by another session after release', () => {
    const lock = new MachineSessionLock()
    lock.acquire('session-a')
    lock.release('session-a')

    expect(lock.acquire('session-b')).toBe(true)
    expect(lock.owner).toBe('session-b')
  })

  it('rejects an empty owner ID', () => {
    expect(new MachineSessionLock().acquire('')).toBe(false)
  })
})
