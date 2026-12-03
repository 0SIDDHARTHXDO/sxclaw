// Workspace Selector (PRD §13.9). The Top Chrome trigger — 28 px, tint dot, workspace
// name (label.m, ellipsised at 200 px), chevron — that opens the Workspace Switcher
// (11.4), plus a Spine segment variant whose name (mono.xs) hides below 1440 px (4.4).
// Loading holds the dot shut with rotating aperture arcs; a 6 px amber dot marks offline
// folders. The Switcher itself and the form-dropdown variant live elsewhere; this is the
// trigger only. State/tint/label logic lives in workspaceSelectorModel.
import { ChevronDown } from 'lucide-react'
import {
  MAX_WORKSPACE_NAME_PX,
  workspaceSpineNameVisible,
  workspaceTintVar,
  workspaceTriggerLabel,
  workspaceTriggerVisual,
  type Workspace,
  type WorkspaceTint,
} from './workspaceSelectorModel'

export interface WorkspaceSelectorProps {
  workspace: Workspace
  /** Opens the Workspace Switcher (11.4). */
  onOpen?: () => void
  variant?: 'chrome' | 'spine'
  /** Reflect the pressed look while the Switcher is open (parent-owned). */
  open?: boolean
  loading?: boolean
  /** Spine variant only: container width for the name-visibility rule. */
  spineWidth?: number
  className?: string
}

// The tint dot: a solid tinted disc, or — while loading — three aperture arcs rotating
// over a shut dot (11.4). A 6 px amber dot rides the top-right when folders are offline.
function TintDot({
  tint,
  loading,
  warning,
}: {
  tint: WorkspaceTint
  loading: boolean
  warning: boolean
}): React.JSX.Element {
  return (
    <span className="ap-ws-dot" data-loading={loading ? 'true' : undefined}>
      {loading ? (
        <svg className="ap-ws-shutter" width={8} height={8} viewBox="0 0 8 8" fill="none" aria-hidden="true">
          <path d="M4 0.8 A3.2 3.2 0 0 1 6.77 2.4" stroke={workspaceTintVar(tint)} strokeWidth={1.2} strokeLinecap="round" />
          <path d="M6.77 5.6 A3.2 3.2 0 0 1 4 7.2" stroke={workspaceTintVar(tint)} strokeWidth={1.2} strokeLinecap="round" />
          <path d="M1.23 5.6 A3.2 3.2 0 0 1 1.23 2.4" stroke={workspaceTintVar(tint)} strokeWidth={1.2} strokeLinecap="round" />
        </svg>
      ) : (
        <span className="ap-ws-disc" style={{ backgroundColor: workspaceTintVar(tint) }} />
      )}
      {warning ? <span className="ap-ws-warn" aria-hidden="true" /> : null}
    </span>
  )
}

export function WorkspaceSelector(props: WorkspaceSelectorProps): React.JSX.Element {
  const { workspace, onOpen, variant = 'chrome', open = false, loading = false, spineWidth, className } = props
  const visual = workspaceTriggerVisual({
    open,
    loading,
    ...(workspace.foldersOffline !== undefined ? { foldersOffline: workspace.foldersOffline } : {}),
  })
  const dot = <TintDot tint={workspace.tint} loading={visual.state === 'loading'} warning={visual.warning} />

  if (variant === 'spine') {
    const nameVisible = spineWidth === undefined || workspaceSpineNameVisible(spineWidth)
    return (
      <button
        type="button"
        className={`ap-ws-trigger ap-ws-trigger--spine${className ? ` ${className}` : ''}`}
        data-state={visual.state}
        aria-label={workspaceTriggerLabel(workspace)}
        onClick={onOpen}
      >
        {dot}
        {nameVisible ? <span className="ap-ws-name ap-ws-name--spine">{workspace.name}</span> : null}
      </button>
    )
  }

  return (
    <button
      type="button"
      className={`ap-ws-trigger ap-ws-trigger--chrome${className ? ` ${className}` : ''}`}
      data-state={visual.state}
      aria-haspopup="dialog"
      aria-label={workspaceTriggerLabel(workspace)}
      style={{ maxWidth: MAX_WORKSPACE_NAME_PX }}
      onClick={onOpen}
    >
      {dot}
      <span className="ap-ws-name">{workspace.name}</span>
      <ChevronDown size={12} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" className="ap-ws-chevron" />
    </button>
  )
}

