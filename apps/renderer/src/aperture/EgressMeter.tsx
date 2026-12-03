// Egress meter (PRD 3.7). Lives in the Spine: the residency glyph, then "<N> egress"
// in mono. Each time a request leaves the device an Egress Tick — a 3 px dot — travels
// 10 px right from the glyph and fades over 220 ms, and the byte count rolls up digit
// by digit (each changed digit slides up 8 px over 140 ms). Clicking opens the Privacy
// popover (wired by the parent via onClick). On an on-device-only session the count
// stays "0 B" and nothing ticks. Reduced motion drops the tick and the roll (6.11).
import { useEffect, useRef, useState } from 'react'
import { formatBytes } from '../components/format-bytes'
import { diffDigits } from './egress'
import { ResidencyGlyph, type Residency } from './ResidencyGlyph'
import { useReducedMotion } from '../motion/useMotionMode'

export interface EgressMeterProps {
  /** Running total of bytes that have left the device this session. */
  bytes: number
  /** Session residency shown by the leading glyph (3.7). */
  residency?: Residency
  /** The trailing word; overridable for i18n ("egress"). */
  unitLabel?: string
  /** Opens the Privacy popover (3.7). */
  onClick?: () => void
  className?: string
}

export function EgressMeter({ bytes, residency = 'local', unitLabel = 'egress', onClick, className }: EgressMeterProps): React.JSX.Element {
  const reduced = useReducedMotion()
  const label = formatBytes(bytes)
  const prevLabelRef = useRef(label)
  const prevBytesRef = useRef(bytes)
  const [tickKey, setTickKey] = useState(0)

  // Diff against the PREVIOUS render's label so the digits that rolled this update get
  // the slide-up class exactly once. Refs update in the effect, after paint.
  const digits = diffDigits(prevLabelRef.current, label)

  useEffect(() => {
    if (bytes > prevBytesRef.current && !reduced) setTickKey((k) => k + 1)
    prevBytesRef.current = bytes
    prevLabelRef.current = label
  }, [bytes, label, reduced])

  const full = `${label} ${unitLabel}`
  return (
    <button
      type="button"
      className={`egress-meter${className ? ` ${className}` : ''}`}
      onClick={onClick}
      aria-label={full}
      title={full}
    >
      <span className="egress-glyph">
        <ResidencyGlyph residency={residency} size={12} />
        {tickKey > 0 && !reduced && <span className="egress-tick" key={tickKey} aria-hidden />}
      </span>
      <span className="egress-count" aria-hidden>
        {digits.map((d, i) => (
          <span key={i} className={`egress-digit${d.changed && !reduced ? ' egress-digit-roll' : ''}`}>
            {d.char === ' ' ? ' ' : d.char}
          </span>
        ))}
        <span className="egress-unit">&nbsp;{unitLabel}</span>
      </span>
    </button>
  )
}
