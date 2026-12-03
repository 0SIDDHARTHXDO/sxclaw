// Display arrangement (PRD §11.2, point 2 + 8). One tile per display in the OS arrangement, scaled so
// the whole arrangement is a fixed height. Each tile shows the last agent capture as a thumbnail (never
// a live feed), the display name + resolution in mono.xs, and a "SXCLAW may control this display"
// checkbox; a tile under agent control wears a miniature Custody Frame (1 px lines, 8 px brackets).
// Hovering shows Identify (point 8), which flashes the numbered badge on the physical display. Layout
// geometry is displayArrangementModel; this is the presentational surface.
import { layoutArrangement, ARRANGEMENT_HEIGHT_PX, type DisplayInput, type DisplayTileLayout } from './displayArrangementModel'
import './computer.css'

export interface DisplayArrangementProps {
  displays: readonly DisplayInput[]
  /** Box height in px; pass arrangementHeight(containerWidth) for the §11.2 point 13 responsive height. */
  height?: number
  /** Ids whose "SXCLAW may control this display" checkbox is checked. */
  controllableIds?: readonly string[]
  /** Ids currently under agent control — these tiles show the miniature Custody Frame. */
  underControlIds?: readonly string[]
  /** Last-agent-capture thumbnail URL per display id. */
  captures?: Readonly<Record<string, string>>
  onToggleControllable?: (id: string, next: boolean) => void
  onIdentify?: (id: string) => void
  className?: string
}

/* @APPEND-DISPLAY-ARRANGEMENT */

export function DisplayArrangement({
  displays,
  height = ARRANGEMENT_HEIGHT_PX,
  controllableIds,
  underControlIds,
  captures,
  onToggleControllable,
  onIdentify,
  className,
}: DisplayArrangementProps): React.JSX.Element {
  const layout = layoutArrangement(displays, height)
  const controllable = new Set(controllableIds ?? [])
  const controlled = new Set(underControlIds ?? [])

  const tile = (t: DisplayTileLayout): React.JSX.Element => {
    const canControl = controllable.has(t.id)
    const isControlled = controlled.has(t.id)
    const capture = captures?.[t.id]
    const label = `Display ${t.index}, ${t.resolution}${t.primary ? ', primary' : ''}${canControl ? ', SXCLAW may control' : ''}`
    return (
      <div
        key={t.id}
        className="ap-computer-tile"
        style={{ left: `${t.left}px`, top: `${t.top}px`, width: `${t.width}px`, height: `${t.height}px` }}
        data-controlled={isControlled ? 'true' : undefined}
        aria-label={label}
        onMouseEnter={() => onIdentify?.(t.id)}
      >
        <div className="ap-computer-tile-capture" aria-hidden="true">
          {capture ? <img src={capture} alt="" /> : <span className="ap-computer-tile-badge">{t.index}</span>}
        </div>
        {isControlled ? <span className="ap-computer-tile-frame" aria-hidden="true" /> : null}
        <div className="ap-computer-tile-bar">
          <span className="ap-computer-tile-name">
            {t.name}
            {t.primary ? <span className="ap-computer-tile-primary"> · primary</span> : null}
          </span>
          <span className="ap-computer-tile-res">{t.resolution}</span>
        </div>
        <label className="ap-computer-tile-check">
          <input
            type="checkbox"
            checked={canControl}
            title="SXCLAW may control this display"
            onChange={(e) => onToggleControllable?.(t.id, e.currentTarget.checked)}
          />
          <span>SXCLAW may control this display</span>
        </label>
      </div>
    )
  }

  return (
    <div className={`ap-computer-displays${className ? ` ${className}` : ''}`}>
      {displays.length === 0 ? (
        <p className="ap-computer-displays-empty">No displays detected.</p>
      ) : (
        <div className="ap-computer-arrangement" style={{ width: `${layout.width}px`, height: `${layout.height}px` }}>
          {layout.tiles.map(tile)}
        </div>
      )}
    </div>
  )
}

