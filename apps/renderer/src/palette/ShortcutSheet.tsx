// SXCLAW shortcut sheet (PRD §12.8). The '?' / Ctrl+Shift+/ sheet: an 880 px Modal (§13.26, size="xl")
// over the SAME registry the palette reads (commandRegistry), so every shortcut is discoverable in one
// place. A search field filters the map; the groups render in two columns; a leading "On this screen"
// group surfaces the current screen's shortcuts first; each row is drawn with Kbd (§13.33); a remapped
// shortcut shows the user's mapping with a 4 px volt dot. Controlled + additive — NOT mounted into
// App.tsx yet, and separate from the shipping components/ShortcutSheet.tsx. Verified by tsc + build.
import { useEffect, useState } from 'react'
import './shortcutSheet.css'
import { Modal } from '../primitives/Modal'
import { TextField } from '../primitives/TextField'
import { Kbd } from '../primitives/Kbd'
import {
  filterShortcuts, shortcutsByCategory, shortcutsForScreen,
  displayChord, formatChord,
  type ShortcutDef, type Platform, type PaletteScreen,
} from './commandRegistry'

export interface ShortcutSheetProps {
  open: boolean
  onClose: () => void
  /** The current screen — its shortcuts lead in an "On this screen" group (§12.8). */
  screen?: PaletteScreen | null
  platform?: 'mac' | 'other'
  /** User remaps: shortcut id → the user's chord (stored Windows-style); shows a 4 px volt dot. */
  remaps?: Readonly<Record<string, string>>
}

interface SheetGroup { key: string; label: string; isScreen: boolean; items: readonly ShortcutDef[] }

export function ShortcutSheet(props: ShortcutSheetProps): React.JSX.Element {
  const { open, onClose, screen, platform, remaps } = props
  const [query, setQuery] = useState('')

  // Clear the search each time the sheet opens.
  useEffect(() => { if (open) setQuery('') }, [open])

  const regPlat: Platform = platform === 'mac' ? 'mac' : 'win'
  const matches = filterShortcuts(query)
  const matchIds = new Set(matches.map((s) => s.id))

  const groups: SheetGroup[] = []
  // "On this screen" leads (§12.8), intersected with the active search.
  const screenItems = screen != null ? shortcutsForScreen(screen).filter((s) => matchIds.has(s.id)) : []
  if (screenItems.length > 0) {
    groups.push({ key: 'screen', label: 'On this screen', isScreen: true, items: screenItems })
  }
  for (const g of shortcutsByCategory(matches)) {
    groups.push({ key: g.category, label: g.label, isScreen: false, items: g.items })
  }

  const renderRow = (def: ShortcutDef): React.JSX.Element => {
    const remap = remaps?.[def.id]
    const remapped = remap != null && remap !== ''
    const chord = remapped ? formatChord(remap, regPlat) : displayChord(def, regPlat)
    return (
      <div className="ap-sheet-row" key={def.id}>
        <span className="ap-sheet-row-text">
          <span className="ap-sheet-row-label">{def.action}</span>
          {def.when != null ? <span className="ap-sheet-row-when">{def.when}</span> : null}
        </span>
        <span className="ap-sheet-row-keys">
          <Kbd keys={chord} size="small" {...(platform != null ? { platform } : {})} />
          {remapped ? <span className="ap-sheet-remap-dot" role="img" aria-label="Remapped" /> : null}
        </span>
      </div>
    )
  }

  return (
    <Modal open={open} onClose={onClose} title="Keyboard shortcuts" size="xl" className="ap-sheet">
      <TextField
        variant="search"
        size="m"
        label="Search shortcuts"
        value={query}
        onChange={setQuery}
        className="ap-sheet-search"
      />
      {matches.length === 0 ? (
        <p className="ap-sheet-empty">No shortcuts match “{query}”.</p>
      ) : (
        <div className="ap-sheet-grid">
          {groups.map((g) => (
            <section
              className={`ap-sheet-group${g.isScreen ? ' is-screen' : ''}`}
              key={g.key}
              aria-label={g.label}
            >
              <h3 className="ap-sheet-group-title">{g.label}</h3>
              {g.items.map(renderRow)}
            </section>
          ))}
        </div>
      )}
    </Modal>
  )
}
