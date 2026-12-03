import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase, type OpenAssistDatabase } from '@openassist/database'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CHANNEL_MAX_ATTACHMENT_BYTES,
  ChannelAuthorizationPolicy,
  ChannelDuplicateEventGuard,
  ChannelOutboundRateLimiter,
  ChannelPairingManager,
  ChannelReconnectBackoff,
  ChannelSessionRegistry,
  PersistentChannelSecurity,
  authorizeExternalSend,
  validateChannelAttachment
} from './channel-security'

const temporaryDirectories: string[] = []
const openDatabases: OpenAssistDatabase[] = []

const createPersistentSecurity = (approved: boolean) => {
  const directory = mkdtempSync(join(tmpdir(), 'openassist-gateway-channel-'))
  temporaryDirectories.push(directory)
  const database = openDatabase(join(directory, 'openassist.sqlite'))
  openDatabases.push(database)
  database.channelSecurity.upsertConfiguration({
    id: 'channel-1',
    kind: 'matrix',
    label: 'Local test channel',
    updatedAt: 1_000
  })
  database.channelSecurity.setOwner('channel-1', owner, 1_001)

  const requests: Array<{
    readonly category: 'external_send'
    readonly scopes: readonly string[]
    readonly preview?: string
  }> = []
  const security = new PersistentChannelSecurity({
    repository: database.channelSecurity,
    approvals: {
      request: async (draft) => {
        requests.push(draft)
        return approved
      }
    },
    now: () => 2_000,
    createId: () => '00000000-0000-4000-8000-000000000001'
  })
  return { database, requests, security }
}

afterEach(() => {
  for (const database of openDatabases.splice(0)) database.close()
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true })
  }
})

const owner = { kind: 'user' as const, id: 'owner-1' }
const peer = { kind: 'user' as const, id: 'peer-1' }

const inboundEvent = (overrides: Record<string, unknown> = {}) => ({
  id: 'event-1',
  channelId: 'channel-1',
  channelKind: 'telegram',
  peer,
  occurredAt: 1_000,
  text: 'Hello',
  attachments: [],
  ...overrides
})

