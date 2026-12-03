// Strike controller (PRD 3.3). The Strike is the moment SXCLAW touches the real
// world; it fires on every `action.committed`. This module owns the two pure rules
// that decide WHETHER and IN WHAT TONE a Strike fires, plus the per-surface rate
// limiter that coalesces bursts. The visual (on-Core arc, timeline Strike Mark,
// on-screen reticle) lives in the components; this stays DOM-free and testable.

export type StrikeTone = 'volt' | 'amber'

// Read-only actions never Strike — the Strike must only ever mean "something
// changed" (3.3). They get a quiet dot on the timeline instead.
const READONLY = new Set(['file.read', 'screenshot', 'page.read', 'search'])

// Destructive or outbound actions Strike in amber, not volt, because they passed an
// approval (3.3): file delete, shell command with write effects, send message,
// submit form, purchase.
const DESTRUCTIVE = new Set(['file.delete', 'shell.write', 'message.send', 'form.submit', 'purchase'])

/**
 * The tone a committed action Strikes in, or `null` when it must not Strike at all
 * (read-only). Everything that is neither read-only nor destructive Strikes in volt.
 */
export function strikeTone(actionType: string): StrikeTone | null {
  if (READONLY.has(actionType)) return null
  if (DESTRUCTIVE.has(actionType)) return 'amber'
  return 'volt'
}

/** Convenience predicate: does this action type Strike at all? */
export function shouldStrike(actionType: string): boolean {
  return strikeTone(actionType) !== null
}

export type StrikeEmit = { emit: true; count: number } | { emit: false; dueMs: number }

/**
 * One Strike per 160 ms per surface (3.3). Commits inside the window are counted and
 * the next Strike Mark shows the accumulated count (rendered as e.g. "x3"). One
 * limiter instance per surface (Core, a given timeline, the screen overlay).
 *
 * Usage: call `submit(now)` on each commit. If it returns `{emit:true}`, fire a Strike
 * now with `count`. If it returns `{emit:false, dueMs}`, schedule a `flush(dueMs)` —
 * when the window elapses `flush` emits once with the coalesced count.
 */
export class StrikeRateLimiter {
  private readonly windowMs: number
  private lastEmitMs = Number.NEGATIVE_INFINITY
  private pending = 0

  constructor(windowMs = 160) {
    this.windowMs = windowMs
  }

  submit(nowMs: number): StrikeEmit {
    if (nowMs - this.lastEmitMs >= this.windowMs) {
      this.lastEmitMs = nowMs
      const count = 1 + this.pending
      this.pending = 0
      return { emit: true, count }
    }
    this.pending += 1
    return { emit: false, dueMs: this.lastEmitMs + this.windowMs }
  }

  /** Emit the coalesced count once the window has elapsed; no-op otherwise. */
  flush(nowMs: number): { emit: true; count: number } | { emit: false } {
    if (this.pending > 0 && nowMs - this.lastEmitMs >= this.windowMs) {
      this.lastEmitMs = nowMs
      const count = this.pending
      this.pending = 0
      return { emit: true, count }
    }
    return { emit: false }
  }

  get hasPending(): boolean {
    return this.pending > 0
  }
}
