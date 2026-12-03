import { describe, expect, it } from 'vitest'
import { atomicRename } from './atomic-rename.js'

function failure(code: string): Error {
  return Object.assign(new Error(`simulated ${code}`), { code })
}

describe('atomicRename', () => {
  it('renames once without sleeping when the first attempt succeeds', async () => {
    const calls: string[] = []
    const sleeps: number[] = []

    await atomicRename('source', 'destination', {
      platform: 'win32',
      rename: async (source, destination) => {
        calls.push(`${source}->${destination}`)
      },
      sleep: async (durationMs) => {
        sleeps.push(durationMs)
      }
    })

    expect(calls).toEqual(['source->destination'])
    expect(sleeps).toEqual([])
  })

  it('retries transient Windows sharing violations with bounded backoff', async () => {
    const failures = [failure('EPERM'), failure('EBUSY'), failure('EACCES')]
    const sleeps: number[] = []
    let attempts = 0

    await atomicRename('source', 'destination', {
      platform: 'win32',
      attempts: 5,
      baseDelayMs: 30,
      rename: async () => {
        const next = failures[attempts]
        attempts += 1
        if (next !== undefined) throw next
      },
      sleep: async (durationMs) => {
        sleeps.push(durationMs)
      }
    })

    expect(attempts).toBe(4)
    expect(sleeps).toEqual([30, 60, 120])
  })

  it('surfaces the last transient error after the bounded attempts', async () => {
    const sleeps: number[] = []
    let attempts = 0

    const result = atomicRename('source', 'destination', {
      platform: 'win32',
      attempts: 3,
      baseDelayMs: 10,
      rename: async () => {
        attempts += 1
        throw failure('EPERM')
      },
      sleep: async (durationMs) => {
        sleeps.push(durationMs)
      }
    })

    await expect(result).rejects.toMatchObject({ code: 'EPERM' })
    expect(attempts).toBe(3)
    expect(sleeps).toEqual([10, 20])
  })

  it('does not retry a permanent error', async () => {
    let attempts = 0
    const sleeps: number[] = []

    const result = atomicRename('source', 'destination', {
      platform: 'win32',
      rename: async () => {
        attempts += 1
        throw failure('ENOENT')
      },
      sleep: async (durationMs) => {
        sleeps.push(durationMs)
      }
    })

    await expect(result).rejects.toMatchObject({ code: 'ENOENT' })
    expect(attempts).toBe(1)
    expect(sleeps).toEqual([])
  })

  it('does not retry on non-Windows platforms', async () => {
    let attempts = 0
    const sleeps: number[] = []

    const result = atomicRename('source', 'destination', {
      platform: 'linux',
      rename: async () => {
        attempts += 1
        throw failure('EPERM')
      },
      sleep: async (durationMs) => {
        sleeps.push(durationMs)
      }
    })

    await expect(result).rejects.toMatchObject({ code: 'EPERM' })
    expect(attempts).toBe(1)
    expect(sleeps).toEqual([])
  })
})
