// ContextRow (PRD §9.3 WITH row, §9.4 item 2, §13.5). The Composer's middle row (36 px):
// the workspace chip first (tint dot + name, never removable), then each attached context
// item as a 24 px chip led by its residency glyph with a remove button, a "+N" overflow
// chip when items are folded, and a trailing ghost "Add context" chip. Residency, overflow
// folding, and the remove-button copy all come from composerModel; this is the view.
import { Plus, X } from 'lucide-react'
import { ResidencyGlyph } from '../aperture'
import {
  contextChipAriaLabel,
  contextItemResidency,
  visibleContextChips,
  type ContextItem,
} from './composerModel'

export interface ContextWorkspace {
  id: string
  name: string
  /** Tint token for the leading dot (e.g. 'var(--tint-volt)'); falls back to the default. */
  tint?: string
}

export interface ContextRowProps {
  workspace: ContextWorkspace
  items: readonly ContextItem[]
  /** Chips beyond this fold into the "+N" chip; <= 0 shows all (§9.3). */
  maxVisible?: number
  onRemove: (id: string) => void
  onAddContext: () => void
  onShowOverflow?: () => void
  readOnly?: boolean
  className?: string
}
export function ContextRow(props: ContextRowProps): React.JSX.Element {
  const { workspace, items, maxVisible = 0, onRemove, onAddContext, onShowOverflow, readOnly = false, className } = props
  const { visible, overflow } = visibleContextChips(items, maxVisible)

  return (
    <div className={`ap-with${className ? ` ${className}` : ''}`} role="group" aria-label="Context">
      <span className="ap-with-ws" title={workspace.name}>
        <span
          className="ap-with-ws-dot"
          aria-hidden="true"
          style={workspace.tint !== undefined ? { background: workspace.tint } : {}}
        />
        <span className="ap-with-ws-name">{workspace.name}</span>
      </span>

      {visible.map((item) => (
        <span key={item.id} className="ap-with-chip" data-type={item.type} data-residency={contextItemResidency(item)}>
          <ResidencyGlyph residency={contextItemResidency(item)} size={12} className="ap-with-chip-glyph" />
          <span className="ap-with-chip-label">{item.label}</span>
          {readOnly ? null : (
            <button
              type="button"
              className="ap-with-chip-remove"
              aria-label={contextChipAriaLabel(item)}
              onClick={() => onRemove(item.id)}
            >
              <X size={11} strokeWidth={2.25} absoluteStrokeWidth aria-hidden="true" />
            </button>
          )}
        </span>
      ))}

      {overflow > 0 ? (
        <button
          type="button"
          className="ap-with-overflow"
          aria-label={`${overflow} more context ${overflow === 1 ? 'item' : 'items'}. Show all.`}
          onClick={onShowOverflow}
        >
          +{overflow}
        </button>
      ) : null}

      {readOnly ? null : (
        <button type="button" className="ap-with-add" onClick={onAddContext}>
          <Plus size={12} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
          <span>Add context</span>
        </button>
      )}
    </div>
  )
}
/* @APPEND-CONTEXTROW-1 */
