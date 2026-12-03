// Safety panel (PRD §11.2 point 5). The global safety toggles (§13.31) — pause when I touch the mouse or
// keyboard, show each action before it happens, hide sensitive fields from screenshots — each with help
// text; the minimum-time-between-actions slider (0–1000 ms, default 150, step 50); and the read-only
// Stop shortcuts (Ctrl+. stops, Esc Esc takes over, Ctrl+Shift+. pauses) that can never be turned off.
import { Slider, Toggle } from '../primitives'
import {
  MIN_ACTION_GAP_MAX,
  MIN_ACTION_GAP_MIN,
  MIN_ACTION_GAP_STEP,
  SAFETY_TOGGLES,
  STOP_SHORTCUTS,
  formatActionGap,
  type SafetyToggleKey,
} from './safetyModel'
import './computer.css'

export interface SafetyPanelProps {
  toggles: Record<SafetyToggleKey, boolean>
  onToggleChange?: (key: SafetyToggleKey, next: boolean) => void
  actionGapMs: number
  onActionGapChange?: (ms: number) => void
  className?: string
}

/* @APPEND-SAFETY-PANEL */

export function SafetyPanel({
  toggles,
  onToggleChange,
  actionGapMs,
  onActionGapChange,
  className,
}: SafetyPanelProps): React.JSX.Element {
  return (
    <section className={`ap-computer-safety${className ? ` ${className}` : ''}`}>
      <h2 className="ap-computer-section-title">Safety</h2>
      <ul className="ap-computer-safety-list">
        {SAFETY_TOGGLES.map((t) => (
          <li key={t.key} className="ap-computer-safety-row">
            <div className="ap-computer-safety-text">
              <span className="ap-computer-safety-label">{t.label}</span>
              <span className="ap-computer-safety-help">{t.help}</span>
            </div>
            <Toggle
              checked={toggles[t.key] ?? t.defaultOn}
              aria-label={t.label}
              onChange={(next) => onToggleChange?.(t.key, next)}
            />
          </li>
        ))}
        {/* @APPEND-SAFETY-PANEL-GAP */}
        <li className="ap-computer-safety-row ap-computer-safety-gap">
          <div className="ap-computer-safety-text">
            <span className="ap-computer-safety-label">Minimum time between actions</span>
            <span className="ap-computer-safety-help">A longer gap gives you more time to see and stop each action.</span>
          </div>
          <Slider
            value={actionGapMs}
            min={MIN_ACTION_GAP_MIN}
            max={MIN_ACTION_GAP_MAX}
            step={MIN_ACTION_GAP_STEP}
            formatValue={formatActionGap}
            editable={false}
            aria-label="Minimum time between actions"
            className="ap-computer-gap-slider"
            onChange={(ms) => onActionGapChange?.(ms)}
          />
        </li>
      </ul>
      <div className="ap-computer-stops" role="group" aria-label="Stop shortcuts">
        <span className="ap-computer-stops-title">Stop shortcuts</span>
        <ul className="ap-computer-stops-list">
          {STOP_SHORTCUTS.map((sc) => (
            <li key={sc.action} className="ap-computer-stops-row">
              <span className="ap-computer-keys" aria-hidden="true">
                {sc.keys.map((k, i) => (
                  <kbd key={`${k}-${i}`} className="ap-computer-kbd">
                    {k}
                  </kbd>
                ))}
              </span>
              <span className="ap-computer-stops-action">{sc.action}</span>
            </li>
          ))}
        </ul>
        <p className="ap-computer-stops-note">These can never be turned off.</p>
      </div>
    </section>
  )
}