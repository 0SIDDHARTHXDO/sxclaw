// Egress Privacy popover (PRD 3.7). Opened by clicking the Spine's Egress meter. Shows
// bytes out by destination, every cloud call with its time / model / size, and the
// "Keep everything on-device" switch that forces local models only (AC-07: with it on,
// the meter and this popover read 0 B in every scenario). Non-modal: rises from the meter
// with spring.snappy, dismisses on Esc or a click outside; reduced motion is a flat fade.
import { useEffect, useRef } from 'react'
import {
  effectiveEgressSummary,
  formatEgressBytes,
  formatEgressClock,
  sortCallsNewestFirst,
  summarizeEgress,
  type EgressCall,
} from './egressLog'
import { ResidencyGlyph, type Residency } from './ResidencyGlyph'
import { useReducedMotion } from '../motion/useMotionMode'

export interface EgressPrivacyLabels {
  title: string
  callsThisSession: (n: number) => string
  nothingLeft: string
  byDestination: string
  noDestinations: string
  cloudCalls: string
  keepOnDevice: string
  onDeviceHintOn: string
  onDeviceHintOff: string
  close: string
}

const DEFAULT_LABELS: EgressPrivacyLabels = {
  title: 'Privacy',
  callsThisSession: (n) => `${n} cloud ${n === 1 ? 'call' : 'calls'} this session`,
  nothingLeft: 'Nothing has left this device.',
  byDestination: 'Bytes out by destination',
  noDestinations: 'No cloud calls yet.',
  cloudCalls: 'Cloud calls',
  keepOnDevice: 'Keep everything on-device',
  onDeviceHintOn: 'Cloud models are paused — everything runs on your device.',
  onDeviceHintOff: 'Cloud models may receive data. Every byte is counted here.',
  close: 'Close',
}

export interface EgressPrivacyProps {
  open: boolean
  /** The session's cloud calls (§4.1 Egress log). */
  calls: readonly EgressCall[]
  /** Overrides the header glyph; otherwise derived from the on-device switch and totals. */
  residency?: Residency
  keepOnDevice: boolean
  onToggleOnDevice: (next: boolean) => void
  onClose?: () => void
  labels?: Partial<EgressPrivacyLabels>
  className?: string
}

export function EgressPrivacy({ open, calls, residency, keepOnDevice, onToggleOnDevice, onClose, labels, className }: EgressPrivacyProps): React.JSX.Element | null {
  const reduced = useReducedMotion()
  const ref = useRef<HTMLDivElement>(null)
  const L = { ...DEFAULT_LABELS, ...labels }

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose?.()
      }
    }
    const onDown = (e: MouseEvent): void => {
      if (ref.current && e.target instanceof Node && !ref.current.contains(e.target)) onClose?.()
    }
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('mousedown', onDown, true)
    ref.current?.focus()
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('mousedown', onDown, true)
    }
  }, [open, onClose])

  if (!open) return null

  // AC-07 is enforced defensively here: with the switch on, the roll-up and feed are empty
  // regardless of what the raw call list holds, so the popover can never show a stale total.
  const summary = effectiveEgressSummary(summarizeEgress(calls), keepOnDevice)
  const feed = keepOnDevice ? [] : sortCallsNewestFirst(calls)
  const headerResidency: Residency = residency ?? (keepOnDevice ? 'local' : summary.totalBytes > 0 ? 'hybrid' : 'local')

  const cls = ['egress-privacy', reduced ? 'is-reduced' : '', className ?? ''].filter(Boolean).join(' ')

  return (
    <div ref={ref} className={cls} role="dialog" aria-label={L.title} tabIndex={-1}>
      <header className="egress-privacy-head">
        <div className="egress-privacy-topline">
          <span className="egress-privacy-eyebrow">{L.title}</span>
          <button type="button" className="egress-privacy-close" onClick={() => onClose?.()} aria-label={L.close}>
            <svg width={14} height={14} viewBox="0 0 14 14" fill="none" aria-hidden>
              <path d="M3.5 3.5 L10.5 10.5 M10.5 3.5 L3.5 10.5" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="egress-privacy-total">
          <ResidencyGlyph residency={headerResidency} size={16} />
          <span className="egress-privacy-bytes">{formatEgressBytes(summary.totalBytes)}</span>
          <span className="egress-privacy-unit">egress</span>
        </div>
        <span className="egress-privacy-sub">{summary.totalBytes > 0 ? L.callsThisSession(summary.totalCalls) : L.nothingLeft}</span>
      </header>

      <section className="egress-privacy-section">
        <h4 className="egress-privacy-h">{L.byDestination}</h4>
        {summary.destinations.length === 0 ? (
          <p className="egress-privacy-empty">{L.noDestinations}</p>
        ) : (
          <ul className="egress-privacy-dests">
            {summary.destinations.map((d) => (
              <li key={d.destination} className="egress-privacy-dest">
                <span className="egress-privacy-dest-name" title={d.destination}>
                  {d.destination}
                </span>
                <span className="egress-privacy-bar" aria-hidden>
                  <span className="egress-privacy-bar-fill" style={{ width: `${Math.round(d.share * 100)}%` }} />
                </span>
                <span className="egress-privacy-dest-bytes">{formatEgressBytes(d.bytes)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="egress-privacy-section">
        <h4 className="egress-privacy-h">{L.cloudCalls}</h4>
        {feed.length === 0 ? (
          <p className="egress-privacy-empty">{L.noDestinations}</p>
        ) : (
          <ul className="egress-privacy-calls">
            {feed.map((c) => (
              <li key={c.id} className="egress-privacy-call">
                <span className="egress-privacy-call-time">{formatEgressClock(c.at)}</span>
                <span className="egress-privacy-call-model" title={c.model}>
                  {c.model}
                </span>
                <span className="egress-privacy-call-size">{formatEgressBytes(c.bytes)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <footer className="egress-privacy-foot">
        <button
          type="button"
          role="switch"
          aria-checked={keepOnDevice}
          className={`egress-switch${keepOnDevice ? ' is-on' : ''}`}
          onClick={() => onToggleOnDevice(!keepOnDevice)}
        >
          <span className="egress-switch-track" aria-hidden>
            <span className="egress-switch-thumb" />
          </span>
          <span className="egress-switch-text">
            <span className="egress-switch-label">{L.keepOnDevice}</span>
            <span className="egress-switch-hint">{keepOnDevice ? L.onDeviceHintOn : L.onDeviceHintOff}</span>
          </span>
        </button>
      </footer>
    </div>
  )
}
