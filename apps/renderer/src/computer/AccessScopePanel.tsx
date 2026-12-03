// Access scope panel (PRD §11.2 point 3). The workspace's computer-access scope as a three-position
// segmented control in the Mode Switch style (§13.7) — Off, Ask first (default), Allowed during runs —
// with the "Always ask before" checkbox allowlist under it. Typing into password fields and purchases
// are locked on and can't be unchecked. Presentational; safetyModel owns the data.
import { Checkbox } from '../primitives'
import {
  ACCESS_SCOPE_LABEL,
  ACCESS_SCOPE_ORDER,
  ALWAYS_ASK_ITEMS,
  type AccessScope,
  type AlwaysAskKey,
} from './safetyModel'
import './computer.css'

export interface AccessScopePanelProps {
  /** Names the workspace in the section heading. */
  workspaceName: string
  scope: AccessScope
  onScopeChange?: (scope: AccessScope) => void
  /** Checked state of the "Always ask before" allowlist. */
  alwaysAsk: Record<AlwaysAskKey, boolean>
  onAlwaysAskChange?: (key: AlwaysAskKey, next: boolean) => void
  className?: string
}

/* @APPEND-ACCESS-SCOPE-PANEL */

export function AccessScopePanel({
  workspaceName,
  scope,
  onScopeChange,
  alwaysAsk,
  onAlwaysAskChange,
  className,
}: AccessScopePanelProps): React.JSX.Element {
  return (
    <section className={`ap-computer-scope${className ? ` ${className}` : ''}`}>
      <h2 className="ap-computer-section-title">Access scope</h2>
      <p className="ap-computer-section-note">How SXCLAW may take control in {workspaceName}.</p>
      <div className="ap-computer-seg" role="radiogroup" aria-label={`Access scope for ${workspaceName}`}>
        {ACCESS_SCOPE_ORDER.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={scope === s}
            className={`ap-computer-seg-opt${scope === s ? ' is-on' : ''}`}
            onClick={() => onScopeChange?.(s)}
          >
            {ACCESS_SCOPE_LABEL[s]}
          </button>
        ))}
      </div>
      <fieldset className="ap-computer-alwaysask">
        <legend className="ap-computer-alwaysask-legend">Always ask before</legend>
        <ul className="ap-computer-alwaysask-list">
          {ALWAYS_ASK_ITEMS.map((item) => (
            <li key={item.key} className="ap-computer-alwaysask-row">
              <Checkbox
                checked={item.locked ? true : (alwaysAsk[item.key] ?? item.defaultOn)}
                disabled={item.locked}
                label={item.label}
                onChange={(next) => !item.locked && onAlwaysAskChange?.(item.key, next)}
              />
              {item.locked ? <span className="ap-computer-lock" aria-label="Locked on">Always</span> : null}
            </li>
          ))}
        </ul>
      </fieldset>
    </section>
  )
}
