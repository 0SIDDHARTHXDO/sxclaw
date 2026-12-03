// Palette footer (PRD §12.1). 32 px, top border, mono hints. The Ctrl+Enter label tracks the
// selection (built by paletteNav.footerHints). Presentational; hints come from the parent.
import { Kbd } from '../primitives/Kbd'
import type { FooterHint } from './paletteNav'

export interface PaletteFooterProps {
  hints: readonly FooterHint[]
  platform?: 'mac' | 'other'
}

export function PaletteFooter({ hints, platform }: PaletteFooterProps): React.JSX.Element {
  return (
    <div className="ap-palette-footer">
      {hints.map((h) => (
        <span className="ap-palette-hint" key={h.keys}>
          <Kbd keys={h.keys} size="small" {...(platform != null ? { platform } : {})} />
          {h.label}
        </span>
      ))}
    </div>
  )
}
