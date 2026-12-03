// Mention picker (PRD §9.4 items 2 & 4, §9.14). The inline overlay the Composer raises when
// the intent field reports an open `@` (Context) or `/` (Skill) token. It lists the filtered
// candidates as a listbox — each with a residency glyph (context) or skill glyph, its label,
// and an optional second-line detail — with one active option. Keyboard navigation and
// commit live in the Composer (it owns the textarea focus); this is the presentation and
// pointer handling only.
import { ResidencyGlyph } from '../aperture'
import { Zap } from 'lucide-react'
import { pickerTitle, type MentionCandidate, type PickerKind } from './composerModel'

export interface MentionPickerProps {
  kind: PickerKind
  candidates: MentionCandidate[]
  activeIndex: number
  listId?: string
  onChoose: (candidate: MentionCandidate, index: number) => void
  onHoverIndex: (index: number) => void
  className?: string
}

export function MentionPicker(props: MentionPickerProps): React.JSX.Element {
  const { kind, candidates, activeIndex, listId, onChoose, onHoverIndex, className } = props
  return (
    <div className={`ap-picker${className ? ` ${className}` : ''}`} data-kind={kind}>
      <div className="ap-picker-head" aria-hidden="true">
        {pickerTitle(kind)}
      </div>
      <ul
        className="ap-picker-list"
        role="listbox"
        aria-label={pickerTitle(kind)}
        {...(listId !== undefined ? { id: listId } : {})}
      >
        {candidates.map((c, i) => (
          <li
            key={c.id}
            role="option"
            aria-selected={i === activeIndex}
            className={`ap-picker-opt${i === activeIndex ? ' is-active' : ''}`}
            onMouseEnter={() => onHoverIndex(i)}
            onMouseDown={(e) => {
              // Keep textarea focus; commit before blur.
              e.preventDefault()
              onChoose(c, i)
            }}
          >
            <span className="ap-picker-glyph" aria-hidden="true">
              {c.residency ? <ResidencyGlyph residency={c.residency} size={14} /> : <Zap size={14} absoluteStrokeWidth />}
            </span>
            <span className="ap-picker-text">
              <span className="ap-picker-label">{c.label}</span>
              {c.detail ? <span className="ap-picker-detail">{c.detail}</span> : null}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
