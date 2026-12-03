import { describe, expect, it } from 'vitest'
import {
  channelAllowlistSchema,
  channelAttachmentSchema,
  channelInboundEventSchema,
  channelKindSchema,
  channelOutboundMessageSchema,
  channelPairingAttemptSchema,
  channelPairingChallengeSchema,
  channelPeerKindSchema,
  channelPeerSchema,
  channelSessionBindingSchema
} from './channel-security'

const peer = { kind: 'user' as const, id: 'u-123' }

const attachment = {
  id: 'att-1',
  name: 'photo.png',
  mediaType: 'image/png',
  sizeBytes: 2_048,
  sourceUrl: 'https://cdn.example.com/photo.png'
}

const inbound = {
  id: 'evt-1',
  channelId: 'tg:chat',
  channelKind: 'telegram' as const,
  peer,
  occurredAt: 1_700_000_000,
  text: 'hello there',
  attachments: []
}

const outbound = {
  channelId: 'tg:chat',
  peer,
  text: 'a reply',
  attachments: [],
  approved: true as const
}

const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024

describe('channelKindSchema / channelPeerKindSchema', () => {
  it('enumerates the 13 supported channels in order and rejects unknown kinds', () => {
    expect(channelKindSchema.options).toEqual([
      'telegram', 'discord', 'slack', 'whatsapp', 'teams', 'google_chat',
      'signal', 'line', 'feishu', 'mattermost', 'qq', 'wecom', 'matrix'
    ])
    expect(channelKindSchema.safeParse('telegram').success).toBe(true)
    expect(channelKindSchema.safeParse('email').success).toBe(false)
    expect(channelPeerKindSchema.options).toEqual(['user', 'group'])
    expect(channelPeerKindSchema.safeParse('bot').success).toBe(false)
  })
})

describe('channelPeerSchema', () => {
  it('trims and bounds the peer id and rejects extras and bad kinds', () => {
    expect(channelPeerSchema.safeParse(peer).success).toBe(true)
    expect(channelPeerSchema.parse({ kind: 'group', id: '  g-1  ' }).id).toBe('g-1')
    expect(channelPeerSchema.safeParse({ kind: 'user', id: '   ' }).success).toBe(false)
    expect(channelPeerSchema.safeParse({ kind: 'user', id: 'x'.repeat(241) }).success).toBe(false)
    expect(channelPeerSchema.safeParse({ kind: 'bot', id: 'x' }).success).toBe(false)
    expect(channelPeerSchema.safeParse({ ...peer, extra: 1 }).success).toBe(false)
  })
})

describe('channelAllowlistSchema', () => {
  it('allows a nullable owner, defaults peers to [], and validates nested peers', () => {
    expect(channelAllowlistSchema.safeParse({ owner: peer, peers: [peer] }).success).toBe(true)
    expect(channelAllowlistSchema.safeParse({ owner: null, peers: [] }).success).toBe(true)
    expect(channelAllowlistSchema.parse({ owner: null }).peers).toEqual([])
    expect(channelAllowlistSchema.safeParse({ owner: null, peers: [{ kind: 'bot', id: 'x' }] }).success).toBe(false)
    expect(channelAllowlistSchema.safeParse({ owner: null, peers: [], extra: 1 }).success).toBe(false)
  })

  it('caps the peer list at 1000 entries', () => {
    const many = Array.from({ length: 1_000 }, (_unused, index) => ({ kind: 'user' as const, id: `u-${index}` }))
    expect(channelAllowlistSchema.safeParse({ owner: null, peers: many }).success).toBe(true)
    expect(channelAllowlistSchema.safeParse({ owner: null, peers: [...many, peer] }).success).toBe(false)
  })
})

describe('channelPairingChallengeSchema / channelPairingAttemptSchema', () => {
  it('requires an exactly-6-digit code on a pairing challenge', () => {
    const base = { channelId: 'tg:chat', code: '012345', expiresAt: 1_700_000_000 }
    expect(channelPairingChallengeSchema.safeParse(base).success).toBe(true)
    expect(channelPairingChallengeSchema.safeParse({ ...base, code: '12345' }).success).toBe(false)
    expect(channelPairingChallengeSchema.safeParse({ ...base, code: '1234567' }).success).toBe(false)
    expect(channelPairingChallengeSchema.safeParse({ ...base, code: '12a456' }).success).toBe(false)
    expect(channelPairingChallengeSchema.safeParse({ ...base, expiresAt: -1 }).success).toBe(false)
    expect(channelPairingChallengeSchema.safeParse({ ...base, extra: 1 }).success).toBe(false)
  })

  it('binds a pairing attempt to a peer with the same 6-digit code rule', () => {
    const base = { channelId: 'tg:chat', peer, code: '654321', receivedAt: 1_700_000_000 }
    expect(channelPairingAttemptSchema.safeParse(base).success).toBe(true)
    expect(channelPairingAttemptSchema.safeParse({ ...base, code: 'abcdef' }).success).toBe(false)
    expect(channelPairingAttemptSchema.safeParse({ ...base, peer: { kind: 'bot', id: 'x' } }).success).toBe(false)
    expect(channelPairingAttemptSchema.safeParse({ ...base, extra: 1 }).success).toBe(false)
  })
})

