// Workspace Switcher (PRD §11.4). A 560 px panel anchored under the Top Chrome workspace button:
// surface.elevated, radius.l, shadow.e3, at most 480 px tall. A "Switch workspace" filter field
// (focused on open) drives a listbox of two-line rows; arrow keys move the selection while focus
// stays in the field (the combobox pattern), Enter switches (T20), Ctrl+Shift+1..8 switch directly,
// Esc closes. Hovering or arrowing a row previews its tint in the room's light. Footer: New workspace
// and Manage workspaces. Presentational: the panel positions and the store swap are the caller's job.
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Plus, Settings2, Search } from 'lucide-react'
import { Button } from '../primitives/Button'
import { WorkspaceRow } from './WorkspaceRow'
import {
  clampSwitcherFocus, filterWorkspaces, switcherKeyDecision, switchShortcut, SWITCHER_EMPTY_HINT,
  WORKSPACE_SWITCHER_WIDTH, type Workspace, type WorkspaceTint,
} from './workspacesModel'

export interface WorkspaceSwitcherProps {
  workspaces: readonly Workspace[]
  activeId?: string | null
  nowMs: number
  onSwitch?: (workspace: Workspace) => void
  onNewWorkspace?: () => void
  onManage?: () => void
  /** Preview a tint in the State Light (or null to clear) as the selection moves (§11.4). */
  onPreviewTint?: (tint: WorkspaceTint | null) => void
  onClose?: () => void
  className?: string
}
export function WorkspaceSwitcher(props: WorkspaceSwitcherProps): React.JSX.Element {
  const { workspaces, activeId, nowMs, onSwitch, onNewWorkspace, onManage, onPreviewTint, onClose, className } = props
  const [query, setQuery] = useState('')
  const [focus, setFocus] = useState(0)
  const base = useId().replace(/:/g, '')
  const inputRef = useRef<HTMLInputElement | null>(null)

  const shown = useMemo(() => filterWorkspaces(workspaces, query), [workspaces, query])
  const clampFocus = clampSwitcherFocus(focus, shown.length)
  const onlyOne = workspaces.length === 1

  // Focus the filter field on open (§11.4 pt9).
  useEffect(() => { inputRef.current?.focus() }, [])
  // Reset the cursor when the filter changes.
  useEffect(() => { setFocus(0) }, [query])
  // Preview the tint of the focused row; clear on unmount.
  useEffect(() => {
    const ws = shown[clampFocus]
    onPreviewTint?.(ws ? ws.tint : null)
    return () => onPreviewTint?.(null)
  }, [shown, clampFocus, onPreviewTint])

  const rowId = (i: number): string => `${base}-ws-${i}`
  const commit = (ws: Workspace | undefined): void => { if (ws) onSwitch?.(ws) }

  // @APPEND-SWITCHER-KEYS
  // Key handling lives in the pure model (switcherKeyDecision, §11.4 pt9/pt14); this stays a thin router.
  const onKeyDown = (e: React.KeyboardEvent): void => {
    const decision = switcherKeyDecision(e, focus, shown.length)
    if (!decision) return // let the key fall through to the filter field (typing, etc.)
    e.preventDefault()
    switch (decision.kind) {
      case 'switch': commit(workspaces[decision.fullIndex]); break
      case 'move': setFocus(decision.focus); break
      case 'confirm': commit(shown[decision.shownIndex]); break
      case 'close': onClose?.(); break
    }
  }
  return (
    <div
      role="dialog"
      aria-label="Switch workspace"
      className={`ap-ws-switcher${className ? ` ${className}` : ''}`}
      style={{ width: WORKSPACE_SWITCHER_WIDTH }}
      onKeyDown={onKeyDown}
    >
      <div className="ap-ws-switcher-search">
        <span className="ap-ws-switcher-search-icon" aria-hidden><Search size={16} /></span>
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          className="ap-ws-switcher-input"
          placeholder="Switch workspace"
          aria-label="Switch workspace"
          aria-expanded
          aria-controls={`${base}-list`}
          aria-activedescendant={shown.length > 0 ? rowId(clampFocus) : undefined}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {/* @APPEND-SWITCHER-BODY */}
      <div className="ap-ws-switcher-list" role="listbox" id={`${base}-list`} aria-label="Workspaces">
        {shown.length === 0 ? (
          <p className="ap-ws-switcher-nomatch">No workspaces match “{query.trim()}”.</p>
        ) : (
          shown.map((w, i) => (
            <WorkspaceRow
              key={w.id}
              workspace={w}
              nowMs={nowMs}
              id={rowId(i)}
              active={w.id === activeId}
              focused={i === clampFocus}
              shortcut={switchShortcut(workspaces.indexOf(w))}
              onSelect={() => commit(w)}
              onPreview={() => setFocus(i)}
            />
          ))
        )}
        {onlyOne ? <p className="ap-ws-switcher-hint">{SWITCHER_EMPTY_HINT}</p> : null}
      </div>
      <div className="ap-ws-switcher-footer">
        <Button variant="ghost" size="s" leadingIcon={<Plus size={14} strokeWidth={2} />} onClick={onNewWorkspace}>
          New workspace
        </Button>
        <Button variant="ghost" size="s" leadingIcon={<Settings2 size={14} />} onClick={onManage}>
          Manage workspaces
        </Button>
      </div>
    </div>
  )
}
