// SXCLAW application shell frame (PRD §8). The five fixed regions — Top Chrome, Rail,
// Stage, Inspector, Spine — placed in a CSS grid so only the Stage changes between
// screens (§8.6). This component owns just the frame: it maps the live window width to
// responsive metrics (§8.2), exposes them as CSS vars + state classes, and drops each
// region's content into its grid slot. Region internals live in their own components.
import { stageMetrics, inspectorMustOverlay } from './layoutModel'

/** Rail widths in px (§8.1): full labels vs the icon strip. */
export const RAIL_WIDTH_EXPANDED = 232
export const RAIL_WIDTH_COLLAPSED = 56

export interface ShellFrameProps {
  /** Top Chrome content (44px band). */
  chrome: React.ReactNode
  /** Rail content (destinations + Recent); hidden in Focus mode. */
  rail: React.ReactNode
  /** Stage content — normally a <Stage>. */
  stage: React.ReactNode
  /** Inspector content; omitted from the layout when `inspectorOpen` is false. */
  inspector?: React.ReactNode
  /** Spine content (28px status band). */
  spine: React.ReactNode
  /** Live window width in CSS px; drives the §8.2 breakpoints. */
  width: number
  /** Collapse the Rail to the 56px icon strip (§4.6). Forced true below 1280. */
  railCollapsed?: boolean
  /** Focus mode hides the Rail entirely (§8.3). */
  focusMode?: boolean
  /** Whether the Inspector occupies the layout (§4.7). */
  inspectorOpen?: boolean
  /** Current Inspector width in px; defaults to the breakpoint default (§8.2). */
  inspectorWidth?: number
  /** Force overlay vs push; defaults to the computed §15.2 decision. */
  inspectorOverlay?: boolean
  className?: string
  id?: string
}
/**
 * The shell grid. Only the Stage moves between screens; Chrome/Rail/Inspector/Spine are
 * fixed regions (§8.6). Width alone decides the responsive metrics, the auto-collapse of
 * the Rail below 1280, and whether the Inspector overlays instead of pushing the Stage.
 */
export function ShellFrame(props: ShellFrameProps): React.JSX.Element {
  const { chrome, rail, stage, inspector, spine, width, className, id } = props
  const focusMode = props.focusMode ?? false
  const metrics = stageMetrics(width)
  const railCollapsed = (props.railCollapsed ?? false) || metrics.railAutoCollapsed
  const inspectorOpen = props.inspectorOpen ?? false
  const inspectorWidth = props.inspectorWidth ?? metrics.inspectorDefaultWidth
  const railWidth = focusMode ? 0 : railCollapsed ? RAIL_WIDTH_COLLAPSED : RAIL_WIDTH_EXPANDED
  const overlay =
    inspectorOpen && (props.inspectorOverlay ?? inspectorMustOverlay(width, railWidth, inspectorWidth))

  const classes = ['ap-shell', focusMode ? 'is-focus' : '', overlay ? 'is-inspector-overlay' : '', className ?? '']
    .filter(Boolean)
    .join(' ')

  const style = {
    '--ap-rail-w': `${railWidth}px`,
    '--ap-inspector-w': `${inspectorWidth}px`,
    '--ap-stage-pad': `${metrics.sidePadding}px`,
    '--ap-stage-top': `${metrics.topPadding}px`,
    '--ap-stage-gutter': `${metrics.gutter}px`,
  } as React.CSSProperties & Record<string, string | number>

  return (
    <div id={id} className={classes} style={style} data-focus={focusMode || undefined}>
      <header className="ap-shell-chrome">{chrome}</header>
      <nav className="ap-shell-rail" aria-hidden={focusMode || undefined}>
        {focusMode ? null : rail}
      </nav>
      <main className="ap-shell-stage">{stage}</main>
      {inspectorOpen ? (
        <aside className="ap-shell-inspector">{inspector}</aside>
      ) : null}
      <footer className="ap-shell-spine">{spine}</footer>
    </div>
  )
}
