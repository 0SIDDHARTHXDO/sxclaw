// Palette input row (PRD §12.1). 52 px: a 20 px aperture glyph (turns Ready-coloured when the Ask
// SXCLAW row is selected), the query input with placeholder "Search or run a command", and — when
// scoped — a scope chip with a remove x plus the Esc hint. Purely presentational; the parent owns
// the query string and all key handling (passed through onKeyDown).
import { Aperture, X } from 'lucide-react'
import { Kbd } from '../primitives/Kbd'
import { scopeLabel, type ScopeKind } from './commandRegistry'

export interface PaletteInputProps {
  value: string
  scope: ScopeKind | null
  /** True when the selected row is the Ask SXCLAW row — the glyph becomes Ready-coloured (§12.1). */
  askActive?: boolean
  platform?: 'mac' | 'other'
  inputRef?: React.Ref<HTMLInputElement>
  onChange(next: string): void
  onKeyDown(e: React.KeyboardEvent<HTMLInputElement>): void
  onRemoveScope(): void
}

export function PaletteInput({
  value, scope, askActive, platform, inputRef, onChange, onKeyDown, onRemoveScope,
}: PaletteInputProps): React.JSX.Element {
  return (
    <div className="ap-palette-input-row">
      <span className={`ap-palette-glyph${askActive ? ' is-ready' : ''}`}>
        <Aperture size={20} aria-hidden />
      </span>
      <input
        ref={inputRef}
        className="ap-palette-input"
        type="text"
        role="combobox"
        aria-expanded="true"
        aria-autocomplete="list"
        placeholder="Search or run a command"
        spellCheck={false}
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
      />
      {scope != null ? (
        <span className="ap-palette-scope-chip">
          {scopeLabel(scope)}
          <button type="button" className="ap-palette-scope-x" aria-label="Remove scope" onClick={onRemoveScope}>
            <X size={12} aria-hidden />
          </button>
        </span>
      ) : null}
      <span className="ap-palette-esc">
        <Kbd keys="Esc" size="small" {...(platform != null ? { platform } : {})} />
      </span>
    </div>
  )
}