describe('channelAttachmentSchema', () => {
  it('accepts an attachment with an optional source url', () => {
    expect(channelAttachmentSchema.safeParse(attachment).success).toBe(true)
    const { sourceUrl: _dropped, ...withoutUrl } = attachment
    expect(channelAttachmentSchema.safeParse(withoutUrl).success).toBe(true)
    expect(channelAttachmentSchema.safeParse({ ...attachment, sourceUrl: 'not-a-url' }).success).toBe(false)
    expect(channelAttachmentSchema.safeParse({ ...attachment, name: 'n'.repeat(256) }).success).toBe(false)
    expect(channelAttachmentSchema.safeParse({ ...attachment, extra: 1 }).success).toBe(false)
  })

  it('bounds the size to a non-negative value at or under 25 MiB', () => {
    expect(channelAttachmentSchema.safeParse({ ...attachment, sizeBytes: MAX_ATTACHMENT_BYTES }).success).toBe(true)
    expect(channelAttachmentSchema.safeParse({ ...attachment, sizeBytes: MAX_ATTACHMENT_BYTES + 1 }).success).toBe(false)
    expect(channelAttachmentSchema.safeParse({ ...attachment, sizeBytes: -1 }).success).toBe(false)
    expect(channelAttachmentSchema.safeParse({ ...attachment, sizeBytes: 1.5 }).success).toBe(false)
  })
})

describe('channelInboundEventSchema', () => {
  it('accepts a text event or an attachment-only event and defaults attachments to []', () => {
    expect(channelInboundEventSchema.safeParse(inbound).success).toBe(true)
    expect(channelInboundEventSchema.safeParse({ ...inbound, text: '', attachments: [attachment] }).success).toBe(true)
    const { attachments: _dropped, ...noAttachments } = inbound
    expect(channelInboundEventSchema.parse(noAttachments).attachments).toEqual([])
    expect(channelInboundEventSchema.safeParse({ ...inbound, text: 'x'.repeat(50_001) }).success).toBe(false)
  })

  it('refuses an empty event with neither text nor attachments and rejects extras/bad kinds', () => {
    expect(channelInboundEventSchema.safeParse({ ...inbound, text: '', attachments: [] }).success).toBe(false)
    expect(channelInboundEventSchema.safeParse({ ...inbound, text: '   ', attachments: [] }).success).toBe(false)
    expect(channelInboundEventSchema.safeParse({ ...inbound, channelKind: 'email' }).success).toBe(false)
    expect(channelInboundEventSchema.safeParse({ ...inbound, extra: 1 }).success).toBe(false)
  })
})

describe('channelOutboundMessageSchema — human approval gate', () => {
  it('accepts an approved message, trims/bounds the text, and defaults attachments to []', () => {
    expect(channelOutboundMessageSchema.safeParse(outbound).success).toBe(true)
    const { attachments: _dropped, ...noAttachments } = outbound
    expect(channelOutboundMessageSchema.parse(noAttachments).attachments).toEqual([])
    expect(channelOutboundMessageSchema.safeParse({ ...outbound, text: '' }).success).toBe(false)
    expect(channelOutboundMessageSchema.safeParse({ ...outbound, text: '   ' }).success).toBe(false)
    expect(channelOutboundMessageSchema.safeParse({ ...outbound, text: 'x'.repeat(50_001) }).success).toBe(false)
    expect(channelOutboundMessageSchema.safeParse({ ...outbound, extra: 1 }).success).toBe(false)
  })

  it('requires approved to be literally true — false, missing, or a truthy stand-in all fail', () => {
    expect(channelOutboundMessageSchema.safeParse({ ...outbound, approved: false }).success).toBe(false)
    const { approved: _dropped, ...noApproval } = outbound
    expect(channelOutboundMessageSchema.safeParse(noApproval).success).toBe(false)
    expect(channelOutboundMessageSchema.safeParse({ ...outbound, approved: 'true' }).success).toBe(false)
    expect(channelOutboundMessageSchema.safeParse({ ...outbound, approved: 1 }).success).toBe(false)
  })
})

describe('channelSessionBindingSchema', () => {
  it('binds a peer to a uuid session and rejects a non-uuid or extra key', () => {
    const binding = { channelId: 'tg:chat', peer, sessionId: '123e4567-e89b-12d3-a456-426614174000' }
    expect(channelSessionBindingSchema.safeParse(binding).success).toBe(true)
    expect(channelSessionBindingSchema.safeParse({ ...binding, sessionId: 'not-a-uuid' }).success).toBe(false)
    expect(channelSessionBindingSchema.safeParse({ ...binding, extra: 1 }).success).toBe(false)
  })
})
