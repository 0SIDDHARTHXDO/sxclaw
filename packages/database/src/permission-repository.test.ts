import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { openDatabase, type OpenAssistDatabase } from './index'

const databases: OpenAssistDatabase[] = []
const directories: string[] = []
const openTestDatabase = (): OpenAssistDatabase => {
  const directory = mkdtempSync(join(tmpdir(), 'openassist-permissions-'))
  directories.push(directory)
  const database = openDatabase(join(directory, 'db', 'app.sqlite'))
  databases.push(database)
  return database
}

afterEach(() => {
  for (const database of databases.splice(0)) database.close()
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

describe('PermissionRepository grants', () => {
  it('creates, finds, lists, and revokes a workspace grant without re-prompting', () => {
    const database = openTestDatabase()
    const grant = database.permissions.createGrant({
      scope: 'workspace',
      category: 'write',
      toolKey: 'write_file',
      workspaceId: 'workspace-abc',
      taskId: null,
      now: 1_000
    })
    expect(grant).toMatchObject({ scope: 'workspace', category: 'write', toolKey: 'write_file', workspaceId: 'workspace-abc', taskId: null, revokedAt: null })

    const found = database.permissions.findActiveGrant({
      category: 'write', toolKey: 'write_file', workspaceId: 'workspace-abc', taskId: null, now: 2_000
    })
    expect(found?.id).toBe(grant.id)

    expect(database.permissions.listGrants({ now: 2_000 })).toHaveLength(1)
    expect(database.permissions.revokeGrant(grant.id, 3_000)).toBe(true)
    // Idempotent: a second revoke reports no change.
    expect(database.permissions.revokeGrant(grant.id, 4_000)).toBe(false)
    expect(database.permissions.findActiveGrant({
      category: 'write', toolKey: 'write_file', workspaceId: 'workspace-abc', taskId: null, now: 5_000
    })).toBeUndefined()
    expect(database.permissions.listGrants({ now: 5_000 })).toHaveLength(0)
    expect(database.permissions.listGrants({ now: 5_000, includeRevoked: true })).toHaveLength(1)
  })

  it('never leaks a workspace grant across workspaces or to a different tool key', () => {
    const database = openTestDatabase()
    database.permissions.createGrant({ scope: 'workspace', category: 'write', toolKey: 'write_file', workspaceId: 'workspace-abc', taskId: null, now: 1_000 })

    // Wrong workspace.
    expect(database.permissions.findActiveGrant({ category: 'write', toolKey: 'write_file', workspaceId: 'workspace-other', taskId: null, now: 2_000 })).toBeUndefined()
    // Wrong (even adjacent) tool key — grants never widen themselves.
    expect(database.permissions.findActiveGrant({ category: 'write', toolKey: 'delete_file', workspaceId: 'workspace-abc', taskId: null, now: 2_000 })).toBeUndefined()
  })

  it('honours a global grant from any workspace but keeps workspace filtering in listGrants', () => {
    const database = openTestDatabase()
    const global = database.permissions.createGrant({ scope: 'global', category: 'external_send', toolKey: 'fetch_url', workspaceId: null, taskId: null, now: 1_000 })
    const scoped = database.permissions.createGrant({ scope: 'workspace', category: 'write', toolKey: 'write_file', workspaceId: 'workspace-abc', taskId: null, now: 1_100 })

    expect(database.permissions.findActiveGrant({ category: 'external_send', toolKey: 'fetch_url', workspaceId: 'workspace-xyz', taskId: null, now: 2_000 })?.id).toBe(global.id)

    const forAbc = database.permissions.listGrants({ workspaceId: 'workspace-abc', now: 2_000 })
    expect(forAbc.map((grant) => grant.id).sort()).toEqual([global.id, scoped.id].sort())
    const forXyz = database.permissions.listGrants({ workspaceId: 'workspace-xyz', now: 2_000 })
    expect(forXyz.map((grant) => grant.id)).toEqual([global.id])
  })

  it('prefers the most specific grant and ignores expired ones', () => {
    const database = openTestDatabase()
    database.permissions.createGrant({ scope: 'global', category: 'write', toolKey: 'write_file', workspaceId: null, taskId: null, now: 1_000 })
    const workspace = database.permissions.createGrant({ scope: 'workspace', category: 'write', toolKey: 'write_file', workspaceId: 'workspace-abc', taskId: null, now: 1_100 })
    const task = database.permissions.createGrant({ scope: 'task', category: 'write', toolKey: 'write_file', workspaceId: 'workspace-abc', taskId: 'task-1', now: 1_200 })

    expect(database.permissions.findActiveGrant({ category: 'write', toolKey: 'write_file', workspaceId: 'workspace-abc', taskId: 'task-1', now: 2_000 })?.id).toBe(task.id)
    // Without the task context, the workspace grant is the most specific match.
    expect(database.permissions.findActiveGrant({ category: 'write', toolKey: 'write_file', workspaceId: 'workspace-abc', taskId: null, now: 2_000 })?.id).toBe(workspace.id)

    const expiring = database.permissions.createGrant({ scope: 'workspace', category: 'delete', toolKey: 'delete_file', workspaceId: 'workspace-abc', taskId: null, expiresAt: 2_500, now: 1_300 })
    expect(database.permissions.findActiveGrant({ category: 'delete', toolKey: 'delete_file', workspaceId: 'workspace-abc', taskId: null, now: 2_400 })?.id).toBe(expiring.id)
    expect(database.permissions.findActiveGrant({ category: 'delete', toolKey: 'delete_file', workspaceId: 'workspace-abc', taskId: null, now: 2_600 })).toBeUndefined()
  })
})

describe('PermissionRepository decisions', () => {
  it('records an append-only decision trace queryable by run', () => {
    const database = openTestDatabase()
    const first = database.permissions.recordDecision({
      runId: 'run-1', category: 'write', target: 'write_file', tier: 'medium', ruleId: null,
      outcome: 'confirmed', decidedBy: 'user', grantScope: 'workspace', expiresAt: null, now: 1_000
    })
    database.permissions.recordDecision({
      runId: 'run-1', category: 'external_send', target: 'fetch_url', tier: 'high', ruleId: null,
      outcome: 'blocked', decidedBy: 'policy', grantScope: null, expiresAt: null, now: 1_100
    })
    database.permissions.recordDecision({
      runId: 'run-2', category: 'read', target: 'read_file', tier: 'low', ruleId: null,
      outcome: 'allowed', decidedBy: 'policy', grantScope: null, expiresAt: null, now: 1_200
    })

    const forRun1 = database.permissions.listDecisions({ runId: 'run-1' })
    expect(forRun1).toHaveLength(2)
    expect(forRun1[0]?.id).toBe(first.id)
    expect(forRun1.map((decision) => decision.outcome)).toEqual(['confirmed', 'blocked'])
    expect(database.permissions.listDecisions({ runId: 'run-2' })).toHaveLength(1)
    expect(database.permissions.listDecisions({ runId: 'run-1', limit: 1 })).toHaveLength(1)
  })
})
