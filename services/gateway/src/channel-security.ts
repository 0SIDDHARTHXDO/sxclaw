import { createHash, randomInt, randomUUID } from 'node:crypto'
import type {
  ChannelPeerRecord,
  ChannelSecurityRepository
} from '@openassist/database'
import {
  channelAllowlistSchema,
  channelAttachmentSchema,
  channelInboundEventSchema,
  channelOutboundMessageSchema,
  channelPairingAttemptSchema,
  channelPeerSchema,
  type ChannelAllowlist,
  type ChannelAttachment,
  type ChannelInboundEvent,
  type ChannelOutboundMessage,
  type ChannelPairingChallenge,
  type ChannelPeer
} from '@openassist/shared-contracts'

export const CHANNEL_PAIRING_TTL_MS = 10 * 60 * 1_000
export const CHANNEL_DUPLICATE_WINDOW_MS = 24 * 60 * 60 * 1_000
export const CHANNEL_RECONNECT_MAX_DELAY_MS = 30_000
export const CHANNEL_OUTBOUND_LIMIT_PER_MINUTE = 30
export const CHANNEL_MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024

const peerKey = (channelId: string, peer: ChannelPeer): string =>
  `${channelId}:${peer.kind}:${peer.id}`

export class ChannelPairingManager {
  readonly #now: () => number
  readonly #challenges = new Map<string, { readonly digest: string; readonly expiresAt: number }>()

  constructor(now: () => number = () => Date.now()) {
    this.#now = now
  }

  create(channelId: string): ChannelPairingChallenge {
    const code = randomInt(0, 1_000_000).toString().padStart(6, '0')
    const expiresAt = this.#now() + CHANNEL_PAIRING_TTL_MS
    this.#challenges.set(channelId, { digest: this.#digest(channelId, code), expiresAt })
    return { channelId, code, expiresAt }
  }

  verify(input: unknown): ChannelPeer | undefined {
    const attempt = channelPairingAttemptSchema.safeParse(input)
    if (!attempt.success) return undefined
    const challenge = this.#challenges.get(attempt.data.channelId)
    this.#challenges.delete(attempt.data.channelId)
    if (challenge === undefined || attempt.data.receivedAt > challenge.expiresAt) return undefined
    return challenge.digest === this.#digest(attempt.data.channelId, attempt.data.code)
      ? attempt.data.peer
      : undefined
  }

  clear(channelId: string): void {
    this.#challenges.delete(channelId)
  }

  #digest(channelId: string, code: string): string {
    return createHash('sha256').update(`${channelId}:${code}`, 'utf8').digest('hex')
  }
}

export class ChannelAuthorizationPolicy {
  readonly #allowlists = new Map<string, ChannelAllowlist>()

  set(channelId: string, allowlist: unknown): ChannelAllowlist {
    const validated = channelAllowlistSchema.parse(allowlist)
    this.#allowlists.set(channelId, validated)
    return validated
  }

  pairOwner(channelId: string, owner: unknown): ChannelAllowlist {
    const peer = channelPeerSchema.parse(owner)
    return this.set(channelId, { owner: peer, peers: [] })
  }

  isAllowed(channelId: string, peer: unknown): boolean {
    const candidate = channelPeerSchema.safeParse(peer)
    if (!candidate.success) return false
    const allowlist = this.#allowlists.get(channelId)
    if (allowlist === undefined || allowlist.owner === null) return false
    const key = peerKey(channelId, candidate.data)
    return (
      peerKey(channelId, allowlist.owner) === key ||
      allowlist.peers.some((allowed) => peerKey(channelId, allowed) === key)
    )
  }
}

export class ChannelSessionRegistry {
  readonly #sessions = new Map<string, string>()
  readonly #createId: () => string

  constructor(createId: () => string = () => randomUUID()) {
    this.#createId = createId
  }

  getOrCreate(channelId: string, peer: ChannelPeer): string {
    const key = peerKey(channelId, peer)
    const existing = this.#sessions.get(key)
    if (existing !== undefined) return existing
    const sessionId = this.#createId()
    this.#sessions.set(key, sessionId)
    return sessionId
  }

  reset(channelId: string, peer: ChannelPeer): boolean {
    return this.#sessions.delete(peerKey(channelId, peer))
  }
}

export class ChannelDuplicateEventGuard {
  readonly #seen = new Map<string, number>()
  readonly #now: () => number
  readonly #windowMs: number

  constructor(now: () => number = () => Date.now(), windowMs = CHANNEL_DUPLICATE_WINDOW_MS) {
    this.#now = now
    this.#windowMs = windowMs
  }

