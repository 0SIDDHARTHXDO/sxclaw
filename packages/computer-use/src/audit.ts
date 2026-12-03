import { createHash } from 'node:crypto'
import { SecretRedactor } from '@openassist/sentinel'

export interface AuditEvent {
  readonly seq: number
  readonly at: number
  readonly type: string
  readonly sessionId: string
  readonly payload: Readonly<Record<string, unknown>>
  readonly prevHash: string
  readonly hash: string
}

export const AUDIT_GENESIS = '0'.repeat(64)
const GENESIS = AUDIT_GENESIS

export interface AuditChainOptions {
  /**
   * Observe an event after it has been added to the in-memory chain. Consumers
   * may project a bounded summary elsewhere (for example, into the Run Ledger),
   * but an observer must never be able to change chain behaviour.
   */
  readonly onAppend?: (event: AuditEvent) => void
}

export class AuditChain {
  readonly #redactor = new SecretRedactor()
  readonly #events: AuditEvent[] = []
  readonly #onAppend: ((event: AuditEvent) => void) | undefined

  constructor(options: AuditChainOptions = {}) {
    this.#onAppend = options.onAppend
  }

  /**
   * Rebuild a chain from previously persisted events (oldest → newest) so
   * appends continue from the real tail hash and `verify()` can check an
   * on-disk trail. The events are trusted verbatim — they are NOT re-hashed
   * here, so a tampered row is caught by a following `verify()`, not hidden by
   * the reload.
   */
  static resume(events: readonly AuditEvent[], options: AuditChainOptions = {}): AuditChain {
    const chain = new AuditChain(options)
    for (const event of events) chain.#events.push(event)
    return chain
  }

  get length(): number {
    return this.#events.length
  }

  get events(): readonly AuditEvent[] {
    return this.#events
  }

  append(type: string, sessionId: string, payload: Readonly<Record<string, unknown>>, at = Date.now()): AuditEvent {
    const prevHash = this.#events.at(-1)?.hash ?? GENESIS
    const redacted = this.#redactor.redact(payload) as Readonly<Record<string, unknown>>
    const seq = this.#events.length + 1
    const body = JSON.stringify({ seq, at, type, sessionId, payload: redacted, prevHash })
    const hash = createHash('sha256').update(body).digest('hex')
    const event: AuditEvent = { seq, at, type, sessionId, payload: redacted, prevHash, hash }
    this.#events.push(event)
    try {
      this.#onAppend?.(event)
    } catch {
      // An observer is telemetry only. It must not break or alter the chain.
    }
    return event
  }

  verify(): { ok: boolean; brokenAt: number | null } {
    let prev = GENESIS
    for (const event of this.#events) {
      if (event.prevHash !== prev) return { ok: false, brokenAt: event.seq }
      const body = JSON.stringify({
        seq: event.seq,
        at: event.at,
        type: event.type,
        sessionId: event.sessionId,
        payload: event.payload,
        prevHash: event.prevHash
      })
      const hash = createHash('sha256').update(body).digest('hex')
      if (hash !== event.hash) return { ok: false, brokenAt: event.seq }
      prev = event.hash
    }
    return { ok: true, brokenAt: null }
  }
}
