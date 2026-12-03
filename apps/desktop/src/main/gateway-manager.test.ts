import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  openDatabase,
  type OpenAssistDatabase,
  type ScheduleRecord
} from '@openassist/database'
import { HEARTBEAT_INTERVAL_MS } from '@openassist/gateway'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GatewayManager } from './gateway-manager'

const databases: OpenAssistDatabase[] = []
const directories: string[] = []

const openTestDatabase = (): OpenAssistDatabase => {
  const directory = mkdtempSync(join(tmpdir(), 'openassist-gateway-manager-'))
  directories.push(directory)
  const database = openDatabase(join(directory, 'app.sqlite'))
  databases.push(database)
  return database
}

const flushPromises = async (): Promise<void> => {
  await new Promise<void>((resolve) => setTimeout(resolve, 0))
}

afterEach(() => {
  for (const database of databases.splice(0)) database.close()
  for (const directory of directories.splice(0)) {
    rmSync(directory, { force: true, recursive: true })
  }
})

describe('GatewayManager heartbeat', () => {
  it('loads HEARTBEAT.md at execution time and runs it silently through the schedule executor', async () => {
    const database = openTestDatabase()
    let now = 1_000
    let tick: (() => void) | undefined
    const readHeartbeat = vi.fn(async () => 'Check the local release checklist.\n')
    const executeSchedule = vi.fn(
      async (
        _schedule: ScheduleRecord,
        _signal: AbortSignal,
        _correlation: { readonly scheduleRunId: string; readonly gatewayExecutionId: string }
      ) => ({ ledgerRunId: 'ledger-1', outputSummary: '' })
    )
    const manager = new GatewayManager({
      database,
      now: () => now,
      readHeartbeat,
      executeSchedule,
      setInterval: (callback) => {
        tick = callback
        return 1 as unknown as ReturnType<typeof setInterval>
      },
      clearInterval: vi.fn()
    })

    manager.start()
    manager.setHeartbeatEnabled(true)
    now += HEARTBEAT_INTERVAL_MS
    tick?.()
    await flushPromises()

    expect(readHeartbeat).toHaveBeenCalledOnce()
    expect(executeSchedule).toHaveBeenCalledOnce()
    expect(executeSchedule.mock.calls[0]?.[0]).toMatchObject({
      id: 'builtin-heartbeat',
      prompt: 'Check the local release checklist.'
    })
    const persisted = database.schedules.listRuns('builtin-heartbeat', 50)[0]
    expect(persisted).toMatchObject({
      status: 'success',
      sessionId: null,
      ledgerRunId: 'ledger-1',
      gatewayExecutionId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      outputSummary: ''
    })
    expect(executeSchedule.mock.calls[0]?.[2]).toMatchObject({
      scheduleRunId: persisted?.id,
      gatewayExecutionId: persisted?.gatewayExecutionId
    })

    manager.stop()
  })

  it('uses the safe silent fallback when HEARTBEAT.md is empty', async () => {
    const database = openTestDatabase()
    let now = 5_000
    let tick: (() => void) | undefined
    const executeSchedule = vi.fn(
      async (_schedule: ScheduleRecord, _signal: AbortSignal) => ({ outputSummary: '' })
    )
    const manager = new GatewayManager({
      database,
      now: () => now,
      readHeartbeat: async () => '   ',
      executeSchedule,
      setInterval: (callback) => {
        tick = callback
        return 1 as unknown as ReturnType<typeof setInterval>
      },
      clearInterval: vi.fn()
    })

    manager.start()
    manager.setHeartbeatEnabled(true)
    now += HEARTBEAT_INTERVAL_MS
    tick?.()
    await flushPromises()

    expect(executeSchedule.mock.calls[0]?.[0].prompt).toBe(
      'Review local tasks and reminders. Stay silent when nothing requires attention.'
    )

    manager.stop()
  })
})
