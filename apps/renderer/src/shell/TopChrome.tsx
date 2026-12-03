// Top Chrome (PRD §4.3) — the 44px title bar. Eight zones, left → right: platform inset,
// workspace switcher, breadcrumb, flexible drag space, centred search trigger, agent
// status (the Aperture Core + a status line), Inspector toggle, and window controls. The
// whole bar is an app-region drag surface; every interactive zone opts back out via CSS
// (.ap-chrome-nodrag). Purely presentational — all state and actions arrive as props.
import { Search, ChevronRight, PanelRight, Minus, Square, X, MoreHorizontal } from 'lucide-react'
import { Core } from '../aperture'
import { IconButton, Kbd, Tooltip } from '../primitives'
import {
  type Platform,
  type Crumb,
  type AgentStatusInput,
  platformInsetPx,
  windowControlsMode,
  searchTriggerWidthPx,
  collapseBreadcrumb,
  isCrumbEllipsis,
  agentStatusView,
} from './chromeModel'

export interface TopChromeProps {
  platform?: Platform
  windowWidth?: number
  /** Active workspace name + optional tint dot colour (a CSS colour string). */
  workspaceName: string
  workspaceTint?: string
  onOpenWorkspaceSwitcher?: () => void
  /** Breadcrumb trail (section → item …); collapses to an ellipsis when long. */
  crumbs?: Crumb[]
  onCrumbClick?: (id: string) => void
  onOpenOverflowCrumbs?: () => void
  /** Agent status driving the Core glyph + status line. */
  agent?: AgentStatusInput
  /** Draw the Core's custody ring (SXCLAW holds computer custody). */
  custody?: boolean
  onAgentStatusClick?: () => void
  onOpenSearch?: () => void
  searchShortcut?: string
  inspectorOpen?: boolean
  onToggleInspector?: () => void
  onWindowMinimize?: () => void
  onWindowMaximize?: () => void
  onWindowClose?: () => void
  className?: string
}

const AGENT_IDLE: AgentStatusInput = { state: 'idle' }

export function TopChrome({
  platform = 'win',
  windowWidth = 1440,
  workspaceName,
  workspaceTint,
  onOpenWorkspaceSwitcher,
  crumbs = [],
  onCrumbClick,
  onOpenOverflowCrumbs,
  agent = AGENT_IDLE,
  custody = false,
  onAgentStatusClick,
  onOpenSearch,
  searchShortcut = 'Ctrl+K',
  inspectorOpen = false,
  onToggleInspector,
  onWindowMinimize,
  onWindowMaximize,
  onWindowClose,
  className,
}: TopChromeProps): React.JSX.Element {
  const inset = platformInsetPx(platform)
  const controls = windowControlsMode(platform)
  const searchWidth = searchTriggerWidthPx(windowWidth)
  const status = agentStatusView(agent)
  const trail = collapseBreadcrumb(crumbs)
  const tintStyle = { ['--ap-ws-tint' as string]: workspaceTint ?? 'var(--volt-400)' }

  const rootCls = ['ap-chrome', className ?? ''].filter(Boolean).join(' ')
  return (
    <div className={rootCls} data-platform={platform} role="banner">
      {/* Left inset — traffic lights on mac, plain gutter elsewhere. */}
      <span className="ap-chrome-inset" style={{ width: inset }} aria-hidden="true" />

      {/* Workspace switcher */}
      <button
        type="button"
        className="ap-chrome-ws ap-chrome-nodrag"
        style={tintStyle as React.CSSProperties & Record<string, string>}
        onClick={() => onOpenWorkspaceSwitcher?.()}
      >
        <span className="ap-chrome-ws-tint" aria-hidden="true" />
        <span className="ap-chrome-ws-name">{workspaceName}</span>
      </button>

      {/* Breadcrumb — section → item, collapsing to an ellipsis when long. */}
      {trail.length > 0 && (
        <nav className="ap-chrome-crumbs ap-chrome-nodrag" aria-label="Breadcrumb">
          {trail.map((node, i) => (
            <span className="ap-chrome-crumb-wrap" key={isCrumbEllipsis(node) ? `ell${i}` : node.id}>
              {i > 0 && <ChevronRight className="ap-chrome-crumb-sep" size={13} aria-hidden="true" />}
              {isCrumbEllipsis(node) ? (
                <button
                  type="button"
                  className="ap-chrome-crumb ap-chrome-crumb--ellipsis"
                  aria-label={`${node.hidden.length} more`}
                  onClick={() => onOpenOverflowCrumbs?.()}
                >
                  <MoreHorizontal size={15} aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  className={`ap-chrome-crumb${i === trail.length - 1 ? ' is-current' : ''}`}
                  aria-current={i === trail.length - 1 ? 'page' : undefined}
                  onClick={() => onCrumbClick?.(node.id)}
                >
                  {node.label}
                </button>
              )}
            </span>
          ))}
        </nav>
      )}

      {/* Flexible drag space fills the middle (the bar's app-region drag surface). */}
      <span className="ap-chrome-spring" aria-hidden="true" />

      {/* Centred search trigger */}
      <button
        type="button"
        className="ap-chrome-search ap-chrome-nodrag"
        style={{ width: searchWidth }}
        onClick={() => onOpenSearch?.()}
      >
        <Search className="ap-chrome-search-icon" size={15} aria-hidden="true" />
        <span className="ap-chrome-search-label">Search or run a command</span>
        <Kbd keys={searchShortcut} size="small" platform={platform === 'mac' ? 'mac' : 'other'} />
      </button>

      {/* Agent status — the Aperture Core plus a one-line status string. */}
      <button
        type="button"
        className="ap-chrome-agent ap-chrome-nodrag"
        onClick={() => onAgentStatusClick?.()}
        aria-label={`Agent: ${status.text}`}
      >
        <Core size="m" state={status.coreState} progress={status.progress} custody={custody} />
        <span className="ap-chrome-agent-text" data-state={status.coreState}>{status.text}</span>
      </button>

      {/* Inspector toggle */}
      <span className="ap-chrome-inspector ap-chrome-nodrag">
        <Tooltip label={inspectorOpen ? 'Hide Inspector' : 'Show Inspector'} shortcut="Ctrl+Alt+I" side="bottom">
          <IconButton
            label={inspectorOpen ? 'Hide Inspector' : 'Show Inspector'}
            icon={<PanelRight size={16} aria-hidden="true" />}
            variant="toggle"
            size="m"
            pressed={inspectorOpen}
            onClick={() => onToggleInspector?.()}
          />
        </Tooltip>
      </span>

      {/* Window controls — custom (Linux) draws them; win reserves native-overlay space. */}
      {controls === 'custom' && (
        <span className="ap-chrome-winctl ap-chrome-nodrag" role="group" aria-label="Window controls">
          <button type="button" className="ap-chrome-win ap-chrome-win--min" aria-label="Minimise" onClick={() => onWindowMinimize?.()}>
            <Minus size={15} aria-hidden="true" />
          </button>
          <button type="button" className="ap-chrome-win ap-chrome-win--max" aria-label="Maximise" onClick={() => onWindowMaximize?.()}>
            <Square size={13} aria-hidden="true" />
          </button>
          <button type="button" className="ap-chrome-win ap-chrome-win--close" aria-label="Close" onClick={() => onWindowClose?.()}>
            <X size={15} aria-hidden="true" />
          </button>
        </span>
      )}
      {controls === 'native-overlay' && <span className="ap-chrome-overlay-reserve" aria-hidden="true" />}
    </div>
  )
}


