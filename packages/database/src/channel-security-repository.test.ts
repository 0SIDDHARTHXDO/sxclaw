import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CHANNEL_AUDIT_RETENTION_MS,
  CHANNEL_EVENT_RETENTION_MS,
  openDatabase,
  type OpenAssistDatabase
} from './index'

const directories: string[] = []
const databases: OpenAssistDatabase[] = []

const createDatabase = (): { readonly path: string; readonly database: OpenAssistDatabase } => {
  const directory = mkdtempSync(join(tmpdir(), 'openassist-channel-security-'))
  directories.push(directory)
  const path = join(directory, 'openassist.sqlite')
  const database = openDatabase(path)
  databases.push(database)
  return { path, database }
}

const closeDatabase = (database: OpenAssistDatabase): void => {
  database.close()
  const index = databases.indexOf(database)
  if (index >= 0) databases.splice(index, 1)
}

const createSession = (database: OpenAssistDatabase, id: string): void => {
  database.sessions.create({ id, title: id, createdAt: 100 })
}

afterEach(() => {
  for (const database of databases.splice(0)) database.close()
  for (const directory of directories.splice(0)) {
    rmSync(directory, { force: true, recursive: true })
  }
})

describe('ChannelSecurityRepository', () => {
  it('persists configuration, owner identity, and a deny-by-default allowlist', () => {
    const { database } = createDatabase()
    const repository = database.channelSecurity

    repository.upsertConfiguration({
      id: 'channel-1',
      kind: 'matrix',
      label: 'Private Matrix',
      config: { homeserver: 'local-placeholder' },
      updatedAt: 100
    })

    const owner = { kind: 'user' as const, id: 'owner-1' }
    const allowed = { kind: 'group' as const, id: 'group-1' }
    expect(repository.isAllowed('channel-1', owner)).toBe(false)

    expect(repository.setOwner('channel-1', owner, 101)).toBe(true)
    repository.replaceAllowlist('channel-1', [allowed, allowed], 102)

    expect(repository.getConfiguration('channel-1')).toMatchObject({
      id: 'channel-1',
      owner,
      allowlist: [allowed],
      config: { homeserver: 'local-placeholder' }
    })
    expect(repository.isAllowed('channel-1', owner)).toBe(true)
    expect(repository.isAllowed('channel-1', allowed)).toBe(true)
    expect(repository.isAllowed('channel-1', { kind: 'user', id: 'stranger' })).toBe(false)
    expect(repository.isAllowed('missing-channel', owner)).toBe(false)
  })

  it('keeps per-peer session bindings isolated by channel and peer', () => {
    const { database } = createDatabase()
    const repository = database.channelSecurity
    repository.upsertConfiguration({ id: 'channel-1', kind: 'matrix', label: 'One', updatedAt: 1 })
    repository.upsertConfiguration({ id: 'channel-2', kind: 'matrix', label: 'Two', updatedAt: 1 })
    createSession(database, '00000000-0000-4000-8000-000000000001')
    createSession(database, '00000000-0000-4000-8000-000000000002')

    const peer = { kind: 'user' as const, id: 'peer-1' }
    const otherPeer = { kind: 'user' as const, id: 'peer-2' }
    repository.bindSession('channel-1', peer, '00000000-0000-4000-8000-000000000001', 10)
    repository.bindSession('channel-2', peer, '00000000-0000-4000-8000-000000000002', 11)

    expect(repository.getSessionBinding('channel-1', peer)?.sessionId).toBe(
      '00000000-0000-4000-8000-000000000001'
    )
    expect(repository.getSessionBinding('channel-2', peer)?.sessionId).toBe(
      '00000000-0000-4000-8000-000000000002'
    )
    expect(repository.getSessionBinding('channel-1', otherPeer)).toBeUndefined()
    expect(repository.resetSessionBinding('channel-1', peer)).toBe(true)
    expect(repository.getSessionBinding('channel-1', peer)).toBeUndefined()
    expect(repository.getSessionBinding('channel-2', peer)).toBeDefined()
  })

  it('recovers configuration, bindings, pairing, and duplicate state after restart', () => {
    const { path, database } = createDatabase()
    database.channelSecurity.upsertConfiguration({
      id: 'channel-1',
      kind: 'matrix',
      label: 'Restart test',
      updatedAt: 100
    })
    database.channelSecurity.setOwner('channel-1', { kind: 'user', id: 'owner-1' }, 101)
    createSession(database, '00000000-0000-4000-8000-000000000001')
    database.channelSecurity.bindSession(
      'channel-1',
      { kind: 'user', id: 'owner-1' },
      '00000000-0000-4000-8000-000000000001',
      102
    )
    database.channelSecurity.storePairingChallenge('channel-1', 'a'.repeat(64), 500, 103)
    expect(database.channelSecurity.recordEventIfNew('channel-1', 'event-1', 104)).toBe(true)
    closeDatabase(database)

    const reopened = openDatabase(path)
    databases.push(reopened)
    expect(reopened.channelSecurity.getConfiguration('channel-1')?.owner).toEqual({
      kind: 'user',
      id: 'owner-1'
    })
    expect(
      reopened.channelSecurity.getSessionBinding('channel-1', { kind: 'user', id: 'owner-1' })
        ?.sessionId
    ).toBe('00000000-0000-4000-8000-000000000001')
    expect(reopened.channelSecurity.consumePairingChallenge('channel-1', 200)).toMatchObject({
      codeDigest: 'a'.repeat(64),
      expiresAt: 500
    })
    expect(reopened.channelSecurity.consumePairingChallenge('channel-1', 200)).toBeUndefined()
    expect(reopened.channelSecurity.recordEventIfNew('channel-1', 'event-1', 200)).toBe(false)
  })

  it('expires pairing and duplicate-event state deterministically', () => {
    const { database } = createDatabase()
    const repository = database.channelSecurity
    repository.upsertConfiguration({ id: 'channel-1', kind: 'matrix', label: 'Expiry', updatedAt: 1 })
    repository.storePairingChallenge('channel-1', 'b'.repeat(64), 20, 10)
    expect(repository.consumePairingChallenge('channel-1', 21)).toBeUndefined()

    expect(repository.recordEventIfNew('channel-1', 'event-1', 100, 10)).toBe(true)
    expect(repository.recordEventIfNew('channel-1', 'event-1', 105, 10)).toBe(false)
    expect(repository.recordEventIfNew('channel-1', 'event-1', 111, 10)).toBe(true)
  })

  it('stores only redacted audit references and removes expired records', () => {
    const { database } = createDatabase()
    const repository = database.channelSecurity
    repository.upsertConfiguration({ id: 'channel-1', kind: 'matrix', label: 'Audit', updatedAt: 1 })

    const audit = repository.recordAudit({
      channelId: 'channel-1',
      eventType: 'pairing_attempt',
      outcome: 'rejected',
      peer: { kind: 'user', id: 'private-user-id' },
      eventId: 'private-event-id',
      detail: 'code=123456 token=super-secret password=hunter2',
      createdAt: 1_000
    })

    expect(audit.peerRef).toMatch(/^[a-f0-9]{24}$/u)
    expect(audit.eventRef).toMatch(/^[a-f0-9]{24}$/u)
    expect(audit.peerRef).not.toContain('private-user-id')
    expect(audit.eventRef).not.toContain('private-event-id')
    expect(audit.detail).toBe('code=[REDACTED_CODE] token=[REDACTED] password=[REDACTED]')

    const cleanup = repository.cleanup(1_000 + CHANNEL_AUDIT_RETENTION_MS + 1)
    expect(cleanup.auditRecords).toBe(1)
    expect(repository.listAudit('channel-1')).toEqual([])
  })

  it('cleans event state only after its retention boundary', () => {
    const { database } = createDatabase()
    const repository = database.channelSecurity
    repository.upsertConfiguration({ id: 'channel-1', kind: 'matrix', label: 'Retention', updatedAt: 1 })
    repository.recordEventIfNew('channel-1', 'event-1', 1_000)

    expect(repository.cleanup(1_000 + CHANNEL_EVENT_RETENTION_MS).seenEvents).toBe(0)
    expect(repository.cleanup(1_000 + CHANNEL_EVENT_RETENTION_MS + 1).seenEvents).toBe(1)
  })
})
