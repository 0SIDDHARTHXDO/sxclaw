// Spine (PRD §4.4) — the 28px status ledge along the window's bottom edge. Eight segments,
// left → right: workspace (hidden < 1440), residency + egress, model, computer custody,
// runs, [flex], resources, notifications, version. Reuses the Aperture EgressMeter,
// CustodyGlyph and StateDot so residency/egress/custody read identically to the rest of the
// app. Presentational: counts, bytes, custody state and handlers all arrive as props.
import { Bell } from 'lucide-react'
import {
  EgressMeter,
  CustodyGlyph,
  StateDot,
  custodySpineVisual,
  type Residency,
  type CustodyState,
} from '../aperture'
import { providerMonogram } from '../components/provider-monogram'
import {
  type ModelStatus,
  workspaceSegmentVisible,
  resourceTicks,
  runsSummary,
  modelStatusState,
  formatLatency,
  SPINE_RESOURCE_TICKS,
} from './spineModel'

export interface SpineProps {
  windowWidth?: number
  workspaceName: string
  workspaceTint?: string
  onOpenWorkspaceSwitcher?: () => void
  residency?: Residency
  egressBytes?: number
  onOpenPrivacy?: () => void
  providerLabel?: string
  modelName?: string
  latencyMs?: number
  modelStatus?: ModelStatus
  onOpenModelSelector?: () => void
  custody?: CustodyState
  onOpenComputer?: () => void
  runsRunning?: number
  runsNeedsYou?: number
  onOpenRuns?: () => void
  cpuPercent?: number
  gpuPercent?: number
  memPercent?: number
  onOpenResources?: () => void
  notificationCount?: number
  onOpenNotifications?: () => void
  version: string
  updateAvailable?: boolean
  onOpenUpdate?: () => void
  className?: string
}

/** One labelled resource micro-bar: a caption + SPINE_RESOURCE_TICKS ticks (§4.4). */
function ResourceBar({ label, percent }: { label: string; percent: number }): React.JSX.Element {
  const { filled, amber } = resourceTicks(percent)
  return (
    <span className={`ap-spine-res${amber ? ' is-amber' : ''}`} title={`${label} ${Math.round(percent)}%`}>
      <span className="ap-spine-res-label">{label}</span>
      <span className="ap-spine-res-ticks" aria-hidden="true">
        {Array.from({ length: SPINE_RESOURCE_TICKS }, (_, i) => (
          <i key={i} className={`ap-spine-tick${i < filled ? ' is-on' : ''}`} />
        ))}
      </span>
    </span>
  )
}

export function Spine({
  windowWidth = 1440,
  workspaceName,
  workspaceTint,
  onOpenWorkspaceSwitcher,
  residency = 'local',
  egressBytes = 0,
  onOpenPrivacy,
  providerLabel = '',
  modelName = '',
  latencyMs,
  modelStatus = 'idle',
  onOpenModelSelector,
  custody = 'ready',
  onOpenComputer,
  runsRunning = 0,
  runsNeedsYou = 0,
  onOpenRuns,
  cpuPercent = 0,
  gpuPercent = 0,
  memPercent = 0,
  onOpenResources,
  notificationCount = 0,
  onOpenNotifications,
  version,
  updateAvailable = false,
  onOpenUpdate,
  className,
}: SpineProps): React.JSX.Element {
  const showWorkspace = workspaceSegmentVisible(windowWidth)
  const runs = runsSummary(runsRunning, runsNeedsYou)
  const custodyVisual = custodySpineVisual(custody)
  const tintStyle = { ['--ap-ws-tint' as string]: workspaceTint ?? 'var(--volt-400)' }
  const rootCls = ['ap-spine', className ?? ''].filter(Boolean).join(' ')
  return (
    <div className={rootCls} role="contentinfo">
      {/* 1 — workspace (hidden below 1440) */}
      {showWorkspace && (
        <button type="button" className="ap-spine-seg ap-spine-ws" style={tintStyle as React.CSSProperties & Record<string, string>} onClick={() => onOpenWorkspaceSwitcher?.()}>
          <span className="ap-spine-ws-tint" aria-hidden="true" />
          <span className="ap-spine-ws-name">{workspaceName}</span>
        </button>
      )}

      {/* 2 — residency + egress (reuses the Aperture EgressMeter). */}
      <span className="ap-spine-seg ap-spine-egress">
        <EgressMeter bytes={egressBytes} residency={residency} onClick={() => onOpenPrivacy?.()} />
      </span>

      {/* 3 — active model: provider monogram, short name, p50 latency, reachability dot. */}
      <button type="button" className="ap-spine-seg ap-spine-model" onClick={() => onOpenModelSelector?.()}>
        <span className="ap-spine-provider" aria-hidden="true">{providerMonogram(providerLabel)}</span>
        <span className="ap-spine-model-name">{modelName || 'No model'}</span>
        {typeof latencyMs === 'number' && <span className="ap-spine-latency">{formatLatency(latencyMs)}</span>}
        <StateDot state={modelStatusState(modelStatus)} size={7} />
      </button>

      {/* 4 — computer custody (glyph + state word, tinted by custody). */}
      <button
        type="button"
        className="ap-spine-seg ap-spine-computer"
        style={{ color: custodyVisual.color }}
        onClick={() => onOpenComputer?.()}
      >
        <CustodyGlyph state={custody} size={15} />
        <span className="ap-spine-computer-text">{custodyVisual.text}</span>
      </button>

      {/* 5 — runs summary with coloured counts. */}
      <button type="button" className="ap-spine-seg ap-spine-runs" onClick={() => onOpenRuns?.()} aria-label={runs.text}>
        {runs.running === 0 && runs.needsYou === 0 ? (
          <span className="ap-spine-runs-idle">No runs</span>
        ) : (
          <>
            {runs.running > 0 && (
              <span className="ap-spine-runs-part ap-spine-runs-part--run">
                <b>{runs.running}</b> running
              </span>
            )}
            {runs.needsYou > 0 && (
              <span className="ap-spine-runs-part ap-spine-runs-part--need">
                <b>{runs.needsYou}</b> needs you
              </span>
            )}
          </>
        )}
      </button>

      {/* flex — pushes resources / notifications / version to the right edge. */}
      <span className="ap-spine-spring" aria-hidden="true" />

      {/* 6 — resources: CPU / GPU / MEM micro-bars. */}
      <button type="button" className="ap-spine-seg ap-spine-resources" onClick={() => onOpenResources?.()} aria-label="Resource usage">
        <ResourceBar label="CPU" percent={cpuPercent} />
        <ResourceBar label="GPU" percent={gpuPercent} />
        <ResourceBar label="MEM" percent={memPercent} />
      </button>

      {/* 7 — notifications */}
      <button type="button" className="ap-spine-seg ap-spine-notif" onClick={() => onOpenNotifications?.()} aria-label={`Notifications${notificationCount > 0 ? `: ${notificationCount}` : ''}`}>
        <Bell size={14} aria-hidden="true" />
        {notificationCount > 0 && <span className="ap-spine-notif-count">{notificationCount > 99 ? '99+' : notificationCount}</span>}
      </button>

      {/* 8 — version (mono) with an update dot when one is available. */}
      <button type="button" className="ap-spine-seg ap-spine-version" onClick={() => onOpenUpdate?.()} aria-label={updateAvailable ? `Version ${version}, update available` : `Version ${version}`}>
        <span className="ap-spine-version-text">{version}</span>
        {updateAvailable && <span className="ap-spine-update-dot" aria-hidden="true" />}
      </button>
    </div>
  )
}


