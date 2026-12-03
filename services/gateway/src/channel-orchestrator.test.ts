import { Readable } from 'node:stream'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase, type OpenAssistDatabase } from '@openassist/database'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ChannelAttachmentIngestor,
  ChannelOrchestrator,
  FakeChannelConnector,
  sanitizeAttachmentFilename,
  type ConnectorInboundEvent
} from './channel-orchestrator'

const directories: string[] = []
const databases: OpenAssistDatabase[] = []
const owner = { kind: 'user' as const, id: 'owner-1' }

const createHarness = (
  options: { approved?: boolean; outboundLimit?: number; allowedModels?: readonly string[] } = {}
) => {
  const directory = mkdtempSync(join(tmpdir(), 'openassist-channel-orchestrator-'))
  directories.push(directory)
  const workspace = join(directory, 'workspace')
  const database = openDatabase(join(directory, 'app.sqlite'))
  databases.push(database)
  database.channelSecurity.upsertConfiguration({
    id: 'channel-1',
    kind: 'matrix',
    label: 'Fake local channel',
    status: 'unconfigured',
    updatedAt: 1_000
  })
  database.channelSecurity.setOwner('channel-1', owner, 1_001)

  const approvals: string[] = []
  const turns: Array<{ sessionId: string; text: string; attachmentPaths: readonly string[]; model: string | null }> = []
  const connector = new FakeChannelConnector('channel-1')
  const orchestrator = new ChannelOrchestrator({
    database,
    workspaceRoot: () => workspace,
    approvals: {
      request: async (draft) => {
        approvals.push(draft.preview ?? '')
        return options.approved ?? true
      }
    },
    isModelAllowed: (model) => (options.allowedModels ?? ['local-model']).includes(model),
    runTurn: async (request) => {
      turns.push({
        sessionId: request.sessionId,
        text: request.text,
        attachmentPaths: request.attachmentPaths,
        model: request.model
      })
      return { text: `Reply: ${request.text}` }
    },
    now: () => 2_000,
    ...(options.outboundLimit === undefined
      ? {}
      : { outboundLimitPerMinute: options.outboundLimit })
  })
  orchestrator.register(connector)
  return { approvals, connector, database, directory, orchestrator, turns, workspace }
}

const event = (
  id: string,
  text: string,
  attachments: ConnectorInboundEvent['attachments'] = []
): ConnectorInboundEvent => ({
  id,
  channelId: 'channel-1',
  channelKind: 'matrix',
  peer: owner,
  occurredAt: 2_000,
  text,
  attachments
})