  accept(input: unknown): ChannelInboundEvent | undefined {
    const event = channelInboundEventSchema.safeParse(input)
    if (!event.success) return undefined
    const now = this.#now()
    this.#prune(now)
    const key = `${event.data.channelId}:${event.data.id}`
    if (this.#seen.has(key)) return undefined
    this.#seen.set(key, now)
    return event.data
  }

  #prune(now: number): void {
    const earliest = now - this.#windowMs
    for (const [key, timestamp] of this.#seen) {
      if (timestamp < earliest) this.#seen.delete(key)
    }
  }
}

export class ChannelReconnectBackoff {
  readonly #baseDelayMs: number
  readonly #maxDelayMs: number
  #attempt = 0

  constructor(baseDelayMs = 1_000, maxDelayMs = CHANNEL_RECONNECT_MAX_DELAY_MS) {
    if (!Number.isSafeInteger(baseDelayMs) || baseDelayMs < 1 || maxDelayMs < baseDelayMs) {
      throw new RangeError('Reconnect delays are invalid.')
    }
    this.#baseDelayMs = baseDelayMs
    this.#maxDelayMs = maxDelayMs
  }

  nextDelay(): number {
    const delay = Math.min(this.#baseDelayMs * 2 ** this.#attempt, this.#maxDelayMs)
    this.#attempt += 1
    return delay
  }

  reset(): void {
    this.#attempt = 0
  }
}

export class ChannelOutboundRateLimiter {
  readonly #sent = new Map<string, number[]>()
  readonly #now: () => number
  readonly #limit: number

  constructor(now: () => number = () => Date.now(), limit = CHANNEL_OUTBOUND_LIMIT_PER_MINUTE) {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('Rate limit must be positive.')
    this.#now = now
    this.#limit = limit
  }

  consume(channelId: string): boolean {
    const now = this.#now()
    const timestamps = this.#sent.get(channelId) ?? []
    while ((timestamps[0] ?? now) <= now - 60_000) timestamps.shift()
    if (timestamps.length >= this.#limit) {
      this.#sent.set(channelId, timestamps)
      return false
    }
    timestamps.push(now)
    this.#sent.set(channelId, timestamps)
    return true
  }
}

export function validateChannelAttachment(input: unknown): ChannelAttachment | undefined {
  const attachment = channelAttachmentSchema.safeParse(input)
  return attachment.success ? attachment.data : undefined
}

export function authorizeExternalSend(input: unknown, explicitlyApproved: boolean): ChannelOutboundMessage | undefined {
  if (!explicitlyApproved) return undefined
  const message = channelOutboundMessageSchema.safeParse(input)
  return message.success ? message.data : undefined
}

export interface ChannelApprovalGateway {
  request(draft: {
    readonly category: 'external_send'
    readonly risk: 'high'
    readonly title: string
    readonly description: string
    readonly scopes: readonly string[]
    readonly paths: readonly string[]
    readonly preview?: string
  }, signal?: AbortSignal): Promise<boolean>
}

export interface ExternalSendDraft {
  readonly channelId: string
  readonly peer: ChannelPeer
  readonly text: string
  readonly attachments?: readonly ChannelAttachment[]
}

export interface PersistentChannelSecurityOptions {
  readonly repository: ChannelSecurityRepository
  readonly approvals: ChannelApprovalGateway
  readonly now?: () => number
  readonly createId?: () => string
}

/**
 * Coordinates the persisted channel-security foundation without implementing a connector.
 * Every outbound authorization creates a fresh, destination-scoped approval request and
 * fails closed when approval is unavailable, denied, malformed, expired, or cancelled.
 */
export class PersistentChannelSecurity {
  readonly #repository: ChannelSecurityRepository
  readonly #approvals: ChannelApprovalGateway
  readonly #now: () => number
  readonly #createId: () => string

  constructor(options: PersistentChannelSecurityOptions) {
    this.#repository = options.repository
    this.#approvals = options.approvals
    this.#now = options.now ?? (() => Date.now())
    this.#createId = options.createId ?? (() => randomUUID())
  }

  isAllowed(channelId: string, peer: ChannelPeer): boolean {
    return this.#repository.isAllowed(channelId, peer)
  }

  acceptInbound(input: unknown): ChannelInboundEvent | undefined {
    const parsed = channelInboundEventSchema.safeParse(input)
    if (!parsed.success) return undefined

    if (!this.#repository.isAllowed(parsed.data.channelId, parsed.data.peer)) {
      this.#repository.recordAudit({
        channelId: parsed.data.channelId,
        eventType: 'unauthorized_sender',
        outcome: 'rejected',
        peer: parsed.data.peer,
        eventId: parsed.data.id,
        createdAt: this.#now()
      })
      return undefined
    }

