import { describe, expect, it } from 'vitest'
import { createSerialQueue } from './serial-queue'

describe('createSerialQueue (§23 per-repository mutation serialization)', () => {
  it('runs enqueued jobs strictly one at a time, in order', async () => {
    const queue = createSerialQueue()
    const order: string[] = []
    let releaseFirst: () => void = () => undefined
    const gate = new Promise<void>((resolve) => { releaseFirst = resolve })

    const first = queue.run(async () => {
      order.push('a-start')
      await gate
      order.push('a-end')
    })
    const second = queue.run(async () => { order.push('b') })

    // Let microtasks drain: the second job must not have started while the first holds.
    await Promise.resolve()
    await Promise.resolve()
    expect(order).toEqual(['a-start'])

    releaseFirst()
    await Promise.all([first, second])
    expect(order).toEqual(['a-start', 'a-end', 'b'])
  })

  it('a rejected job never blocks later jobs', async () => {
    const queue = createSerialQueue()
    const order: string[] = []
    const failing = queue.run(async () => { throw new Error('boom') })
    const following = queue.run(async () => { order.push('b'); return 7 })
    await expect(failing).rejects.toThrow('boom')
    await expect(following).resolves.toBe(7)
    expect(order).toEqual(['b'])
  })
})
