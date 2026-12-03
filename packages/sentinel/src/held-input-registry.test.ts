import { describe, expect, it, vi } from 'vitest'
import { HeldInputRegistry, type HeldInput } from './held-input-registry'

describe('HeldInputRegistry', () => {
  it('tracks key and button downs until matching ups', () => {
    const registry = new HeldInputRegistry(vi.fn())

    registry.keyDown('ShiftLeft')
    registry.buttonDown('left')
    registry.keyUp('ShiftLeft')

    expect(registry.heldInputs).toEqual([{ type: 'button', value: 'left' }])
    expect(registry.size).toBe(1)
  })

  it('deduplicates repeated down events', () => {
    const registry = new HeldInputRegistry(vi.fn())

    registry.keyDown('KeyA')
    registry.keyDown('KeyA')
    registry.buttonDown(0)
    registry.buttonDown(0)

    expect(registry.size).toBe(2)
  })

  it('keeps numeric and string button identifiers distinct', () => {
    const registry = new HeldInputRegistry(vi.fn())

    registry.buttonDown(1)
    registry.buttonDown('1')
    registry.buttonUp(1)

    expect(registry.heldInputs).toEqual([{ type: 'button', value: '1' }])
  })

  it('releases every held input in reverse press order and clears the registry', async () => {
    const released: HeldInput[] = []
    const registry = new HeldInputRegistry((input) => {
      released.push(input)
    })
    registry.keyDown('ControlLeft')
    registry.keyDown('KeyC')
    registry.buttonDown('left')

    const failures = await registry.cleanup()

    expect(released).toEqual([
      { type: 'button', value: 'left' },
      { type: 'key', value: 'KeyC' },
      { type: 'key', value: 'ControlLeft' }
    ])
    expect(failures).toEqual([])
    expect(registry.size).toBe(0)
  })

  it('continues releasing after synchronous and asynchronous failures', async () => {
    const attempted: HeldInput[] = []
    const syncError = new Error('sync release failed')
    const asyncError = new Error('async release failed')
    const registry = new HeldInputRegistry((input) => {
      attempted.push(input)
      if (input.type === 'button') {
        throw syncError
      }
      if (input.value === 'KeyB') {
        return Promise.reject(asyncError)
      }
    })
    registry.keyDown('KeyA')
    registry.buttonDown('right')
    registry.keyDown('KeyB')

    const failures = await registry.cleanup()

    expect(attempted).toEqual([
      { type: 'key', value: 'KeyB' },
      { type: 'button', value: 'right' },
      { type: 'key', value: 'KeyA' }
    ])
    expect(failures).toEqual([
      { input: { type: 'key', value: 'KeyB' }, error: asyncError },
      { input: { type: 'button', value: 'right' }, error: syncError }
    ])
    expect(registry.size).toBe(0)
  })

  it('does nothing when cleanup has no held inputs', async () => {
    const release = vi.fn()
    const registry = new HeldInputRegistry(release)

    await expect(registry.cleanup()).resolves.toEqual([])
    expect(release).not.toHaveBeenCalled()
  })
})
