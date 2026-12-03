// One palette result row (PRD §12.1 result row, §12.2 glyphs). Presentational: 16 px type glyph
// (a state dot for tasks, a tint dot for workspaces), title with matched characters marked, an
// optional context line, and a right-aligned shortcut (Kbd) or secondary value. Selection styling
// is driven by the parent; the sliding bar is one shared element rendered by Palette, not here.
import {
  Command, FileText, Sparkles, SlidersHorizontal, Bot, Boxes, Zap, Paperclip, Aperture,
  type LucideIcon,
} from 'lucide-react'
import { Kbd } from '../primitives/Kbd'
import type { ResultType } from './commandRegistry'
import type { MatchRange, PaletteResult } from './paletteSearch'

/** Type → 16 px glyph. Tasks (state dot) and workspaces (tint dot) render a dot instead → null. */
const TYPE_ICON: Partial<Record<ResultType, LucideIcon>> = {
  action: Command, file: FileText, skill: Sparkles, setting: SlidersHorizontal,
  agent: Bot, model: Boxes, automation: Zap, context: Paperclip, ask: Aperture,
}

function Highlighted({ text, ranges }: { text: string; ranges: readonly MatchRange[] }): React.JSX.Element {
  if (ranges.length === 0) return <>{text}</>
  const out: React.JSX.Element[] = []
  let cursor = 0
  ranges.forEach(([start, end], i) => {
    if (start > cursor) out.push(<span key={`t${i}`}>{text.slice(cursor, start)}</span>)
    out.push(<mark key={`m${i}`}>{text.slice(start, end)}</mark>)
    cursor = end
  })
  if (cursor < text.length) out.push(<span key="tail">{text.slice(cursor)}</span>)
  return <>{out}</>
}

export interface PaletteResultRowProps {
  result: PaletteResult
  domId: string
  selected: boolean
  /** Context line: path, workspace, section, relative time (§12.1). */
  context?: string
  /** Shortcut chord to render as Kbd hints on the right (§12.1). */
  chord?: string
  /** State-dot colour for tasks; tint-dot colour for workspaces. */
  dotColor?: string
  platform?: 'mac' | 'other'
  onSelect(id: string): void
  onActivate(id: string, alternate: boolean): void
}
// @APPEND-ROW-A

export function PaletteResultRow({
  result, domId, selected, context, chord, dotColor, platform, onSelect, onActivate,
}: PaletteResultRowProps): React.JSX.Element {
  const Icon = TYPE_ICON[result.type]
  const cls = `ap-palette-row${selected ? ' is-selected' : ''}${result.isTopHit ? ' is-top' : ''}`
  return (
    <div
      role="option"
      id={domId}
      aria-selected={selected}
      className={cls}
      onMouseMove={() => { if (!selected) onSelect(result.id) }}
      onClick={(e) => onActivate(result.id, e.ctrlKey || e.metaKey)}
    >
      {result.type === 'task' ? (
        <span className="ap-palette-row-dot" style={dotColor != null ? { background: dotColor } : undefined} />
      ) : result.type === 'workspace' ? (
        <span className="ap-palette-tint-dot" style={dotColor != null ? { background: dotColor } : undefined} />
      ) : Icon ? (
        <span className="ap-palette-row-glyph"><Icon size={16} aria-hidden /></span>
      ) : (
        <span className="ap-palette-row-glyph" />
      )}
      <span className="ap-palette-row-title">
        <Highlighted text={result.title} ranges={result.ranges} />
      </span>
      {context != null && context !== '' ? <span className="ap-palette-row-context">{context}</span> : null}
      <span className="ap-palette-row-right">
        {chord != null && chord !== '' ? (
          <Kbd keys={chord} size="small" {...(platform != null ? { platform } : {})} />
        ) : result.subtitle != null && result.subtitle !== '' ? (
          result.subtitle
        ) : null}
      </span>
    </div>
  )
}
