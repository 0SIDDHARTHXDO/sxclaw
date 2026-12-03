// Workspace overview row (PRD §11.4 /workspaces). A 52 px row in the overview grid: tint dot, name,
// folder count, default agent, default model, computer scope (glyph + word), running (volt) and
// waiting (amber) counts, and last active. The default-model and computer columns hide under 1280 px
// (§11.4 pt13). Selecting a row opens it in the Inspector. Presentational: the model derives labels.
import { HardDrive, Cloud, MonitorOff, AppWindow, MonitorCheck, type LucideIcon } from 'lucide-react'
import {
  COMPUTER_SCOPE_LABEL, folderCountLabel, formatLastActive, offlineFoldersNote,
  overviewRowAccessibleName, workspaceTintVar, type Workspace, type ComputerScope,
} from './workspacesModel'

const SCOPE_ICON: Record<ComputerScope, LucideIcon> = {
  none: MonitorOff, apps: AppWindow, full: MonitorCheck,
}

export interface WorkspaceOverviewRowProps {
  workspace: Workspace
  nowMs: number
  selected?: boolean
  /** Under 1280 px hide the default-model and computer columns (§11.4 pt13). */
  compact?: boolean
  onSelect?: () => void
  onSwitch?: () => void
  className?: string
}
export function WorkspaceOverviewRow(props: WorkspaceOverviewRowProps): React.JSX.Element {
  const { workspace: ws, nowMs, selected, compact, onSelect, onSwitch, className } = props
  const Scope = SCOPE_ICON[ws.computerScope]
  const offline = offlineFoldersNote(ws)
  const ResidencyIcon = ws.residency === 'hybrid' ? Cloud : HardDrive
  const cls = [
    'ap-wso-row',
    selected ? 'is-selected' : '',
    compact ? 'is-compact' : '',
    className ?? '',
  ].filter(Boolean).join(' ')

  return (
    <div
      role="row"
      className={cls}
      aria-selected={selected ? true : undefined}
      aria-label={overviewRowAccessibleName(ws, nowMs)}
      tabIndex={0}
      onClick={onSelect}
      onDoubleClick={onSwitch}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); onSelect?.() }
      }}
    >
      <span className="ap-wso-name-cell" role="cell">
        <span className="ap-wso-dot" style={{ background: workspaceTintVar(ws.tint) }} aria-hidden>
          {offline ? <span className="ap-wso-offline" aria-hidden /> : null}
        </span>
        <span className="ap-wso-name">{ws.name}</span>
        <span className="ap-wso-residency" aria-hidden><ResidencyIcon size={12} strokeWidth={2} /></span>
      </span>
      <span className="ap-wso-cell ap-wso-folders" role="cell">{folderCountLabel(ws.folderCount)}</span>
      <span className="ap-wso-cell ap-wso-agent" role="cell">{ws.defaultAgent}</span>
      {!compact ? <span className="ap-wso-cell ap-wso-model" role="cell">{ws.defaultModel}</span> : null}
      {!compact ? (
        <span className="ap-wso-cell ap-wso-scope" role="cell">
          <Scope size={14} strokeWidth={2} aria-hidden />
          <span>{COMPUTER_SCOPE_LABEL[ws.computerScope]}</span>
        </span>
      ) : null}
      <span className="ap-wso-cell ap-wso-counts" role="cell">
        {ws.runningCount > 0 ? <span className="ap-ws-count is-running" title={`${ws.runningCount} running`}>{ws.runningCount}</span> : null}
        {ws.waitingCount > 0 ? <span className="ap-ws-count is-waiting" title={`${ws.waitingCount} waiting`}>{ws.waitingCount}</span> : null}
        {ws.runningCount === 0 && ws.waitingCount === 0 ? <span className="ap-wso-idle" aria-hidden>—</span> : null}
      </span>
      <span className="ap-wso-cell ap-wso-active" role="cell">{formatLastActive(ws.lastActiveMs, nowMs)}</span>
    </div>
  )
}
