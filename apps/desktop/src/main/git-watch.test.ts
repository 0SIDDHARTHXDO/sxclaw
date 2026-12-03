import type { FSWatcher } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createGitWatch } from './git-watch'

/** A deterministic stand-in for fs.watch + timers so these tests never touch the OS. */
const harness = () => {
  const listeners: (() => void)[] = []
  let closed = 0
  let pending: (() => void) | null = null
  return {
    listeners,
    get closed(): number { return closed },
    factory: (_root: string, listener: () => void): FSWatcher => {
      listeners.push(listener)
      return { close: () => { closed += 1 } } as unknown as FSWatcher
    },
    setTimer: (fn: () => void): ReturnType<typeof setTimeout> => { pending = fn; return 1 as unknown as ReturnType<typeof setTimeout> },
    clearTimer: (): void => { pending = null },
    hasPending: (): boolean => pending !== null,
    fire: (): void => { const fn = pending; pending = null; fn?.() }
  }
}

describe('createGitWatch (§23 worktree + .git watcher)', () => {
  it('debounces a burst into one change and reopens after it fires', () => {
    const h = harness()
    const changes: number[] = []
    const watcher = createGitWatch(() => changes.push(1), 400, h.factory, h.setTimer, h.clearTimer)
    watcher.sync('/repo')

    const listener = h.listeners[0]
    if (listener === undefined) throw new Error('expected a watch listener')
    listener(); listener(); listener()
    expect(changes).toHaveLength(0)
    h.fire()
    expect(changes).toHaveLength(1)

    listener()
    expect(h.hasPending()).toBe(true)
    h.fire()
    expect(changes).toHaveLength(2)
  })

  it('only retargets when the root actually changes, closing the previous watch', () => {
    const h = harness()
    const watcher = createGitWatch(() => undefined, 400, h.factory, h.setTimer, h.clearTimer)
    watcher.sync('/a')
    watcher.sync('/a') // unchanged → no new watcher
    expect(h.listeners).toHaveLength(1)
    watcher.sync('/b')
    expect(h.listeners).toHaveLength(2)
    expect(h.closed).toBe(1)
    watcher.sync(null)
    expect(h.closed).toBe(2)
    expect(h.listeners).toHaveLength(2)
  })

  it('degrades to no watcher when the platform watch throws', () => {
    const h = harness()
    const throwing = (() => { throw new Error('recursive watch unsupported') }) as unknown as (root: string, listener: () => void) => FSWatcher
    const watcher = createGitWatch(() => undefined, 400, throwing, h.setTimer, h.clearTimer)
    expect(() => watcher.sync('/repo')).not.toThrow()
    expect(() => watcher.dispose()).not.toThrow()
  })
})
