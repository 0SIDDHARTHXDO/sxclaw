import { z } from 'zod'

const channelIdSchema = z.string().trim().min(1).max(120)
const peerIdSchema = z.string().trim().min(1).max(240)
const eventIdSchema = z.string().trim().min(1).max(240)
const timestampSchema = z.number().int().nonnegative()

export const channelKindSchema = z.enum([
  'telegram',
  'discord',
  'slack',
  'whatsapp',
  'teams',
  'google_chat',
  'signal',
  'line',
  'feishu',
  'mattermost',
  'qq',
  'wecom',
  'matrix'
])

export const channelPeerKindSchema = z.enum(['user', 'group'])

export const channelPeerSchema = z
  .object({
    kind: channelPeerKindSchema,
    id: peerIdSchema
  })
  .strict()

export const channelAllowlistSchema = z
  .object({
    owner: channelPeerSchema.nullable(),
    peers: z.array(channelPeerSchema).max(1_000).default([])
  })
  .strict()

export const channelPairingChallengeSchema = z
  .object({
    channelId: channelIdSchema,
    code: z.string().regex(/^\d{6}$/),
    expiresAt: timestampSchema
  })
  .strict()

export const channelPairingAttemptSchema = z
  .object({
    channelId: channelIdSchema,
    peer: channelPeerSchema,
    code: z.string().regex(/^\d{6}$/),
    receivedAt: timestampSchema
  })
  .strict()

export const channelAttachmentSchema = z
  .object({
    id: z.string().trim().min(1).max(240),
    name: z.string().trim().min(1).max(255),
    mediaType: z.string().trim().min(1).max(200),
    sizeBytes: z.number().int().nonnegative().max(25 * 1024 * 1024),
    sourceUrl: z.url().optional()
  })
  .strict()

export const channelInboundEventSchema = z
  .object({
    id: eventIdSchema,
    channelId: channelIdSchema,
    channelKind: channelKindSchema,
    peer: channelPeerSchema,
    occurredAt: timestampSchema,
    text: z.string().max(50_000),
    attachments: z.array(channelAttachmentSchema).max(20).default([])
  })
  .strict()
  .refine((event) => event.text.trim().length > 0 || event.attachments.length > 0, {
    message: 'Inbound channel events require text or an attachment'
  })

export const channelOutboundMessageSchema = z
  .object({
    channelId: channelIdSchema,
    peer: channelPeerSchema,
    text: z.string().trim().min(1).max(50_000),
    attachments: z.array(channelAttachmentSchema).max(20).default([]),
    approved: z.literal(true)
  })
  .strict()

export const channelSessionBindingSchema = z
  .object({
    channelId: channelIdSchema,
    peer: channelPeerSchema,
    sessionId: z.string().uuid()
  })
  .strict()

export type ChannelKind = z.infer<typeof channelKindSchema>
export type ChannelPeer = z.infer<typeof channelPeerSchema>
export type ChannelAllowlist = z.infer<typeof channelAllowlistSchema>
export type ChannelPairingChallenge = z.infer<typeof channelPairingChallengeSchema>
export type ChannelPairingAttempt = z.infer<typeof channelPairingAttemptSchema>
export type ChannelAttachment = z.infer<typeof channelAttachmentSchema>
export type ChannelInboundEvent = z.infer<typeof channelInboundEventSchema>
export type ChannelOutboundMessage = z.infer<typeof channelOutboundMessageSchema>
export type ChannelSessionBinding = z.infer<typeof channelSessionBindingSchema>
