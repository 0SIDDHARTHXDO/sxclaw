// Quick Start row (PRD §9.6). A single text row built from a real signal (a pinned skill,
// a repeated task, or an automation's suggested manual run) — never a canned example. It
// shows the capability-class glyph, the phrase, and a Tab-to-insert hint on hover. Choosing
// one fills the Composer; it does not launch.
import { FolderOpen, Globe, Table2, Mail, SquareTerminal, type LucideIcon } from 'lucide-react'
import type { QuickStartItem } from './sectionsModel'
import { QUICK_START_HINT } from './sectionsModel'
import type { CapabilityClass } from './estimateModel'

const CAPABILITY_GLYPH: Record<CapabilityClass, LucideIcon> = {
  files: FolderOpen,
  browser: Globe,
  spreadsheet: Table2,
  email: Mail,
  terminal: SquareTerminal,
}

export interface QuickStartRowProps {
  item: QuickStartItem
  onChoose: (item: QuickStartItem) => void
  className?: string
}

export function QuickStartRow(props: QuickStartRowProps): React.JSX.Element {
  const { item, onChoose, className } = props
  const Glyph = CAPABILITY_GLYPH[item.capability]
  return (
    <button
      type="button"
      className={`ap-qrow${className ? ` ${className}` : ''}`}
      role="listitem"
      data-source={item.source}
      onClick={() => onChoose(item)}
    >
      <span className="ap-qrow-glyph" aria-hidden="true">
        <Glyph size={14} absoluteStrokeWidth />
      </span>
      <span className="ap-qrow-phrase">{item.phrase}</span>
      <span className="ap-qrow-hint" aria-hidden="true">
        {QUICK_START_HINT}
      </span>
    </button>
  )
}
