// Inspector (PRD §4.7) — the right contextual panel. Its tab set follows what is selected
// on the Stage (inspectorModel); the tab bar reuses the 13.17 underline Tabs (sliding volt
// bar, More overflow, roving keys). Heavy tabs (Screenshot, Raw) activate on Enter, not on
// focus. An optional left-edge Splitter resizes the controlled width (300–560, snap points).
// The slide-in/out (T2/T3, §6.6) is applied by the Shell to the grid cell, not here.
import { useMemo } from 'react'
import { X } from 'lucide-react'
import { Tabs, type TabItem, IconButton } from '../primitives'
import { Splitter } from './Splitter'
import {
  type InspectorSelectionKind,
  inspectorTabs,
  resolveActiveTab,
  INSPECTOR_BOUNDS,
} from './inspectorModel'

/** Tabs that load heavy media/JSON — activate on Enter so arrow-scan stays cheap. */
const HEAVY_TABS = new Set(['screenshot', 'raw'])

export interface InspectorProps {
  selectionKind: InspectorSelectionKind
  /** Header title (task objective, file name, model name…). */
  title?: string
  /** Controlled active tab id; resolves to the first tab when absent/invalid (T24). */
  activeTab?: string
  onTabChange?: (id: string) => void
  /** Body renderer per tab id; a labelled placeholder shows when omitted. */
  renderTab?: (tabId: string, kind: InspectorSelectionKind) => React.ReactNode
  onClose?: () => void
  /** Controlled width for the left-edge Splitter (px). */
  width?: number
  onResize?: (width: number) => void
  onResizeCommit?: (width: number) => void
  showSplitter?: boolean
  className?: string
}

/** Fallback header label per selection kind when the caller gives no explicit title. */
const KIND_TITLE: Record<InspectorSelectionKind, string> = {
  nothing: 'Inspector',
  task: 'Task',
  'live-run': 'Live run',
  step: 'Step',
  file: 'File',
  skill: 'Skill',
  model: 'Model',
}

export function Inspector({
  selectionKind,
  title,
  activeTab,
  onTabChange,
  renderTab,
  onClose,
  width,
  onResize,
  onResizeCommit,
  showSplitter = false,
  className,
}: InspectorProps): React.JSX.Element {
  // Map the §4.7 tab table to the primitive's TabItem shape; heavy tabs wait for Enter (T?).
  const tabs = useMemo<TabItem[]>(
    () =>
      inspectorTabs(selectionKind).map((t) => ({
        id: t.id,
        label: t.label,
        activateOnFocus: !HEAVY_TABS.has(t.id),
      })),
    [selectionKind],
  )

  // The tab that survives the selection change (T24) — the controlled value for the bar.
  const active = resolveActiveTab(selectionKind, activeTab)
  const heading = title ?? KIND_TITLE[selectionKind]

  // Keyed wrapper so a tab/selection change remounts the body and retriggers the T24 fade.
  const renderPanel = (tabId: string): React.ReactNode => (
    <div key={`${selectionKind}:${tabId}`} className="ap-inspector-panel">
      {renderTab ? (
        renderTab(tabId, selectionKind)
      ) : (
        <div className="ap-inspector-empty" role="status">
          <span className="ap-inspector-empty-label">
            {tabs.find((t) => t.id === tabId)?.label ?? tabId}
          </span>
        </div>
      )}
    </div>
  )
  const cls = ['ap-inspector', className ?? ''].filter(Boolean).join(' ')
  return (
    <aside className={cls} aria-label="Inspector">
      {showSplitter && onResize ? (
        <Splitter
          value={width ?? INSPECTOR_BOUNDS.min}
          bounds={INSPECTOR_BOUNDS}
          invert
          onChange={onResize}
          ariaLabel="Resize Inspector"
          {...(onResizeCommit ? { onCommit: onResizeCommit } : {})}
        />
      ) : null}
      <header className="ap-inspector-head">
        <h2 className="ap-inspector-title" title={heading}>
          {heading}
        </h2>
        <IconButton
          label="Close Inspector"
          icon={<X size={16} aria-hidden="true" />}
          variant="ghost"
          size="s"
          onClick={() => onClose?.()}
        />
      </header>
      <Tabs
        variant="underline"
        tabs={tabs}
        value={active}
        onChange={(id) => onTabChange?.(id)}
        label="Inspector sections"
        renderPanel={renderPanel}
        className="ap-inspector-tabs"
      />
    </aside>
  )
}