afterEach(() => {
  for (const database of databases.splice(0)) database.close()
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

describe('ChannelOrchestrator', () => {
  it('routes authorized events into stable channel-and-peer sessions and rejects duplicates', async () => {
    const harness = createHarness()
    await harness.orchestrator.start()

    await harness.connector.emit(event('event-1', 'Hello'))
    await harness.connector.emit(event('event-2', 'Again'))
    await harness.connector.emit(event('event-2', 'Duplicate'))

    expect(harness.turns).toHaveLength(2)
    expect(harness.turns[0]?.sessionId).toBe(harness.turns[1]?.sessionId)
    expect(harness.connector.sent.map((message) => message.text)).toEqual([
      'Reply: Hello',
      'Reply: Again'
    ])
    expect(harness.database.channelSecurity.listAudit('channel-1').map((item) => item.eventType))
      .toContain('duplicate_event')

    await harness.orchestrator.shutdown()
  })

  it('handles reset, status, model, and help locally without invoking the model', async () => {
    const harness = createHarness()
    await harness.orchestrator.start()

    await harness.connector.emit(event('event-1', '/help'))
    await harness.connector.emit(event('event-2', '/status'))
    await harness.connector.emit(event('event-3', '/model local-model'))
    const binding = harness.database.channelSecurity.getSessionBinding('channel-1', owner)
    expect(binding).toBeDefined()
    expect(harness.database.sessions.get(binding!.sessionId)?.modelOverride).toBe('local-model')
    await harness.connector.emit(event('event-4', '/reset'))

    expect(harness.turns).toEqual([])
    expect(harness.database.channelSecurity.getSessionBinding('channel-1', owner)).toBeUndefined()
    expect(harness.connector.sent.map((message) => message.text)).toEqual([
      'Commands: /status, /reset, /model <name>, /help',
      'Channel status: connected. Session: not started.',
      'Model override set to local-model.',
      'Conversation reset. Your next message starts a new isolated session.'
    ])

    await harness.orchestrator.shutdown()
  })

  it('validates model overrides against enabled configured provider models', async () => {
    const harness = createHarness({ allowedModels: ['allowed-model'] })
    await harness.orchestrator.start()

    await harness.connector.emit(event('event-1', '/model forged-model'))
    expect(harness.database.channelSecurity.getSessionBinding('channel-1', owner)).toBeUndefined()
    expect(harness.connector.sent.at(-1)?.text).toBe(
      'That model is not available from an enabled configured provider.'
    )

    await harness.connector.emit(event('event-2', '/model allowed-model'))
    const binding = harness.database.channelSecurity.getSessionBinding('channel-1', owner)
    expect(binding).toBeDefined()
    expect(harness.database.sessions.get(binding!.sessionId)?.modelOverride).toBe('allowed-model')

    await harness.orchestrator.shutdown()
  })

  it('exposes read-only snapshots and safe local lifecycle controls', async () => {
    const harness = createHarness()
    await harness.orchestrator.start()

    const snapshot = harness.orchestrator.snapshots()[0]
    expect(snapshot).toMatchObject({ id: 'channel-1', state: 'connected', connected: true })

    expect(await harness.orchestrator.stopChannel('channel-1')).toBe(true)
    expect(harness.orchestrator.snapshots()).toMatchObject([
      { id: 'channel-1', state: 'stopped', connected: false }
    ])
    await expect(harness.connector.emit(event('event-1', 'blocked'))).rejects.toThrow('disconnected')

    expect(await harness.orchestrator.startChannel('channel-1')).toBe(true)
    await harness.connector.emit(event('event-2', 'restored'))
    expect(harness.turns.at(-1)?.text).toBe('restored')

    expect(await harness.orchestrator.restartChannel('channel-1')).toBe(true)
    expect(harness.orchestrator.snapshots()).toMatchObject([
      { id: 'channel-1', state: 'connected', connected: true }
    ])
    expect(await harness.orchestrator.stopChannel('missing-channel')).toBe(false)

    await harness.orchestrator.shutdown()
  })

  it('replies to paired owners without a fresh destination approval and still rate-limits outbound traffic', async () => {
    const paired = createHarness({ approved: false })
    await paired.orchestrator.start()
    await paired.connector.emit(event('event-1', 'Trusted inbound'))
    expect(paired.approvals).toEqual([])
    expect(paired.connector.sent.map((message) => message.text)).toEqual(['Reply: Trusted inbound'])
    await paired.orchestrator.shutdown()

    const limited = createHarness({ outboundLimit: 1 })
    await limited.orchestrator.start()
    await limited.connector.emit(event('event-1', 'First'))
    await limited.connector.emit(event('event-2', 'Second'))
    expect(limited.connector.sent).toHaveLength(1)
    expect(limited.database.channelSecurity.listAudit('channel-1').map((item) => item.eventType))
      .toContain('rate_limit_rejection')
    await limited.orchestrator.shutdown()
  })

  it('persists lifecycle state, recovers after restart, records revocation, and shuts down cleanly', async () => {
    const harness = createHarness()
    await harness.orchestrator.start()
    expect(harness.orchestrator.snapshots()).toMatchObject([
      { id: 'channel-1', state: 'connected', connected: true, revoked: false }
    ])
    expect(harness.database.channelSecurity.getConfiguration('channel-1')?.status).toBe('connected')

    harness.connector.revoke('Local test revocation')
    expect(harness.orchestrator.snapshots()).toMatchObject([
      { state: 'revoked', connected: false, revoked: true, lastError: 'Local test revocation' }
    ])
    expect(harness.database.channelSecurity.getConfiguration('channel-1')).toMatchObject({
      status: 'error',
      lastError: 'Local test revocation'
    })

    await harness.orchestrator.shutdown()
    expect(harness.orchestrator.snapshots()).toMatchObject([{ state: 'stopped', connected: false }])
  })

  it('recovers persisted channel and peer session isolation after process recreation', async () => {
    const harness = createHarness()
    await harness.orchestrator.start()
    await harness.connector.emit(event('event-1', 'before restart'))
    const originalSession = harness.turns[0]?.sessionId
    await harness.orchestrator.shutdown()

    const replacementConnector = new FakeChannelConnector('channel-1')
    const replacementTurns: string[] = []
    const replacement = new ChannelOrchestrator({
      database: harness.database,
      workspaceRoot: () => harness.workspace,
      approvals: { request: async () => true },
      isModelAllowed: () => true,
      runTurn: async (request) => {
        replacementTurns.push(request.sessionId)
        return { text: 'recovered' }
      },
      now: () => 3_000
    })
    replacement.register(replacementConnector)
    await replacement.start()
    await replacementConnector.emit({ ...event('event-2', 'after restart'), occurredAt: 3_000 })

    expect(replacementTurns).toEqual([originalSession])
    await replacement.shutdown()
  })

  it('uses bounded reconnect backoff after connector failures', async () => {
    const harness = createHarness()
    const callbacks: Array<() => void> = []
    const database = harness.database
    const connector = new FakeChannelConnector('channel-1')
    connector.failNextConnect(new Error('Temporary failure'))
    const reconnecting = new ChannelOrchestrator({
      database,
      workspaceRoot: () => harness.workspace,
      approvals: { request: async () => true },
      runTurn: async () => ({ text: 'ok' }),
      now: () => 10_000,
      setTimeout: (callback) => {
        callbacks.push(callback)
        return callbacks.length as unknown as ReturnType<typeof setTimeout>
      },
      clearTimeout: vi.fn()
    })
    reconnecting.register(connector)

    await reconnecting.start()
    expect(reconnecting.snapshots()).toMatchObject([
      { state: 'reconnecting', reconnectAttempt: 1, nextReconnectAt: 11_000 }
    ])
    callbacks.shift()?.()
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    expect(reconnecting.snapshots()).toMatchObject([
      { state: 'connected', reconnectAttempt: 0, nextReconnectAt: null }
    ])

    await reconnecting.shutdown()
  })
})

describe('ChannelAttachmentIngestor', () => {
  it('sanitizes names, handles collisions, validates bytes, and writes only completed files', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'openassist-channel-attachments-'))
    directories.push(directory)
    writeFileSync(join(directory, 'marker.txt'), 'workspace')
    const ingestor = new ChannelAttachmentIngestor(() => directory, 64)
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const source = {
      metadata: {
        id: 'attachment-1',
        name: '../unsafe.png',
        mediaType: 'image/png',
        sizeBytes: png.length
      },
      openStream: () => Readable.from([png])
    }

    const first = await ingestor.ingest(source, new AbortController().signal)
    const second = await ingestor.ingest(source, new AbortController().signal)

    expect(sanitizeAttachmentFilename('../unsafe.png')).toBe('unsafe.png')
    expect(first.path).toBe(join(directory, 'inbox', 'unsafe.png'))
    expect(second.path).toBe(join(directory, 'inbox', 'unsafe-1.png'))
    expect(readFileSync(first.path)).toEqual(png)
    expect(readdirSync(join(directory, 'inbox')).some((name) => name.endsWith('.partial'))).toBe(false)
  })

  it('rejects MIME-byte mismatches and removes partial files', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'openassist-channel-attachments-'))
    directories.push(directory)
    const ingestor = new ChannelAttachmentIngestor(() => directory, 64)
    const bytes = Buffer.from('not a png')

    await expect(ingestor.ingest({
      metadata: {
        id: 'attachment-1',
        name: 'fake.png',
        mediaType: 'image/png',
        sizeBytes: bytes.length
      },
      openStream: () => Readable.from([bytes])
    }, new AbortController().signal)).rejects.toThrow('do not match')

    expect(readdirSync(join(directory, 'inbox'))).toEqual([])
  })
})
