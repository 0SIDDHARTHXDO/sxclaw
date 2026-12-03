// Computer screen (PRD §11.2). The control room for computer access, assembled top to bottom in a 960 px
// content column: the Custody Header, the Displays arrangement, Access scope, App access, Safety, OS
// permissions, and the Control sessions history. Custody is the single source of truth from the main
// process (§11.2 point 18); this screen is presentational and calls back with the chosen controls.
// Responsive (point 13): under 1280 px the arrangement is 160 px tall and App access drops last-used.
import { CustodyHeader } from './CustodyHeader'
import { DisplayArrangement } from './DisplayArrangement'
import { AccessScopePanel } from './AccessScopePanel'
import { AppAccessTable } from './AppAccessTable'
import { SafetyPanel } from './SafetyPanel'
import { OsPermissionList } from './OsPermissionList'
import { Table, type TableColumn } from '../primitives'
import { arrangementHeight, type DisplayInput } from './displayArrangementModel'
import { type ComputerControl } from './custodyHeaderModel'
import { type AccessScope, type AlwaysAskKey, type SafetyToggleKey } from './safetyModel'
import { type AppAccessLevel, type AppEntry } from './appAccessModel'
import { type LinuxSession, type OsPlatform, type PermissionStatus } from './osPermissionModel'
import {
  formatActionCount,
  formatDisplayList,
  recentControlSessions,
  type ControlSession,
} from './controlSessionModel'
import type { CustodyState } from '../aperture/custodyModel'
import './computer.css'

/** Responsive breakpoint for the §11.2 point 13 rules. */
const COMPACT_MAX_PX = 1280

export interface ComputerScreenProps {
  custody: CustodyState
  workspaceName: string
  /** The controlling task, shown as a header link while a session is live. */
  controllingTask?: { title: string; onOpen?: () => void }
  onControl?: (control: ComputerControl) => void
  displays: readonly DisplayInput[]
  controllableIds?: readonly string[]
  underControlIds?: readonly string[]
  captures?: Readonly<Record<string, string>>
  onToggleControllable?: (id: string, next: boolean) => void
  onIdentify?: (id: string) => void
  scope: AccessScope
  onScopeChange?: (scope: AccessScope) => void
  alwaysAsk: Record<AlwaysAskKey, boolean>
  onAlwaysAskChange?: (key: AlwaysAskKey, next: boolean) => void
  /* @APPEND-COMPUTER-SCREEN-PROPS */
  apps: readonly AppEntry[]
  onAppLevelChange?: (id: string, level: AppAccessLevel) => void
  safetyToggles: Record<SafetyToggleKey, boolean>
  onSafetyToggleChange?: (key: SafetyToggleKey, next: boolean) => void
  actionGapMs: number
  onActionGapChange?: (ms: number) => void
  platform: OsPlatform
  linuxSession?: LinuxSession
  permissionStatuses: Record<string, PermissionStatus>
  onOpenPermissionSettings?: (key: string) => void
  sessions?: readonly ControlSession[]
  onOpenSession?: (session: ControlSession) => void
  /** Content-column width for the responsive rules; defaults to the full 960 px column. */
  width?: number
  className?: string
}

/* @APPEND-COMPUTER-SCREEN */

export function ComputerScreen(props: ComputerScreenProps): React.JSX.Element {
  const { custody, workspaceName, controllingTask, onControl } = props
  const { displays, controllableIds, underControlIds, captures, onToggleControllable, onIdentify } = props
  const { scope, onScopeChange, alwaysAsk, onAlwaysAskChange } = props
  const { apps, onAppLevelChange, safetyToggles, onSafetyToggleChange, actionGapMs, onActionGapChange } = props
  const { platform, linuxSession, permissionStatuses, onOpenPermissionSettings } = props
  const { sessions, onOpenSession, width = 960, className } = props

  const compact = width < COMPACT_MAX_PX
  const rows = recentControlSessions(sessions ?? [])

  const sessionColumns: TableColumn<ControlSession>[] = [
    { id: 'startTime', header: 'Started', accessor: (s) => s.startTime, mono: true, width: 140 },
    { id: 'task', header: 'Task', accessor: (s) => s.taskTitle, sortable: true },
    { id: 'duration', header: 'Duration', accessor: (s) => s.duration, mono: true, align: 'right', width: 110 },
    { id: 'actions', header: 'Actions', cell: (s) => formatActionCount(s.actionCount), accessor: (s) => s.actionCount, mono: true, align: 'right', width: 100 },
    { id: 'displays', header: 'Displays', cell: (s) => formatDisplayList(s.displays), width: 180 },
  ]

  return (
    <div className={`ap-computer${className ? ` ${className}` : ''}`} data-compact={compact ? 'true' : undefined}>
      <div className="ap-computer-column">
        <CustodyHeader
          state={custody}
          workspaceName={workspaceName}
          {...(controllingTask ? { taskTitle: controllingTask.title } : {})}
          {...(onControl ? { onControl } : {})}
          {...(controllingTask?.onOpen ? { onOpenTask: controllingTask.onOpen } : {})}
        />

        <section className="ap-computer-displays-section">
          <h2 className="ap-computer-section-title">Displays</h2>
          <DisplayArrangement
            displays={displays}
            height={arrangementHeight(width)}
            {...(controllableIds ? { controllableIds } : {})}
            {...(underControlIds ? { underControlIds } : {})}
            {...(captures ? { captures } : {})}
            {...(onToggleControllable ? { onToggleControllable } : {})}
            {...(onIdentify ? { onIdentify } : {})}
          />
        </section>
        {/* @APPEND-COMPUTER-SCREEN-BODY */}
        <AccessScopePanel
          workspaceName={workspaceName}
          scope={scope}
          alwaysAsk={alwaysAsk}
          {...(onScopeChange ? { onScopeChange } : {})}
          {...(onAlwaysAskChange ? { onAlwaysAskChange } : {})}
        />

        <AppAccessTable
          apps={apps}
          compact={compact}
          {...(onAppLevelChange ? { onLevelChange: onAppLevelChange } : {})}
        />

        <SafetyPanel
          toggles={safetyToggles}
          actionGapMs={actionGapMs}
          {...(onSafetyToggleChange ? { onToggleChange: onSafetyToggleChange } : {})}
          {...(onActionGapChange ? { onActionGapChange } : {})}
        />

        <OsPermissionList
          platform={platform}
          statuses={permissionStatuses}
          {...(linuxSession ? { linuxSession } : {})}
          {...(onOpenPermissionSettings ? { onOpenSettings: onOpenPermissionSettings } : {})}
        />

        <section className="ap-computer-sessions">
          <h2 className="ap-computer-section-title">Control sessions</h2>
          {rows.length === 0 ? (
            <p className="ap-computer-empty">When SXCLAW controls your computer, each session is recorded here so you can replay it.</p>
          ) : (
            <Table
              columns={sessionColumns}
              rows={[...rows]}
              getRowId={(s) => s.id}
              interactive
              aria-label="Control sessions"
              className="ap-computer-session-table"
              {...(onOpenSession ? { onRowActivate: onOpenSession } : {})}
            />
          )}
        </section>
      </div>
    </div>
  )
}
