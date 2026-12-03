import { createHash, randomUUID } from 'node:crypto'
import type BetterSqlite3 from 'better-sqlite3'

export const CHANNEL_EVENT_RETENTION_MS = 24 * 60 * 60 * 1_000
export const CHANNEL_AUDIT_RETENTION_MS = 30 * 24 * 60 * 60 * 1_000
export const CHANNEL_MAX_SEEN_EVENTS_PER_CHANNEL = 10_000
export const CHANNEL_MAX_AUDIT_RECORDS = 10_000

export const CHANNEL_SECURITY_AUDIT_EVENTS = [
  'pairing_attempt',
  'unauthorized_sender',
  'duplicate_event',
  'rate_limit_rejection',
  'connector_failure',
  'attachment_ingested'
] as const
export type ChannelSecurityAuditEvent = (typeof CHANNEL_SECURITY_AUDIT_EVENTS)[number]
export type ChannelSecurityAuditOutcome = 'accepted' | 'rejected' | 'failed'
export type ChannelPeerKind = 'user' | 'group'
export type ChannelStatus = 'unconfigured' | 'connecting' | 'connected' | 'error'

export interface ChannelPeerRecord {
  readonly kind: ChannelPeerKind
  readonly id: string
}

export interface ChannelConfigurationRecord {
  readonly id: string
  readonly kind: string
  readonly label: string
  readonly config: Readonly<Record<string, unknown>>
  readonly status: ChannelStatus
  readonly owner: ChannelPeerRecord | null
  readonly allowlist: readonly ChannelPeerRecord[]
  readonly lastError: string | null
  readonly createdAt: number
  readonly updatedAt: number
  readonly revision: number
}

export interface UpsertChannelConfiguration {
  readonly id: string
  readonly kind: string
  readonly label: string
  readonly config?: Readonly<Record<string, unknown>>
  readonly status?: ChannelStatus
  readonly lastError?: string | null
  readonly updatedAt?: number
}

export interface ChannelSessionBindingRecord {
  readonly channelId: string
  readonly peer: ChannelPeerRecord
  readonly sessionId: string
  readonly createdAt: number
  readonly updatedAt: number
}

export interface ChannelPairingChallengeRecord {
  readonly channelId: string
  readonly codeDigest: string
  readonly expiresAt: number
  readonly createdAt: number
}

export interface ChannelSecurityAuditRecord {
  readonly id: string
  readonly channelId: string | null
  readonly eventType: ChannelSecurityAuditEvent
  readonly outcome: ChannelSecurityAuditOutcome
  readonly peerRef: string | null
  readonly eventRef: string | null
  readonly detail: string | null
  readonly createdAt: number
  readonly expiresAt: number
}

export interface RecordChannelSecurityAudit {
  readonly channelId?: string | null
  readonly eventType: ChannelSecurityAuditEvent
  readonly outcome: ChannelSecurityAuditOutcome
  readonly peer?: ChannelPeerRecord | null
  readonly eventId?: string | null
  readonly detail?: string | null
  readonly createdAt?: number
}

interface ChannelRow {
  readonly id: string
  readonly kind: string
  readonly label: string
  readonly config_json: string
  readonly status: string
  readonly owner_kind: string | null
  readonly owner_id: string | null
  readonly last_error: string | null
  readonly created_at: number
  readonly updated_at: number
  readonly revision: number
}

interface PeerRow {
  readonly peer_kind: string
  readonly peer_id: string
}

interface BindingRow extends PeerRow {
  readonly channel_id: string
  readonly session_id: string
  readonly created_at: number
  readonly updated_at: number
}

interface PairingRow {
  readonly channel_id: string
  readonly code_digest: string
  readonly expires_at: number
  readonly created_at: number
}

interface AuditRow {
  readonly id: string
  readonly channel_id: string | null
  readonly event_type: string
  readonly outcome: string
  readonly peer_ref: string | null
  readonly event_ref: string | null
  readonly detail: string | null
  readonly created_at: number
  readonly expires_at: number
}

const includes = <T extends string>(values: readonly T[], value: string): value is T =>
  values.some((candidate) => candidate === value)

const CHANNEL_STATUSES = ['unconfigured', 'connecting', 'connected', 'error'] as const
const PEER_KINDS = ['user', 'group'] as const
const AUDIT_OUTCOMES = ['accepted', 'rejected', 'failed'] as const

const parsePeer = (kind: string, id: string): ChannelPeerRecord => {
  if (!includes(PEER_KINDS, kind)) throw new TypeError('Invalid channel peer kind in database')
  return { kind, id }
}

