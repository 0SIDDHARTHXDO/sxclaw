// Folder Scope List (PRD §11.3): the 240 px left rail listing the folders SXCLAW may reach. Each
// row shows the folder name, its access level, an index summary (a tick bar while indexing), and a
// residency badge (on-device or cloud). A folder in an error state (missing / denied / offline)
// shows the error glyph, message, and its recovery actions inline. Selecting a folder scopes the
// file list on the right. Presentational: folders + callbacks come from props.
import { Progress } from '../primitives/Progress'
import { Button } from '../primitives/Button'
import { Folder, FolderX, ShieldAlert, CloudOff, HardDrive, Cloud } from 'lucide-react'
import {
  indexSummary, indexProgressLabel, indexFraction, folderResidency, folderError,
  ACCESS_LABEL, FOLDER_ACTION_LABEL,
  type FolderScope, type FolderScopeAction,
} from './filesModel'

const ERROR_GLYPH = { missing: FolderX, denied: ShieldAlert, offline: CloudOff } as const

export interface FolderScopeListProps {
  folders: readonly FolderScope[]
  selectedId?: string
  workspaceAllowsCloud?: boolean
  onSelect?: (folder: FolderScope) => void
  onFolderAction?: (folder: FolderScope, action: FolderScopeAction) => void
  className?: string
}
export function FolderScopeList(props: FolderScopeListProps): React.JSX.Element {
  const { folders, selectedId, workspaceAllowsCloud = false, onSelect, onFolderAction, className } = props
  return (
    <nav className={`ap-folder-list${className ? ` ${className}` : ''}`} aria-label="Folder scopes">
      <ul className="ap-folder-list-items" role="list">
        {folders.map((f) => (
          <FolderScopeRow
            key={f.id}
            folder={f}
            selected={f.id === selectedId}
            residency={folderResidency(f, workspaceAllowsCloud)}
            {...(onSelect ? { onSelect: () => onSelect(f) } : {})}
            {...(onFolderAction ? { onAction: (a: FolderScopeAction) => onFolderAction(f, a) } : {})}
          />
        ))}
      </ul>
    </nav>
  )
}

interface FolderScopeRowProps {
  folder: FolderScope
  selected: boolean
  residency: 'on-device' | 'cloud'
  onSelect?: () => void
  onAction?: (action: FolderScopeAction) => void
}
function FolderScopeRow({ folder, selected, residency, onSelect, onAction }: FolderScopeRowProps): React.JSX.Element {
  const err = folderError(folder)
  const indexing = folder.index.status === 'indexing'
  const ResidencyIcon = residency === 'cloud' ? Cloud : HardDrive
  const cls = ['ap-folder-row', selected ? 'is-selected' : '', err ? 'is-error' : ''].filter(Boolean).join(' ')

  return (
    <li className="ap-folder-list-item" role="listitem">
      <div
        className={cls}
        role="button"
        tabIndex={0}
        aria-current={selected ? true : undefined}
        aria-label={`${folder.name}, ${ACCESS_LABEL[folder.access]}, ${indexSummary(folder.index)}`}
        onClick={onSelect}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect?.() }
        }}
      >
        <span className="ap-folder-row-glyph" aria-hidden><Folder size={16} strokeWidth={2} /></span>
        <span className="ap-folder-row-lines">
          <span className="ap-folder-row-top">
            <span className="ap-folder-row-name">{folder.name}</span>
            <span className={`ap-folder-row-residency is-${residency}`} title={residency === 'cloud' ? 'Contents may reach cloud models' : 'On device only'}>
              <ResidencyIcon size={12} strokeWidth={2} aria-hidden />
            </span>
          </span>
          <span className="ap-folder-row-sub">
            <span className="ap-folder-row-access t-caps-xs" data-access={folder.access}>{ACCESS_LABEL[folder.access]}</span>
            <span className="ap-folder-row-index t-mono-xs">{indexSummary(folder.index)}</span>
          </span>
          {indexing ? (
            <span className="ap-folder-row-bar">
              <Progress
                type="ticks"
                ticks={24}
                value={Math.round(indexFraction(folder.index) * 100)}
                max={100}
                state="running"
                label={indexProgressLabel(folder.index)}
              />
            </span>
          ) : null}
        </span>
      </div>

      {err ? (
        <div className="ap-folder-row-error" role="status">
          <FolderErrorGlyph glyph={err.glyph} />
          <span className="ap-folder-row-error-msg">{err.message}</span>
          <span className="ap-folder-row-error-actions">
            {err.actions.map((a) => (
              <Button key={a} variant="ghost" size="s" onClick={() => onAction?.(a)}>{FOLDER_ACTION_LABEL[a]}</Button>
            ))}
          </span>
        </div>
      ) : null}
    </li>
  )
}

function FolderErrorGlyph({ glyph }: { glyph: 'missing' | 'denied' | 'offline' }): React.JSX.Element {
  const I = ERROR_GLYPH[glyph]
  return <span className="ap-folder-row-error-glyph" data-glyph={glyph} aria-hidden><I size={14} strokeWidth={2} /></span>
}
