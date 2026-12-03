// Context Item Row (PRD §11.3): the two-line row for an Instruction, Fact, Note, or Memory. A kind
// glyph, the title on line one, the first line of the content on line two, and a right cluster with
// the scope ("This workspace" / "Pinned to …"), the "Used by SXCLAW" toggle, and — for an
// agent-proposed memory — an amber Proposed chip plus Accept / Dismiss (A / D). Nothing is
// remembered silently. Presentational: the model derives every label and the enabled state.
import { Toggle } from '../primitives/Toggle'
import { Button } from '../primitives/Button'
import { ScrollText, CircleCheck, StickyNote, Brain, type LucideIcon } from 'lucide-react'
import {
  contextScopeLabel, firstLine, contextAccessibleName,
  type ContextItem, type ContextKind,
} from './contextModel'

const KIND_ICON: Record<ContextKind, LucideIcon> = {
  instruction: ScrollText, fact: CircleCheck, note: StickyNote, memory: Brain,
}

export interface ContextItemRowProps {
  item: ContextItem
  selected?: boolean
  /** One roving tab stop is supplied by ContextScreen; default keeps standalone use accessible. */
  tabIndex?: number
  onSelect?: (e?: React.MouseEvent) => void
  onFocus?: () => void
  onToggleEnabled?: (enabled: boolean) => void
  onAccept?: () => void
  onDismiss?: () => void
  className?: string
}
export function ContextItemRow(props: ContextItemRowProps): React.JSX.Element {
  const { item, selected, tabIndex, onSelect, onFocus, onToggleEnabled, onAccept, onDismiss, className } = props
  const Icon = KIND_ICON[item.kind]
  const preview = firstLine(item.content)
  const cls = [
    'ap-ctx-row',
    selected ? 'is-selected' : '',
    item.proposed ? 'is-proposed' : '',
    item.enabled ? '' : 'is-off',
    className ?? '',
  ].filter(Boolean).join(' ')
  return (
    <div
      role="row"
      className={cls}
      data-kind={item.kind}
      aria-selected={selected ? true : undefined}
      aria-label={contextAccessibleName(item)}
      tabIndex={tabIndex ?? 0}
      data-context-id={item.id}
      onClick={onSelect}
      onFocus={onFocus}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); onSelect?.() }
        else if (item.proposed && (e.key === 'a' || e.key === 'A')) { e.preventDefault(); onAccept?.() }
        else if (item.proposed && (e.key === 'd' || e.key === 'D')) { e.preventDefault(); onDismiss?.() }
      }}
    >
      <span className="ap-ctx-row-glyph" aria-hidden><Icon size={16} strokeWidth={2} /></span>

      <span className="ap-ctx-row-lines">
        <span className="ap-ctx-row-titlerow">
          <span className="ap-ctx-row-title">{item.title}</span>
          {item.proposed ? <span className="ap-ctx-row-proposed t-caps-xs">Proposed</span> : null}
        </span>
        <span className="ap-ctx-row-preview">{preview || 'Empty'}</span>
        <span className="ap-ctx-row-scope t-caps-xs">{contextScopeLabel(item)}</span>
      </span>

      <span className="ap-ctx-row-actions" onClick={(e) => e.stopPropagation()}>
        {item.proposed ? (
          <span className="ap-ctx-row-decide">
            <Button variant="primary" size="s" onClick={onAccept}>Accept</Button>
            <Button variant="ghost" size="s" onClick={onDismiss}>Dismiss</Button>
          </span>
        ) : (
          <Toggle
            checked={item.enabled}
            aria-label="Used by SXCLAW"
            {...(onToggleEnabled ? { onChange: onToggleEnabled } : {})}
          />
        )}
      </span>
    </div>
  )
}