const reference = (value: string): string =>
  createHash('sha256').update(value, 'utf8').digest('hex').slice(0, 24)

const redactDetail = (value: string | null | undefined): string | null => {
  if (value === undefined || value === null) return null
  return value
    .replace(/\b\d{6}\b/gu, '[REDACTED_CODE]')
    .replace(/\b(token|secret|password|api[_-]?key)\s*[:=]\s*[^\s,;]+/giu, '$1=[REDACTED]')
    .slice(0, 1_000)
}

export class ChannelSecurityRepository {
  readonly #database: BetterSqlite3.Database

  constructor(database: BetterSqlite3.Database) {
    this.#database = database
  }

  getConfiguration(id: string): ChannelConfigurationRecord | undefined {
    const row = this.#database.prepare<[string], ChannelRow>(`
      SELECT id, kind, label, config_json, status, owner_kind, owner_id, last_error,
        created_at, updated_at, revision
      FROM channel_configurations WHERE id = ?
    `).get(id)
    return row === undefined ? undefined : this.#toConfiguration(row)
  }

  listConfigurations(): readonly ChannelConfigurationRecord[] {
    return this.#database.prepare<[], ChannelRow>(`
      SELECT id, kind, label, config_json, status, owner_kind, owner_id, last_error,
        created_at, updated_at, revision
      FROM channel_configurations ORDER BY created_at, id
    `).all().map((row) => this.#toConfiguration(row))
  }

  upsertConfiguration(input: UpsertChannelConfiguration): ChannelConfigurationRecord {
    const now = input.updatedAt ?? Date.now()
    const row = this.#database.prepare<[
      string, string, string, string, ChannelStatus, string | null, number, number
    ], ChannelRow>(`
      INSERT INTO channel_configurations (
        id, kind, label, config_json, status, last_error, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        kind = excluded.kind,
        label = excluded.label,
        config_json = excluded.config_json,
        status = excluded.status,
        last_error = excluded.last_error,
        updated_at = excluded.updated_at,
        revision = channel_configurations.revision + 1
      RETURNING id, kind, label, config_json, status, owner_kind, owner_id, last_error,
        created_at, updated_at, revision
    `).get(
      input.id,
      input.kind,
      input.label,
      JSON.stringify(input.config ?? {}),
      input.status ?? 'unconfigured',
      input.lastError ?? null,
      now,
      now
    )
    if (row === undefined) throw new Error('Failed to persist channel configuration')
    return this.#toConfiguration(row)
  }

  setOwner(channelId: string, owner: ChannelPeerRecord | null, updatedAt = Date.now()): boolean {
    return this.#database.prepare<[string | null, string | null, number, string]>(`
      UPDATE channel_configurations SET owner_kind = ?, owner_id = ?, updated_at = ?,
        revision = revision + 1 WHERE id = ?
    `).run(owner?.kind ?? null, owner?.id ?? null, updatedAt, channelId).changes > 0
  }

  replaceAllowlist(channelId: string, peers: readonly ChannelPeerRecord[], createdAt = Date.now()): void {
    this.#database.transaction(() => {
      this.#database.prepare<[string]>('DELETE FROM channel_allowlist_peers WHERE channel_id = ?').run(channelId)
      const insert = this.#database.prepare<[string, ChannelPeerKind, string, number]>(`
        INSERT INTO channel_allowlist_peers (channel_id, peer_kind, peer_id, created_at)
        VALUES (?, ?, ?, ?)
      `)
      const unique = new Set<string>()
      for (const peer of peers) {
        const key = `${peer.kind}:${peer.id}`
        if (unique.has(key)) continue
        unique.add(key)
        insert.run(channelId, peer.kind, peer.id, createdAt)
      }
    }).immediate()
  }

  isAllowed(channelId: string, peer: ChannelPeerRecord): boolean {
    const row = this.#database.prepare<[string, ChannelPeerKind, string, ChannelPeerKind, string], { allowed: number }>(`
      SELECT EXISTS (
        SELECT 1 FROM channel_configurations
        WHERE id = ? AND owner_kind IS NOT NULL AND (
          (owner_kind = ? AND owner_id = ?)
          OR EXISTS (
            SELECT 1 FROM channel_allowlist_peers
            WHERE channel_id = channel_configurations.id AND peer_kind = ? AND peer_id = ?
          )
        )
      ) AS allowed
    `).get(channelId, peer.kind, peer.id, peer.kind, peer.id)
    return row?.allowed === 1
  }

  getSessionBinding(channelId: string, peer: ChannelPeerRecord): ChannelSessionBindingRecord | undefined {
    const row = this.#database.prepare<[string, ChannelPeerKind, string], BindingRow>(`
      SELECT channel_id, peer_kind, peer_id, session_id, created_at, updated_at
      FROM channel_session_bindings WHERE channel_id = ? AND peer_kind = ? AND peer_id = ?
    `).get(channelId, peer.kind, peer.id)
    return row === undefined ? undefined : this.#toBinding(row)
  }

  bindSession(channelId: string, peer: ChannelPeerRecord, sessionId: string, now = Date.now()): ChannelSessionBindingRecord {
    const row = this.#database.prepare<[
      string, ChannelPeerKind, string, string, number, number
    ], BindingRow>(`
      INSERT INTO channel_session_bindings (
        channel_id, peer_kind, peer_id, session_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(channel_id, peer_kind, peer_id) DO UPDATE SET
        session_id = excluded.session_id,
        updated_at = excluded.updated_at
      RETURNING channel_id, peer_kind, peer_id, session_id, created_at, updated_at
    `).get(channelId, peer.kind, peer.id, sessionId, now, now)
    if (row === undefined) throw new Error('Failed to persist channel session binding')
    return this.#toBinding(row)
  }

  resetSessionBinding(channelId: string, peer: ChannelPeerRecord): boolean {
    return this.#database.prepare<[string, ChannelPeerKind, string]>(`
      DELETE FROM channel_session_bindings WHERE channel_id = ? AND peer_kind = ? AND peer_id = ?
    `).run(channelId, peer.kind, peer.id).changes > 0
  }

  storePairingChallenge(channelId: string, codeDigest: string, expiresAt: number, createdAt = Date.now()): void {
    this.#database.prepare<[string, string, number, number]>(`
      INSERT INTO channel_pairing_challenges (channel_id, code_digest, expires_at, created_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(channel_id) DO UPDATE SET code_digest = excluded.code_digest,
        expires_at = excluded.expires_at, created_at = excluded.created_at
    `).run(channelId, codeDigest, expiresAt, createdAt)
  }

  consumePairingChallenge(channelId: string, now = Date.now()): ChannelPairingChallengeRecord | undefined {
    return this.#database.transaction(() => {
      const row = this.#database.prepare<[string], PairingRow>(`
        SELECT channel_id, code_digest, expires_at, created_at
        FROM channel_pairing_challenges WHERE channel_id = ?
      `).get(channelId)
      this.#database.prepare<[string]>('DELETE FROM channel_pairing_challenges WHERE channel_id = ?').run(channelId)
      if (row === undefined || row.expires_at < now) return undefined
      return {
        channelId: row.channel_id,
        codeDigest: row.code_digest,
        expiresAt: row.expires_at,
        createdAt: row.created_at
      }
    }).immediate()
  }

  recordEventIfNew(channelId: string, eventId: string, now = Date.now(), retentionMs = CHANNEL_EVENT_RETENTION_MS): boolean {
    return this.#database.transaction(() => {
      this.cleanup(now)
      const result = this.#database.prepare<[string, string, number, number]>(`
        INSERT INTO channel_seen_events (channel_id, event_id, seen_at, expires_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(channel_id, event_id) DO NOTHING
      `).run(channelId, eventId, now, now + retentionMs)
      this.#database.prepare<[string, string, number]>(`
        DELETE FROM channel_seen_events
        WHERE channel_id = ? AND event_id IN (
          SELECT event_id FROM channel_seen_events WHERE channel_id = ?
          ORDER BY seen_at DESC, event_id DESC LIMIT -1 OFFSET ?
        )
      `).run(channelId, channelId, CHANNEL_MAX_SEEN_EVENTS_PER_CHANNEL)
      return result.changes > 0
    }).immediate()
  }

  recordAudit(input: RecordChannelSecurityAudit): ChannelSecurityAuditRecord {
    const createdAt = input.createdAt ?? Date.now()
    const id = randomUUID()
    const peerRef = input.peer === undefined || input.peer === null
      ? null
      : reference(`${input.peer.kind}:${input.peer.id}`)
    const eventRef = input.eventId === undefined || input.eventId === null
      ? null
      : reference(input.eventId)
    const detail = redactDetail(input.detail)
    const expiresAt = createdAt + CHANNEL_AUDIT_RETENTION_MS
    const row = this.#database.prepare<[
      string, string | null, ChannelSecurityAuditEvent, ChannelSecurityAuditOutcome,
      string | null, string | null, string | null, number, number
    ], AuditRow>(`
      INSERT INTO channel_security_audit (
        id, channel_id, event_type, outcome, peer_ref, event_ref, detail, created_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      RETURNING id, channel_id, event_type, outcome, peer_ref, event_ref, detail,
        created_at, expires_at
    `).get(
      id,
      input.channelId ?? null,
      input.eventType,
      input.outcome,
      peerRef,
      eventRef,
      detail,
      createdAt,
      expiresAt
    )
    if (row === undefined) throw new Error('Failed to record channel security audit event')
    this.cleanup(createdAt)
    return this.#toAudit(row)
  }

  listAudit(channelId?: string, limit = 100): readonly ChannelSecurityAuditRecord[] {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500) {
      throw new RangeError('Audit limit must be between 1 and 500')
    }
    const rows = channelId === undefined
      ? this.#database.prepare<[number], AuditRow>(`
          SELECT id, channel_id, event_type, outcome, peer_ref, event_ref, detail,
            created_at, expires_at
          FROM channel_security_audit ORDER BY created_at DESC, id DESC LIMIT ?
        `).all(limit)
      : this.#database.prepare<[string, number], AuditRow>(`
          SELECT id, channel_id, event_type, outcome, peer_ref, event_ref, detail,
            created_at, expires_at
          FROM channel_security_audit WHERE channel_id = ?
          ORDER BY created_at DESC, id DESC LIMIT ?
        `).all(channelId, limit)
    return rows.map((row) => this.#toAudit(row))
  }

  cleanup(now = Date.now()): { readonly seenEvents: number; readonly pairingChallenges: number; readonly auditRecords: number } {
    const pairingChallenges = this.#database
      .prepare<[number]>('DELETE FROM channel_pairing_challenges WHERE expires_at < ?')
      .run(now).changes
    const seenEvents = this.#database
      .prepare<[number]>('DELETE FROM channel_seen_events WHERE expires_at < ?')
      .run(now).changes
    let auditRecords = this.#database
      .prepare<[number]>('DELETE FROM channel_security_audit WHERE expires_at < ?')
      .run(now).changes
    auditRecords += this.#database.prepare<[number]>(`
      DELETE FROM channel_security_audit WHERE id IN (
        SELECT id FROM channel_security_audit
        ORDER BY created_at DESC, id DESC LIMIT -1 OFFSET ?
      )
    `).run(CHANNEL_MAX_AUDIT_RECORDS).changes
    return { seenEvents, pairingChallenges, auditRecords }
  }

  #toConfiguration(row: ChannelRow): ChannelConfigurationRecord {
    if (!includes(CHANNEL_STATUSES, row.status)) throw new TypeError('Invalid channel status in database')
    const owner = row.owner_kind === null || row.owner_id === null
      ? null
      : parsePeer(row.owner_kind, row.owner_id)
    const allowlist = this.#database.prepare<[string], PeerRow>(`
      SELECT peer_kind, peer_id FROM channel_allowlist_peers
      WHERE channel_id = ? ORDER BY created_at, peer_kind, peer_id
    `).all(row.id).map((peer) => parsePeer(peer.peer_kind, peer.peer_id))
    const config = JSON.parse(row.config_json) as unknown
    if (typeof config !== 'object' || config === null || Array.isArray(config)) {
      throw new TypeError('Invalid channel configuration JSON in database')
    }
    return {
      id: row.id,
      kind: row.kind,
      label: row.label,
      config: config as Readonly<Record<string, unknown>>,
      status: row.status,
      owner,
      allowlist,
      lastError: row.last_error,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      revision: row.revision
    }
  }

  #toBinding(row: BindingRow): ChannelSessionBindingRecord {
    return {
      channelId: row.channel_id,
      peer: parsePeer(row.peer_kind, row.peer_id),
      sessionId: row.session_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }
  }

  #toAudit(row: AuditRow): ChannelSecurityAuditRecord {
    if (!includes(CHANNEL_SECURITY_AUDIT_EVENTS, row.event_type)) {
      throw new TypeError('Invalid channel audit event in database')
    }
    if (!includes(AUDIT_OUTCOMES, row.outcome)) {
      throw new TypeError('Invalid channel audit outcome in database')
    }
    return {
      id: row.id,
      channelId: row.channel_id,
      eventType: row.event_type,
      outcome: row.outcome,
      peerRef: row.peer_ref,
      eventRef: row.event_ref,
      detail: row.detail,
      createdAt: row.created_at,
      expiresAt: row.expires_at
    }
  }
}
