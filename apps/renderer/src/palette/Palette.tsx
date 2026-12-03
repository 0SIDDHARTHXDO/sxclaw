// Command Palette (PRD §12.1 anatomy, §12.6 motion, §12.9 a11y). The presentational shell over the
// pure engine: commandRegistry (ids/shortcuts/scopes), paletteSearch (ranking → groups), paletteNav
// (key handling). Fully controlled — the parent owns the query, the pinned selection id, the scope,
// and every activation; this component renders and routes keys. DOM-free logic lives in the models,
// so this file is verified by tsc + build (renderer tests run in node with no DOM). Not mounted into
// App.tsx yet (additive). A `dialog` → `combobox` → `listbox` with aria-activedescendant.
import { useLayoutEffect, useRef, useState } from 'react'
import './palette.css'
import { PaletteInput } from './PaletteInput'
import { PaletteResultRow } from './PaletteResultRow'
import { PaletteFooter } from './PaletteFooter'
import { PalettePreview, type PalettePreviewData } from './PalettePreview'
import { moveSelection, jumpGroup, scopeForType, shouldRemoveScope, shouldShowPrefixHints, footerHints } from './paletteNav'
import { SCOPE_PREFIXES, type ScopeKind } from './commandRegistry'
import type { PaletteResult, PaletteResults } from './paletteSearch'

const PREVIEW_MIN_WIDTH = 1440
const WIDE_TRIGGER_WIDTH = 1920

/** DOM id for a result row (aria-activedescendant target); result ids carry dots/colons. */
function optionDomId(id: string): string { return `ap-opt-${id.replace(/[^\w-]/g, '_')}` }

export interface PaletteProps {
  query: string
  results: PaletteResults
  selectedId: string | null
  scope?: ScopeKind | null
  platform?: 'mac' | 'other'
  windowWidth?: number
  closing?: boolean
  contextFor?: (result: PaletteResult) => string | undefined
  chordFor?: (result: PaletteResult) => string | undefined
  /** Honest §12.2 Ctrl+Enter (alternate) label for the selected row, or `null` to hide the footer hint
   *  (the surface can't perform an alternate for it). Omit to keep the selection-derived legacy label. */
  alternateFor?: (result: PaletteResult) => string | null
  dotColorFor?: (result: PaletteResult) => string | undefined
  previewFor?: (result: PaletteResult) => PalettePreviewData | null | undefined
  onQueryChange: (next: string) => void
  onSelectionChange: (id: string | null) => void
  onActivate: (id: string, alternate: boolean) => void
  onScope: (scope: ScopeKind) => void
  onRemoveScope: () => void
  onShowAll: (group: string) => void
  onClose: () => void
}
// @APPEND-PAL-A

