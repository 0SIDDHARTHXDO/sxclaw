import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { openDatabase, type OpenAssistDatabase } from './index'

const databases: OpenAssistDatabase[] = []
const directories: string[] = []
const openTestDatabase = (): OpenAssistDatabase => {
  const directory = mkdtempSync(join(tmpdir(), 'openassist-run-ledger-'))
  directories.push(directory)
  const database = openDatabase(join(directory, 'db', 'app.sqlite'))
  databases.push(database)
  return database
}

afterEach(() => {
  for (const database of databases.splice(0)) database.close()
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

describe('RunLedgerRepository', () => {
  it('persists tasks, runs, ordered events, and checkpoint metadata', () => {
    const database = openTestDatabase()
    const task = database.runs.createTask({ workspaceId: 'workspace-1', title: 'Review the release', now: 100 })
    const run = database.runs.createRun({
      taskId: task.id, workspaceId: task.workspaceId, mode: 'act', modelId: 'model-1',
      profileId: 'profile-1', origin: 'composer', startedAt: 110
    })

    database.runs.appendEvent({
      runId: run.id, type: 'run.started', at: 111,
      payload: { mode: 'act', apiKey: 'value-that-must-not-persist', nested: { password: 'never-store-this' }, bearer: `Bearer ${'x'.repeat(24)}` }
    })
    database.runs.appendEvent({
      runId: run.id, type: 'checkpoint.created', at: 112,
      payload: { checkpointId: 'cp-1', filesChanged: 1 }
    })
    const checkpoint = database.runs.createCheckpoint({
      id: 'cp-1', runId: run.id, createdAt: 112,
      files: [{ path: 'src/app.ts', blobHash: 'sha256:abc', existed: true }]
    })
    database.runs.appendEvent({ runId: run.id, type: 'run.completed', at: 113, payload: { summary: 'Completed' } })

    expect(database.runs.listTasks()).toEqual([task])
    expect(database.runs.listRuns()).toMatchObject([{ id: run.id, status: 'completed', lastSeq: 3, endedAt: 113 }])
    expect(database.runs.getRun(run.id)).toEqual({
      run: expect.objectContaining({ id: run.id, status: 'completed', lastSeq: 3 }),
      events: [
        expect.objectContaining({ seq: 1, type: 'run.started', payload: { mode: 'act', apiKey: '[REDACTED]', nested: { password: '[REDACTED]' }, bearer: '[REDACTED]' } }),
        expect.objectContaining({ seq: 2, type: 'checkpoint.created' }),
        expect.objectContaining({ seq: 3, type: 'run.completed' })
      ],
      checkpoints: [checkpoint]
    })
  })

  it('rejects sequence gaps and unknown runs without writing partial events', () => {
    const database = openTestDatabase()
    expect(() => database.runs.appendEvent({ runId: 'missing', type: 'run.started' })).toThrow(/unknown run/i)
    const task = database.runs.createTask({ workspaceId: 'w', title: 'Task' })
    const run = database.runs.createRun({ taskId: task.id, workspaceId: 'w', mode: 'ask', modelId: 'm', profileId: 'p', origin: 'palette' })
    database.runs.appendEvent({ runId: run.id, type: 'run.started', seq: 1 })
    expect(() => database.runs.appendEvent({ runId: run.id, type: 'step.started', seq: 3 })).toThrow(/sequence gap/i)
    expect(database.runs.getRun(run.id)?.events).toHaveLength(1)
  })

  it('keeps terminal status and duration immutable after checkpoint review or late events', () => {
    const database = openTestDatabase()
    const task = database.runs.createTask({ workspaceId: 'w', title: 'Task' })
    const run = database.runs.createRun({ taskId: task.id, workspaceId: 'w', mode: 'act', modelId: 'm', profileId: 'p', origin: 'code', startedAt: 100 })
    database.runs.appendEvent({ runId: run.id, type: 'run.completed', at: 200 })
    database.runs.appendEvent({ runId: run.id, type: 'checkpoint.reverted', at: 300 })
    database.runs.appendEvent({ runId: run.id, type: 'action.started', at: 400 })
    expect(database.runs.getRun(run.id)?.run).toMatchObject({ status: 'completed', endedAt: 200, lastEventAt: 400 })
  })

  it('marks non-terminal runs interrupted when the database is reopened', () => {
    const directory = mkdtempSync(join(tmpdir(), 'openassist-run-reopen-'))
    directories.push(directory)
    const path = join(directory, 'db', 'app.sqlite')
    const first = openDatabase(path)
    const task = first.runs.createTask({ workspaceId: 'w', title: 'Interrupted task', now: 100 })
    const run = first.runs.createRun({ taskId: task.id, workspaceId: 'w', mode: 'plan', modelId: 'm', profileId: 'p', origin: 'automation', startedAt: 101 })
    first.runs.appendEvent({ runId: run.id, type: 'run.started', at: 102 })
    first.close()

    const reopened = openDatabase(path)
    databases.push(reopened)
    expect(reopened.runs.getRun(run.id)?.run).toMatchObject({ status: 'interrupted', endedAt: expect.any(Number) })
  })

  it('persists the §17.1 execution mode additively and refuses a value outside the enum', () => {
    const database = openTestDatabase()
    const task = database.runs.createTask({ workspaceId: 'w', title: 'Mode task', now: 1 })
    const run = database.runs.createRun({
      taskId: task.id, workspaceId: 'w', mode: 'act', executionMode: 'code',
      modelId: 'm', profileId: 'p', origin: 'composer', startedAt: 2
    })
    expect(run.executionMode).toBe('code')
    expect(database.runs.getRun(run.id)?.run.executionMode).toBe('code')

    // A run created without an explicit mode reads back as null, never a guessed mode.
    const legacy = database.runs.createRun({
      taskId: task.id, workspaceId: 'w', mode: 'ask', modelId: 'm', profileId: 'p', origin: 'composer', startedAt: 3
    })
    expect(legacy.executionMode).toBeNull()

    // The additive column's CHECK still constrains the value to the seven-mode vocabulary.
    expect(() => database.connection.prepare(`
      INSERT INTO runs (id, task_id, workspace_id, mode, execution_mode, model_id, profile_id, origin, status, started_at, kind, last_seq)
      VALUES ('bad-mode-run', ?, 'w', 'act', 'bogus', 'm', 'p', 'composer', 'starting', 4, 'initial', 0)
    `).run(task.id)).toThrow(/CHECK/i)
  })

  it('persists the §30.1 permission mode additively and refuses a value outside the enum', () => {
    const database = openTestDatabase()
    const task = database.runs.createTask({ workspaceId: 'w', title: 'Permission task', now: 1 })
    const run = database.runs.createRun({
      taskId: task.id, workspaceId: 'w', mode: 'act', permissionMode: 'read-only',
      modelId: 'm', profileId: 'p', origin: 'composer', startedAt: 2
    })
    expect(run.permissionMode).toBe('read-only')
    expect(database.runs.getRun(run.id)?.run.permissionMode).toBe('read-only')

    // A run created without an explicit permission mode reads back as null (historically Ask).
    const legacy = database.runs.createRun({
      taskId: task.id, workspaceId: 'w', mode: 'ask', modelId: 'm', profileId: 'p', origin: 'composer', startedAt: 3
    })
    expect(legacy.permissionMode).toBeNull()

    expect(() => database.connection.prepare(`
      INSERT INTO runs (id, task_id, workspace_id, mode, permission_mode, model_id, profile_id, origin, status, started_at, kind, last_seq)
      VALUES ('bad-perm-run', ?, 'w', 'act', 'bogus', 'm', 'p', 'composer', 'starting', 4, 'initial', 0)
    `).run(task.id)).toThrow(/CHECK/i)
  })

  it('renames a durable task and reports a missing task honestly', () => {
    const database = openTestDatabase()
    const task = database.runs.createTask({ workspaceId: 'w', title: 'Old', now: 1 })
    const renamed = database.runs.renameTask(task.id, '  New title  ', 5)
    expect(renamed).toMatchObject({ id: task.id, title: 'New title', updatedAt: 5 })
    expect(database.runs.listTasks()[0]?.title).toBe('New title')
    expect(database.runs.renameTask('missing', 'x')).toBeUndefined()
    expect(() => database.runs.renameTask(task.id, '   ')).toThrow()
  })

  it('archives and unarchives a durable task and reports a missing task honestly', () => {
    const database = openTestDatabase()
    const task = database.runs.createTask({ workspaceId: 'w', title: 'T', now: 1 })
    expect(database.runs.setTaskArchived(task.id, true, 5)).toMatchObject({ id: task.id, archived: true, updatedAt: 5 })
    // Archived tasks are hidden from the default list but present when explicitly requested.
    expect(database.runs.listTasks()).toHaveLength(0)
    expect(database.runs.listTasks({ includeArchived: true })).toHaveLength(1)
    expect(database.runs.setTaskArchived(task.id, false)?.archived).toBe(false)
    expect(database.runs.setTaskArchived('missing', true)).toBeUndefined()
  })

  it('deletes a task and cascades to its runs, events and checkpoints', () => {
    const database = openTestDatabase()
    const task = database.runs.createTask({ workspaceId: 'w', title: 'Doomed', now: 1 })
    const run = database.runs.createRun({
      taskId: task.id, workspaceId: 'w', mode: 'act', modelId: 'm', profileId: 'p', origin: 'composer', startedAt: 2
    })
    database.runs.appendEvent({ runId: run.id, type: 'run.started', at: 3, payload: { mode: 'act' } })
    database.runs.createCheckpoint({
      id: 'cp-1', runId: run.id, createdAt: 4, files: [{ path: 'a.ts', blobHash: 'sha256:x', existed: true }]
    })
    expect(database.runs.getRun(run.id)).not.toBeUndefined()

    expect(database.runs.deleteTask(task.id)).toBe(true)
    // The whole history is gone (ON DELETE CASCADE), and nothing else is left behind.
    expect(database.runs.getRun(run.id)).toBeUndefined()
    expect(database.runs.listTasks({ includeArchived: true })).toHaveLength(0)
    expect(database.runs.deleteTask('missing')).toBe(false)
  })
})
