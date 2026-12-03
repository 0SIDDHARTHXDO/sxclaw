// OS permissions list (PRD §11.2 point 6). One 52 px row per permission with a status glyph (seal tick,
// amber dot, or red cross), the permission name and an optional note, and one action (Open settings)
// unless already granted. The per-platform list and status→glyph mapping live in osPermissionModel; this
// is the presentational surface. The granted cross-fade (amber dot → seal tick, §11.2 flow) is CSS.
import { Button } from '../primitives'
import {
  osPermissions,
  permissionGlyph,
  permissionRowAction,
  PERMISSION_STATUS_LABEL,
  type LinuxSession,
  type OsPlatform,
  type PermissionGlyph,
  type PermissionStatus,
} from './osPermissionModel'
import './computer.css'

export interface OsPermissionListProps {
  platform: OsPlatform
  linuxSession?: LinuxSession
  /** Live status per permission key; missing keys are treated as pending. */
  statuses: Record<string, PermissionStatus>
  onOpenSettings?: (key: string) => void
  className?: string
}

/** The small status glyph at the left of each row. */
function StatusGlyph({ glyph }: { glyph: PermissionGlyph }): React.JSX.Element {
  return (
    <span className="ap-computer-perm-glyph" data-glyph={glyph} aria-hidden="true">
      {glyph === 'seal-tick' ? (
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M4 8.3 6.7 11 12 4.8" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : glyph === 'red-cross' ? (
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M4.5 4.5 11.5 11.5 M11.5 4.5 4.5 11.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
        </svg>
      ) : (
        <span className="ap-computer-perm-dot" />
      )}
    </span>
  )
}

/* @APPEND-OS-PERMISSION-LIST */

export function OsPermissionList({ platform, linuxSession, statuses, onOpenSettings, className }: OsPermissionListProps): React.JSX.Element {
  const perms = osPermissions(platform, linuxSession)
  return (
    <section className={`ap-computer-perms${className ? ` ${className}` : ''}`}>
      <h2 className="ap-computer-section-title">Operating system permissions</h2>
      <ul className="ap-computer-perm-list">
        {perms.map((p) => {
          const status = statuses[p.key] ?? 'pending'
          const action = permissionRowAction(status)
          return (
            <li key={p.key} className="ap-computer-perm-row" data-status={status}>
              <StatusGlyph glyph={permissionGlyph(status)} />
              <div className="ap-computer-perm-text">
                <span className="ap-computer-perm-label">{p.label}</span>
                {p.note ? <span className="ap-computer-perm-note">{p.note}</span> : null}
              </div>
              {action ? (
                <Button variant="secondary" size="s" onClick={() => onOpenSettings?.(p.key)}>
                  {action}
                </Button>
              ) : (
                <span className="ap-computer-perm-status">{PERMISSION_STATUS_LABEL[status]}</span>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