describe('channel security foundations', () => {
  it('pairs an owner only with the current unexpired verification code', () => {
    let now = 1_000
    const pairing = new ChannelPairingManager(() => now)
    const challenge = pairing.create('channel-1')

    expect(
      pairing.verify({
        channelId: 'channel-1',
        peer: owner,
        code: challenge.code,
        receivedAt: now
      })
    ).toEqual(owner)

    expect(
      pairing.verify({
        channelId: 'channel-1',
        peer,
        code: challenge.code,
        receivedAt: now
      })
    ).toBeUndefined()

    const expired = pairing.create('channel-1')
    now = expired.expiresAt + 1
    expect(
      pairing.verify({
        channelId: 'channel-1',
        peer: owner,
        code: expired.code,
        receivedAt: now
      })
    ).toBeUndefined()
  })

  it('uses deny-by-default authorization and permits only the owner or allowlisted peers', () => {
    const policy = new ChannelAuthorizationPolicy()

    expect(policy.isAllowed('channel-1', owner)).toBe(false)
    policy.pairOwner('channel-1', owner)
    expect(policy.isAllowed('channel-1', owner)).toBe(true)
    expect(policy.isAllowed('channel-1', peer)).toBe(false)

    policy.set('channel-1', { owner, peers: [peer] })
    expect(policy.isAllowed('channel-1', peer)).toBe(true)
    expect(policy.isAllowed('other-channel', peer)).toBe(false)
  })

  it('isolates persistent sessions by both channel and peer and supports reset', () => {
    let nextId = 0
    const sessions = new ChannelSessionRegistry(() => `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}`)

    const first = sessions.getOrCreate('channel-1', peer)
    expect(sessions.getOrCreate('channel-1', peer)).toBe(first)
    expect(sessions.getOrCreate('channel-2', peer)).not.toBe(first)
    expect(sessions.getOrCreate('channel-1', owner)).not.toBe(first)

    expect(sessions.reset('channel-1', peer)).toBe(true)
    expect(sessions.getOrCreate('channel-1', peer)).not.toBe(first)
  })

  it('rejects malformed and duplicate inbound events within the replay window', () => {
    let now = 1_000
    const guard = new ChannelDuplicateEventGuard(() => now, 100)

    expect(guard.accept(inboundEvent())).toMatchObject({ id: 'event-1' })
    expect(guard.accept(inboundEvent())).toBeUndefined()
    expect(guard.accept(inboundEvent({ id: '', text: '' }))).toBeUndefined()

    now += 101
    expect(guard.accept(inboundEvent())).toMatchObject({ id: 'event-1' })
  })

  it('enforces attachment count, metadata, URL, and 25 MB size boundaries', () => {
    expect(
      validateChannelAttachment({
        id: 'attachment-1',
        name: 'image.png',
        mediaType: 'image/png',
        sizeBytes: CHANNEL_MAX_ATTACHMENT_BYTES,
        sourceUrl: 'https://example.invalid/image.png'
      })
    ).toBeDefined()

    expect(
      validateChannelAttachment({
        id: 'attachment-1',
        name: 'image.png',
        mediaType: 'image/png',
        sizeBytes: CHANNEL_MAX_ATTACHMENT_BYTES + 1
      })
    ).toBeUndefined()
    expect(
      validateChannelAttachment({
        id: 'attachment-1',
        name: '../image.png',
        mediaType: '',
        sizeBytes: 1,
        sourceUrl: 'not-a-url'
      })
    ).toBeUndefined()
  })

  it('bounds reconnect backoff and resets it after a successful connection', () => {
    const backoff = new ChannelReconnectBackoff(1_000, 4_000)

    expect([backoff.nextDelay(), backoff.nextDelay(), backoff.nextDelay(), backoff.nextDelay()]).toEqual([
      1_000,
      2_000,
      4_000,
      4_000
    ])
    backoff.reset()
    expect(backoff.nextDelay()).toBe(1_000)
  })

  it('limits outbound messages independently per channel in a rolling minute', () => {
    let now = 10_000
    const limiter = new ChannelOutboundRateLimiter(() => now, 2)

    expect(limiter.consume('channel-1')).toBe(true)
    expect(limiter.consume('channel-1')).toBe(true)
    expect(limiter.consume('channel-1')).toBe(false)
    expect(limiter.consume('channel-2')).toBe(true)

    now += 60_001
    expect(limiter.consume('channel-1')).toBe(true)
  })

  it('fails closed unless an external send has explicit approval and valid content', () => {
    const message = {
      channelId: 'channel-1',
      peer,
      text: 'Approved reply',
      attachments: [],
      approved: true
    }

    expect(authorizeExternalSend(message, false)).toBeUndefined()
    expect(authorizeExternalSend({ ...message, approved: false }, true)).toBeUndefined()
    expect(authorizeExternalSend(message, true)).toEqual(message)
  })

  it('requires a fresh destination-scoped approval for every external send', async () => {
    const { requests, security } = createPersistentSecurity(true)

    await expect(
      security.authorizeOutbound({ channelId: 'channel-1', peer: owner, text: 'First reply' })
    ).resolves.toMatchObject({ approved: true, text: 'First reply' })
    await expect(
      security.authorizeOutbound({ channelId: 'channel-1', peer: owner, text: 'Second reply' })
    ).resolves.toMatchObject({ approved: true, text: 'Second reply' })

    expect(requests).toHaveLength(2)
    expect(requests[0]).toMatchObject({ category: 'external_send', preview: 'First reply' })
    expect(requests[0]?.scopes).toHaveLength(1)
    expect(requests[0]?.scopes[0]).toMatch(/^channel_send:channel-1:user:[a-f0-9]{24}$/u)
    expect(requests[0]?.scopes).toEqual(requests[1]?.scopes)
  })

  it('authorizes inbound replies to paired owners without a destination approval prompt', () => {
    const { requests, security } = createPersistentSecurity(false)
    expect(
      security.authorizeInboundReply({ channelId: 'channel-1', peer: owner, text: 'Trusted reply' })
    ).toMatchObject({ approved: true, text: 'Trusted reply' })
    expect(requests).toEqual([])
    expect(
      security.authorizeInboundReply({ channelId: 'channel-1', peer, text: 'Stranger' })
    ).toBeUndefined()
  })

  it('fails outbound authorization closed for denial and unauthorized destinations', async () => {
    const denied = createPersistentSecurity(false)
    await expect(
      denied.security.authorizeOutbound({ channelId: 'channel-1', peer: owner, text: 'Denied' })
    ).resolves.toBeUndefined()
    expect(denied.requests).toHaveLength(1)

    const unauthorized = createPersistentSecurity(true)
    await expect(
      unauthorized.security.authorizeOutbound({ channelId: 'channel-1', peer, text: 'Blocked' })
    ).resolves.toBeUndefined()
    expect(unauthorized.requests).toEqual([])
  })

  it('persists pairing, duplicate rejection, and redacted local security audits', () => {
    const { database, security } = createPersistentSecurity(true)
    security.storePairingChallenge({ channelId: 'channel-1', code: '123456', expiresAt: 5_000 })
    expect(
      security.verifyPairing({
        channelId: 'channel-1',
        peer: owner,
        code: '123456',
        receivedAt: 2_000
      })
    ).toEqual(owner)

    expect(security.acceptInbound(inboundEvent({ peer: owner }))).toBeDefined()
    expect(security.acceptInbound(inboundEvent({ peer: owner }))).toBeUndefined()
    expect(security.acceptInbound(inboundEvent({ id: 'event-2', peer }))).toBeUndefined()
    security.recordRateLimitRejection('channel-1', owner)
    security.recordConnectorFailure('channel-1', new Error('token=private-value code 654321'))

    const audits = database.channelSecurity.listAudit('channel-1')
    expect(audits.map((audit) => audit.eventType)).toEqual(
      expect.arrayContaining([
        'pairing_attempt',
        'duplicate_event',
        'unauthorized_sender',
        'rate_limit_rejection',
        'connector_failure'
      ])
    )
    const failure = audits.find((audit) => audit.eventType === 'connector_failure')
    expect(failure?.detail).toBe('token=[REDACTED] code [REDACTED_CODE]')
    expect(JSON.stringify(audits)).not.toContain('private-value')
    expect(JSON.stringify(audits)).not.toContain('654321')
  })
})