    if (!this.#repository.recordEventIfNew(parsed.data.channelId, parsed.data.id, this.#now())) {
      this.#repository.recordAudit({
        channelId: parsed.data.channelId,
        eventType: 'duplicate_event',
        outcome: 'rejected',
        peer: parsed.data.peer,
        eventId: parsed.data.id,
        createdAt: this.#now()
      })
      return undefined
    }

    return parsed.data
  }

  verifyPairing(input: unknown): ChannelPeer | undefined {
    const attempt = channelPairingAttemptSchema.safeParse(input)
    if (!attempt.success) return undefined

    const challenge = this.#repository.consumePairingChallenge(
      attempt.data.channelId,
      attempt.data.receivedAt
    )
    const accepted = challenge !== undefined && challenge.codeDigest === this.#digest(
      attempt.data.channelId,
      attempt.data.code
    )

    this.#repository.recordAudit({
      channelId: attempt.data.channelId,
      eventType: 'pairing_attempt',
      outcome: accepted ? 'accepted' : 'rejected',
      peer: attempt.data.peer,
      detail: accepted ? 'Owner pairing accepted' : 'Owner pairing rejected',
      createdAt: attempt.data.receivedAt
    })

    if (!accepted) return undefined
    this.#repository.setOwner(attempt.data.channelId, attempt.data.peer, attempt.data.receivedAt)
    return attempt.data.peer
  }

  storePairingChallenge(challenge: ChannelPairingChallenge): void {
    this.#repository.storePairingChallenge(
      challenge.channelId,
      this.#digest(challenge.channelId, challenge.code),
      challenge.expiresAt,
      this.#now()
    )
  }

  recordRateLimitRejection(channelId: string, peer?: ChannelPeer): void {
    this.#repository.recordAudit({
      channelId,
      eventType: 'rate_limit_rejection',
      outcome: 'rejected',
      ...(peer === undefined ? {} : { peer }),
      createdAt: this.#now()
    })
  }

  recordConnectorFailure(channelId: string, error: unknown): void {
    const detail = error instanceof Error ? error.message : 'Connector operation failed'
    this.#repository.recordAudit({
      channelId,
      eventType: 'connector_failure',
      outcome: 'failed',
      detail,
      createdAt: this.#now()
    })
  }

  /**
   * Replies to an already-authorized inbound peer. This is not a new destination:
   * the owner or allowlisted sender already passed pairing/allowlist checks.
   * Brand-new destinations still require authorizeOutbound().
   */
  authorizeInboundReply(draft: ExternalSendDraft): ChannelOutboundMessage | undefined {
    const peer = channelPeerSchema.safeParse(draft.peer)
    if (!peer.success || draft.text.trim().length === 0) return undefined
    if (!this.#repository.isAllowed(draft.channelId, peer.data)) return undefined
    const parsed = channelOutboundMessageSchema.safeParse({
      channelId: draft.channelId,
      peer: peer.data,
      text: draft.text,
      attachments: [...(draft.attachments ?? [])],
      approved: true
    })
    return parsed.success ? parsed.data : undefined
  }

  async authorizeOutbound(
    draft: ExternalSendDraft,
    signal?: AbortSignal
  ): Promise<ChannelOutboundMessage | undefined> {
    const peer = channelPeerSchema.safeParse(draft.peer)
    if (!peer.success || draft.text.trim().length === 0) return undefined
    if (!this.#repository.isAllowed(draft.channelId, peer.data)) return undefined

    const scope = `channel_send:${draft.channelId}:${peer.data.kind}:${this.#peerReference(peer.data)}`
    const approved = await this.#approvals.request({
      category: 'external_send',
      risk: 'high',
      title: 'Send external channel message',
      description: `Send one message through channel ${draft.channelId} to the selected ${peer.data.kind}.`,
      scopes: [scope],
      paths: [],
      preview: draft.text.slice(0, 500)
    }, signal)
    if (!approved) return undefined

    return channelOutboundMessageSchema.safeParse({
      channelId: draft.channelId,
      peer: peer.data,
      text: draft.text,
      attachments: [...(draft.attachments ?? [])],
      approved: true
    }).success
      ? channelOutboundMessageSchema.parse({
          channelId: draft.channelId,
          peer: peer.data,
          text: draft.text,
          attachments: [...(draft.attachments ?? [])],
          approved: true
        })
      : undefined
  }

  getOrCreateSessionBinding(channelId: string, peer: ChannelPeer): string {
    const existing = this.#repository.getSessionBinding(channelId, peer)
    if (existing !== undefined) return existing.sessionId
    const sessionId = this.#createId()
    this.#repository.bindSession(channelId, peer, sessionId, this.#now())
    return sessionId
  }

  cleanup(): void {
    this.#repository.cleanup(this.#now())
  }

  #digest(channelId: string, code: string): string {
    return createHash('sha256').update(`${channelId}:${code}`, 'utf8').digest('hex')
  }

  #peerReference(peer: ChannelPeerRecord): string {
    return createHash('sha256')
      .update(`${peer.kind}:${peer.id}`, 'utf8')
      .digest('hex')
      .slice(0, 24)
  }
}
