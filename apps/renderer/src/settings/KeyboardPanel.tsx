// Keyboard settings panel (PRD §11.9 point 9 + §7 conflict flow). The 'keyboard' section is the one
// part of Settings NOT driven by SETTINGS_SCHEMA — it renders KEYBOARD_GROUPS, each a titled block of
// shortcut rows. Every row pairs a label with a ShortcutRecorder; capturing a chord runs conflict
// detection (findShortcutConflict). A clash opens a ConfirmDialog ("… is used by X. Replace it?");
// confirming unassigns the previous owner and rebinds the target. A toolbar offers Reset all / Export
// / Import. Search terms are highlighted. No binding state here — the parent owns groups + applies.
import { useState } from 'react'
import { RotateCcw, Download, Upload } from 'lucide-react'
import { Button } from '../primitives/Button'
import { ConfirmDialog } from '../primitives/Modal'
import { ShortcutRecorder } from './ShortcutRecorder'
import { type ShortcutGroup, findShortcutConflict, formatShortcutConflict, splitHighlight } from './settingsModel'

export interface KeyboardPanelProps {
  groups: readonly ShortcutGroup[]
  query?: string
  onRebind: (bindingId: string, chord: string) => void
  onResetAll: () => void
  onExport: () => void
  onImport: () => void
}

interface PendingConflict { bindingId: string; chord: string; conflictId: string; message: string }

export function KeyboardPanel(props: KeyboardPanelProps): React.JSX.Element {
  const { groups, onRebind, onResetAll, onExport, onImport } = props
  const query = props.query ?? ''
  const [conflict, setConflict] = useState<PendingConflict | null>(null)

  const capture = (bindingId: string, chord: string): void => {
    const hit = findShortcutConflict(groups, chord, bindingId)
    if (hit) {
      setConflict({ bindingId, chord, conflictId: hit.bindingId, message: formatShortcutConflict(chord, hit.label) })
      return
    }
    onRebind(bindingId, chord)
  }

  const resolve = (): void => {
    if (!conflict) return
    onRebind(conflict.conflictId, '')
    onRebind(conflict.bindingId, conflict.chord)
    setConflict(null)
  }
  return (
    <div className="ap-kbd-panel">
      <div className="ap-kbd-toolbar">
        <Button variant="ghost" size="s" leadingIcon={<RotateCcw size={14} aria-hidden />} onClick={onResetAll}>Reset all</Button>
        <Button variant="ghost" size="s" leadingIcon={<Download size={14} aria-hidden />} onClick={onExport}>Export</Button>
        <Button variant="ghost" size="s" leadingIcon={<Upload size={14} aria-hidden />} onClick={onImport}>Import</Button>
      </div>
      {groups.map((g) => (
        <section key={g.id} className="ap-kbd-group">
          <h3 className="ap-kbd-group-title t-label-m">{g.label}</h3>
          <div className="ap-kbd-rows">
            {g.bindings.map((b) => (
              <div key={b.id} className="ap-kbd-row">
                <span className="ap-kbd-row-label t-body-s">
                  {splitHighlight(b.label, query).map((p, i) => (
                    p.hit ? <mark key={i} className="ap-set-hl">{p.text}</mark> : <span key={i}>{p.text}</span>
                  ))}
                </span>
                <ShortcutRecorder keys={b.chord} label={b.label} onCapture={(c) => capture(b.id, c)} />
              </div>
            ))}
          </div>
        </section>
      ))}
      <ConfirmDialog
        open={conflict !== null}
        title={conflict?.message ?? 'Shortcut in use'}
        consequence="The command that used this shortcut will be left unassigned until you set a new one."
        confirmLabel="Replace"
        onCancel={() => setConflict(null)}
        onConfirm={resolve}
      />
    </div>
  )
}
