// The single live-region announcer (PRD 15.1). Exactly two regions live at the app
// root: `app-status` (polite) and `app-alert` (assertive). Every component that needs
// a screen reader to speak calls announce(text, priority) rather than touching the
// DOM; polite messages are coalesced to at most one per second (newest wins) so a
// burst of step changes does not flood the speech queue. Custody changes and
// approvals are assertive; run start, step changes, completion and failure are polite
// (15.1). The Core and all decorative motion are aria-hidden, so these announcements
// are the only screen-reader signal for agent state.

export type AnnouncePriority = 'polite' | 'assertive'

const POLITE_MIN_INTERVAL_MS = 1000

type SubmitResult = { emit: string } | { deferUntilMs: number } | { queued: true }

/**
 * Rate-limits polite announcements to one per second, coalescing a burst down to its
 * newest message. Pure and clock-injected so the 1 s window is testable without real
 * timers: the DOM layer feeds it `now` and honours the returned action.
 */
export class PoliteCoalescer {
  private lastEmitMs = Number.NEGATIVE_INFINITY
  private pending: string | null = null

  /** Offer a message at time `nowMs`. Emit now, defer until a time, or coalesce. */
  submit(text: string, nowMs: number): SubmitResult {
    if (nowMs - this.lastEmitMs >= POLITE_MIN_INTERVAL_MS) {
      this.lastEmitMs = nowMs
      this.pending = null
      return { emit: text }
    }
    const alreadyDeferred = this.pending !== null
    this.pending = text // newest wins
    if (alreadyDeferred) return { queued: true }
    return { deferUntilMs: this.lastEmitMs + POLITE_MIN_INTERVAL_MS }
  }

  /** Flush a coalesced message once its interval has elapsed; null if not yet due. */
  flush(nowMs: number): { emit: string } | null {
    if (this.pending === null || nowMs - this.lastEmitMs < POLITE_MIN_INTERVAL_MS) return null
    const text = this.pending
    this.pending = null
    this.lastEmitMs = nowMs
    return { emit: text }
  }

  /** Whether a message is waiting to be flushed. */
  get hasPending(): boolean {
    return this.pending !== null
  }
}

function now(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') return performance.now()
  return Date.now()
}

const SR_ONLY_STYLE =
  'position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;border:0'

interface Regions {
  polite: HTMLElement
  alert: HTMLElement
}

let regions: Regions | null = null
const coalescer = new PoliteCoalescer()
let flushHandle: ReturnType<typeof setTimeout> | null = null

function makeRegion(id: string, live: AnnouncePriority): HTMLElement {
  const existing = document.getElementById(id)
  if (existing) return existing
  const el = document.createElement('div')
  el.id = id
  el.setAttribute('aria-live', live)
  el.setAttribute('aria-atomic', 'true')
  el.setAttribute('role', live === 'assertive' ? 'alert' : 'status')
  el.setAttribute('style', SR_ONLY_STYLE)
  document.body.appendChild(el)
  return el
}

/** Create the two root live regions if absent. Safe to call repeatedly. */
export function ensureLiveRegions(): Regions | null {
  if (typeof document === 'undefined' || !document.body) return null
  if (!regions) {
    regions = { polite: makeRegion('app-status', 'polite'), alert: makeRegion('app-alert', 'assertive') }
  }
  return regions
}

function write(el: HTMLElement, text: string): void {
  // Clearing first makes assistive tech re-announce even when the text repeats.
  el.textContent = ''
  el.textContent = text
}

function scheduleFlush(delayMs: number): void {
  if (flushHandle !== null) return
  flushHandle = setTimeout(() => {
    flushHandle = null
    const result = coalescer.flush(now())
    if (result && regions) write(regions.polite, result.emit)
    else if (coalescer.hasPending) scheduleFlush(POLITE_MIN_INTERVAL_MS)
  }, Math.max(0, delayMs))
}

/**
 * Announce `text`. Assertive messages (custody, approvals) speak at once; polite
 * messages (run start, step changes, completion, failure) are coalesced to one per
 * second. No-op outside the DOM.
 */
export function announce(text: string, priority: AnnouncePriority = 'polite'): void {
  const r = ensureLiveRegions()
  if (!r || !text) return
  if (priority === 'assertive') {
    write(r.alert, text)
    return
  }
  const result = coalescer.submit(text, now())
  if ('emit' in result) write(r.polite, result.emit)
  else if ('deferUntilMs' in result) scheduleFlush(result.deferUntilMs - now())
}