export function Palette(props: PaletteProps): React.JSX.Element {
  const {
    query, results, selectedId, platform, windowWidth = 1280, closing = false,
    contextFor, chordFor, alternateFor, dotColorFor, previewFor,
    onQueryChange, onSelectionChange, onActivate, onScope, onRemoveScope, onShowAll, onClose,
  } = props
  const scope = props.scope ?? results.scope
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [bar, setBar] = useState<{ y: number; h: number; active: boolean }>({ y: 0, h: 40, active: false })

  const selected = selectedId != null ? results.flat.find((r) => r.id === selectedId) ?? null : null
  const previewData = selected && previewFor ? previewFor(selected) ?? null : null
  const showPreview = selected?.hasPreview === true && windowWidth >= PREVIEW_MIN_WIDTH && previewData != null
  const listId = 'ap-palette-listbox'

  // Slide the shared selection bar to the selected row and scroll it into view (§12.1 / §12.5).
  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    const el = selectedId != null ? list.querySelector<HTMLElement>(`#${CSS.escape(optionDomId(selectedId))}`) : null
    if (!el) { setBar((b) => ({ ...b, active: false })); return }
    setBar({ y: el.offsetTop, h: el.offsetHeight, active: true })
    el.scrollIntoView({ block: 'nearest' })
  }, [selectedId, results])

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    const mod = e.ctrlKey || e.metaKey
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        onSelectionChange(mod ? jumpGroup(results, selectedId, 1) : moveSelection(results, selectedId, 1))
        break
      case 'ArrowUp':
        e.preventDefault()
        onSelectionChange(mod ? jumpGroup(results, selectedId, -1) : moveSelection(results, selectedId, -1))
        break
      case 'Enter':
        if (selectedId != null) { e.preventDefault(); onActivate(selectedId, mod) }
        break
      case 'Tab': {
        e.preventDefault()
        const next = selected ? scopeForType(selected.type) : null
        if (next != null) onScope(next)
        break
      }
      case 'Backspace':
        if (shouldRemoveScope(query, scope)) { e.preventDefault(); onRemoveScope() }
        break
      case 'Escape':
        e.preventDefault(); onClose()
        break
      default:
        break
    }
  }
  // @APPEND-PAL-B
  const widthClass = showPreview ? ' ap-palette--wide' : windowWidth >= WIDE_TRIGGER_WIDTH ? ' ap-palette--w720' : ''
  const groupNodes = results.groups.map((g) => (
    <div role="group" aria-label={g.label} key={g.group}>
      <div className="ap-palette-group-header">{g.label}</div>
      {g.items.map((r) => {
        const context = contextFor?.(r)
        const chord = chordFor?.(r)
        const dotColor = dotColorFor?.(r)
        return (
          <PaletteResultRow
            key={r.id} result={r} domId={optionDomId(r.id)} selected={r.id === selectedId}
            {...(platform != null ? { platform } : {})}
            {...(context != null ? { context } : {})}
            {...(chord != null ? { chord } : {})}
            {...(dotColor != null ? { dotColor } : {})}
            onSelect={onSelectionChange}
            onActivate={onActivate}
          />
        )
      })}
      {g.hasMore ? (
        <button type="button" className="ap-palette-showall" onClick={() => onShowAll(g.group)}>
          Show all {g.total}
        </button>
      ) : null}
    </div>
  ))
  // @APPEND-PAL-C
  return (
    <div className="ap-palette-scrim" onMouseDown={onClose}>
      <div className="ap-palette-root">
        <div
          className={`ap-palette${widthClass}${closing ? ' is-closing' : ''}`}
          style={{ marginTop: 'max(64px, 12vh)' }}
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="ap-palette-body">
            <div className="ap-palette-main">
              <PaletteInput
                value={query}
                scope={scope}
                askActive={selected?.type === 'ask'}
                {...(platform != null ? { platform } : {})}
                inputRef={inputRef}
                onChange={onQueryChange}
                onKeyDown={onKeyDown}
                onRemoveScope={onRemoveScope}
              />
              <div
                ref={listRef}
                className="ap-palette-results"
                role="listbox"
                id={listId}
                aria-label="Results"
                {...(selectedId != null ? { 'aria-activedescendant': optionDomId(selectedId) } : {})}
              >
                <div
                  className={`ap-palette-selbar${bar.active ? ' is-active' : ''}`}
                  style={{ transform: `translateY(${bar.y}px)`, height: bar.h }}
                />
                {results.groups.length === 0 ? <p className="ap-palette-empty">No results.</p> : groupNodes}
              </div>
              {shouldShowPrefixHints(query, scope) ? (
                <div className="ap-palette-prefix-hints" aria-hidden="true">
                  {SCOPE_PREFIXES.map((p) => (
                    <span className="ap-palette-prefix-hint" key={p.prefix}>
                      <span className="ap-palette-prefix-key">{p.prefix}</span>{p.label}
                    </span>
                  ))}
                </div>
              ) : null}
              <PaletteFooter hints={footerHints(results, selectedId, alternateFor && selected ? alternateFor(selected) : undefined)} {...(platform != null ? { platform } : {})} />
            </div>
            {showPreview ? <PalettePreview data={previewData} /> : null}
          </div>
        </div>
      </div>
    </div>
  )
}
