// Egress model (PRD 3.7). Egress is any byte that leaves the device; it is always
// counted and shown. The Spine's Egress meter reads "<N> egress" in mono and, on each
// request, rolls the byte count up digit by digit (each changed digit slides up 8 px
// over 140 ms) while an Egress Tick dot travels right. This module is the pure count
// and the digit-diff that tells the meter which digits changed; EgressMeter.tsx owns
// the animation. On-device-only sessions never call `add`, so the meter stays "0 B".
import { formatBytes } from '../components/format-bytes'

export class EgressCounter {
  private _bytes = 0
  private _events = 0

  constructor(initialBytes = 0) {
    this._bytes = Number.isFinite(initialBytes) && initialBytes > 0 ? Math.floor(initialBytes) : 0
  }

  /** Record bytes leaving the device. Negative/non-finite deltas are ignored. */
  add(bytes: number): void {
    if (!Number.isFinite(bytes) || bytes <= 0) return
    this._bytes += Math.floor(bytes)
    this._events += 1
  }

  get bytes(): number {
    return this._bytes
  }

  get events(): number {
    return this._events
  }

  /** The Spine label, e.g. "1.2 KB egress" (0 when nothing has left the device). */
  get label(): string {
    return `${formatBytes(this._bytes)} egress`
  }
}

export interface EgressDigit {
  char: string
  /** True when this position differs from the previous render — it slides up 8 px. */
  changed: boolean
}

/**
 * Align `next` against `prev` from the RIGHT (units under units, tens under tens) and
 * flag which characters changed, so EgressMeter.tsx animates only the digits that
 * actually rolled. New leading characters (the number grew a digit) count as changed.
 */
export function diffDigits(prev: string, next: string): EgressDigit[] {
  const p = [...prev]
  const n = [...next]
  const offset = n.length - p.length
  return n.map((char, i) => {
    const pi = i - offset
    const prevChar = pi >= 0 && pi < p.length ? p[pi] : undefined
    return { char, changed: char !== prevChar }
  })
}
