import { describe, expect, it, vi } from 'vitest'
import { CancellationScope } from './cancellation-scope'

describe('CancellationScope', () => {
  it('aborts with a reason and throws it from throwIfAborted', () => {
    const scope = new CancellationScope()
    const reason = new Error('cancelled')

    scope.abort(reason)

    expect(scope.aborted).toBe(true)
    expect(scope.reason).toBe(reason)
    expect(() => scope.throwIfAborted()).toThrow(reason)
  })

  it('propagates cancellation through parent and child scopes', () => {
    const parent = new CancellationScope()
    const child = parent.createChild()
    const grandchild = child.createChild()
    const reason = { code: 'global_abort' }

    parent.abort(reason)

    expect(child.reason).toBe(reason)
    expect(grandchild.reason).toBe(reason)
  })

  it('starts aborted when its parent signal is already aborted', () => {
    const controller = new AbortController()
    controller.abort('too late')

    const scope = new CancellationScope(controller.signal)

    expect(scope.aborted).toBe(true)
    expect(scope.reason).toBe('too late')
  })

  it('does not propagate child cancellation to its parent or sibling', () => {
    const parent = new CancellationScope()
    const child = parent.createChild()
    const sibling = parent.createChild()

    child.abort('child only')

    expect(parent.aborted).toBe(false)
    expect(sibling.aborted).toBe(false)
  })

  it('keeps the first cancellation reason', () => {
    const scope = new CancellationScope()

    scope.abort('first')
    scope.abort('second')

    expect(scope.reason).toBe('first')
  })

  it('can detach a live child from its parent', () => {
    const parent = new CancellationScope()
    const child = parent.createChild()
    const listener = vi.fn()
    child.signal.addEventListener('abort', listener)

    child.dispose()
    parent.abort('parent stopped')

    expect(child.aborted).toBe(false)
    expect(listener).not.toHaveBeenCalled()
  })

  it('does not throw while active', () => {
    expect(() => new CancellationScope().throwIfAborted()).not.toThrow()
  })
})
