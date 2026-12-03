// App access table (PRD §11.2 point 4 + §13.32). One row per app: the OS icon, the app name, an access
// level dropdown (Not allowed / Ask each time / Allowed during runs), last used (mono, relative), and a
// residency glyph for whether screenshots of this app may reach a cloud model. Password managers, banking
// apps, and the system keychain default to Not allowed and are blacked out of captures — flagged here.
import { Select, Table, type SelectOption, type TableColumn } from '../primitives'
import { ResidencyGlyph } from '../aperture'
import { APP_ACCESS_LABEL, APP_ACCESS_LEVELS, isHiddenFromCaptures, type AppAccessLevel, type AppEntry } from './appAccessModel'
import './computer.css'

export interface AppAccessTableProps {
  apps: readonly AppEntry[]
  onLevelChange?: (id: string, level: AppAccessLevel) => void
  /** Under 1280 px the last-used column is hidden (§11.2 point 13). */
  compact?: boolean
  className?: string
}

const LEVEL_OPTIONS: SelectOption[] = APP_ACCESS_LEVELS.map((l) => ({ value: l, label: APP_ACCESS_LABEL[l] }))

/* @APPEND-APP-ACCESS-TABLE */

export function AppAccessTable({ apps, onLevelChange, compact = false, className }: AppAccessTableProps): React.JSX.Element {
  const nameCell = (a: AppEntry): React.JSX.Element => (
    <span className="ap-computer-app">
      <span className="ap-computer-app-icon" aria-hidden="true">
        {a.iconUrl ? <img src={a.iconUrl} alt="" /> : <span className="ap-computer-app-mono">{a.name.charAt(0)}</span>}
      </span>
      <span className="ap-computer-app-name">{a.name}</span>
      {isHiddenFromCaptures(a.name) ? <span className="ap-computer-app-hidden">Hidden from captures</span> : null}
    </span>
  )

  const levelCell = (a: AppEntry): React.JSX.Element => (
    <Select
      options={LEVEL_OPTIONS}
      value={a.level}
      size="s"
      label={`Access level for ${a.name}`}
      onChange={(v) => onLevelChange?.(a.id, (Array.isArray(v) ? v[0] : v) as AppAccessLevel)}
    />
  )

  const columns: TableColumn<AppEntry>[] = [
    { id: 'name', header: 'App', cell: nameCell, accessor: (a) => a.name, sortable: true },
    { id: 'level', header: 'Access', cell: levelCell, width: 200 },
    ...(compact ? [] : [{ id: 'lastUsed', header: 'Last used', accessor: (a: AppEntry) => a.lastUsed ?? '—', mono: true, width: 140 } as TableColumn<AppEntry>]),
    {
      id: 'residency',
      header: 'Residency',
      cell: (a: AppEntry) => <ResidencyGlyph residency={a.residency} label={`Screenshots: ${a.residency}`} />,
      width: 96,
      align: 'right',
    },
  ]

  return (
    <section className={`ap-computer-appaccess${className ? ` ${className}` : ''}`}>
      <h2 className="ap-computer-section-title">App access</h2>
      <Table columns={columns} rows={[...apps]} getRowId={(a) => a.id} aria-label="App access" className="ap-computer-app-table" />
    </section>
  )
}
