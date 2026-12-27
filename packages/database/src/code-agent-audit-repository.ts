/**
 * Coding-agent audit persistence (PRDIDE §7.10, PHASE 13).
 *
 * A thin store over the `code_agent_audit` hash chain. It never hashes and never
 * redacts — those are the service's job (via @openassist/computer-use
 * AuditChain, which redacts with SecretRedactor before a row is ever built), so
 * no credential reaches this layer. This repository only appends the already-
 * computed links and reads them back in chain order.
 *
 * `append` is append-only and ordered by `seq` per session; a duplicate
 * `(session_id, seq)` is a programming error (two writers on one session) and
 * surfaces as the UNIQUE constraint rather than silently overwriting history.
 */

import type BetterSqlite3 from 'better-sqlite3'

export interface CodeAgentAuditRow {
  readonly id: string
  readonly sessionId: string
  readonly turnId: string
  readonly seq: number
  readonly type: string
  readonly summary: string
  /** Opaque JSON: the REDACTED payload the chain hashed. */
  readonly payloadJson: string
  readonly prevHash: string
  readonly hash: string
  readonly createdAt: number
}

interface AuditDbRow {
  readonly id: string
  readonly session_id: string
  readonly turn_id: string
  readonly seq: number
  readonly type: string
  readonly summary: string
  readonly payload_json: string
  readonly prev_hash: string
  readonly hash: string
  readonly created_at: number
}

const toRow = (row: AuditDbRow): CodeAgentAuditRow => ({
  id: row.id,
  sessionId: row.session_id,
  turnId: row.turn_id,
  seq: row.seq,
  type: row.type,
  summary: row.summary,
  payloadJson: row.payload_json,
  prevHash: row.prev_hash,
  hash: row.hash,
  createdAt: row.created_at
})

export class CodeAgentAuditRepository {
  readonly #database: BetterSqlite3.Database

  constructor(database: BetterSqlite3.Database) {
    this.#database = database
  }

  append(row: CodeAgentAuditRow): CodeAgentAuditRow {
    this.#database
      .prepare<[string, string, string, number, string, string, string, string, string, number]>(`
        INSERT INTO code_agent_audit
          (id, session_id, turn_id, seq, type, summary, payload_json, prev_hash, hash, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(row.id, row.sessionId, row.turnId, row.seq, row.type, row.summary, row.payloadJson, row.prevHash, row.hash, row.createdAt)
    return row
  }

  /** All events for a session in chain order (oldest → newest). */
  list(sessionId: string, limit = 2_000): readonly CodeAgentAuditRow[] {
    return this.#database
      .prepare<[string, number], AuditDbRow>(`
        SELECT id, session_id, turn_id, seq, type, summary, payload_json, prev_hash, hash, created_at
        FROM code_agent_audit
        WHERE session_id = ? AND session_id IN (SELECT id FROM code_chat_sessions WHERE history_owner=sx_history_owner())
        ORDER BY seq ASC
        LIMIT ?
      `)
      .all(sessionId, limit)
      .map(toRow)
  }

  /** The latest event for a session, or null — used to continue the chain. */
  latest(sessionId: string): CodeAgentAuditRow | null {
    const row = this.#database
      .prepare<[string], AuditDbRow>(`
        SELECT id, session_id, turn_id, seq, type, summary, payload_json, prev_hash, hash, created_at
        FROM code_agent_audit
        WHERE session_id = ? AND session_id IN (SELECT id FROM code_chat_sessions WHERE history_owner=sx_history_owner())
        ORDER BY seq DESC
        LIMIT 1
      `)
      .get(sessionId)
    return row === undefined ? null : toRow(row)
  }
}
