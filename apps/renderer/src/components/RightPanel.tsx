import type { GatewayHealth } from '@openassist/shared-contracts'
import { BrainCircuit, ChevronLeft, ChevronRight, Home, Info, ListChecks, Settings2, UserRound, WandSparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { en } from '../locales/en'
import { useShellStore, type RightTab } from '../store'
import { engineCopy } from './HomeSettingsPanels'
import { PanelContent } from './PanelContent'

type LocalizedText = Record<keyof typeof en, string>

interface RightPanelProps {
  text: LocalizedText
}

/**
 * Conversation context only (Milestone 34).
 *
 * Device/engine, channels, schedules, skills, adapters, language servers, the debugger
 * and cloud pairing are `Computer` workspace sections now; twelve icon tabs in a
 * 360 px panel mixed five unrelated concepts and duplicated that workspace.
 */
const tabs: Array<{ id: RightTab; icon: typeof Home }> = [
  { id: 'runs', icon: ListChecks },
  { id: 'memory', icon: BrainCircuit },
  { id: 'tutorial', icon: WandSparkles },
  { id: 'profile', icon: UserRound },
  { id: 'settings', icon: Settings2 },
  { id: 'settingsAbout', icon: Info }
]


export function RightPanel({ text }: RightPanelProps): React.JSX.Element {
  const activeTab = useShellStore((state) => state.rightTab)
  const setTab = useShellStore((state) => state.setRightTab)
  const collapsed = useShellStore((state) => state.rightPanelCollapsed)
  const toggle = useShellStore((state) => state.toggleRightPanel)
  const width = useShellStore((state) => state.rightPanelWidth)
  // A persisted tab may name a section that moved to the Computer workspace. Repair
  // it on mount instead of showing a panel with no selected tab.
  useEffect(() => {
    if (!tabs.some((tab) => tab.id === activeTab)) setTab(tabs[0]?.id ?? 'runs')
  }, [activeTab, setTab])
  const settingsPage = ['settings', 'settingsAbout', 'profile'].includes(activeTab)
  const panelWidth = settingsPage ? Math.max(width, 460) : width
  const setWidth = useShellStore((state) => state.setRightPanelWidth)
  const dragStart = useRef<{ x: number; width: number } | null>(null)
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  const [health, setHealth] = useState<GatewayHealth | null>(null)

  useEffect(() => {
    void window.desktopApi.gateway.health().then((result) => {
      if (result.ok) setHealth(result.data)
    })
    return window.desktopApi.gateway.onEvent((event) => {
      if (event.type === 'health') setHealth(event.health)
    })
  }, [])

  const beginResize = (event: React.PointerEvent<HTMLDivElement>): void => {
    dragStart.current = { x: event.clientX, width: panelWidth }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const resize = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (!dragStart.current) return
    setWidth(dragStart.current.width + dragStart.current.x - event.clientX)
  }

  // Keyboard resize (Constitution law 12: keyboard reaches all). The panel sits
  // on the right, so ArrowLeft widens it and ArrowRight narrows it, in 16px steps.
  const resizeByKey = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const step = event.shiftKey ? 32 : 16
    if (event.key === 'ArrowLeft') { event.preventDefault(); setWidth(width + step) }
    else if (event.key === 'ArrowRight') { event.preventDefault(); setWidth(width - step) }
    else if (event.key === 'Home') { event.preventDefault(); setWidth(520) }
    else if (event.key === 'End') { event.preventDefault(); setWidth(320) }
  }

  // Roving arrow-key navigation across the tab strip (WAI-ARIA tabs pattern the
  // role="tab"/"tablist" markup promises): Left/Up and Right/Down move (wrapping),
  // Home/End jump to the ends. Panels swap cheaply, so activation follows focus.
  const onTabKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const index = tabs.findIndex((tab) => tab.id === activeTab)
    if (index === -1) return
    let next = index
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % tabs.length
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index - 1 + tabs.length) % tabs.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = tabs.length - 1
    else return
    event.preventDefault()
    const target = tabs[next]
    if (target === undefined) return
    setTab(target.id)
    tabRefs.current[next]?.focus()
  }

  // The panel width drives BOTH the grid column (.app-shell's --panel-col reads
  // var(--panel-width) at the ROOT) and the aside's own width. The inline var on
  // the aside alone made the grid column resolve to its 380px fallback while the
  // element rendered wider — the panel then extended past the window and the
  // Settings content was cut at the screen edge. Mirror the width at the root.
  useEffect(() => {
    document.documentElement.style.setProperty('--panel-width', `min(${panelWidth}px, 56vw)`)
    return () => { document.documentElement.style.removeProperty('--panel-width') }
  }, [panelWidth])

  return (
    <aside className="right-panel" aria-label={text.detailsLandmark} data-collapsed={collapsed} tabIndex={-1} style={{ '--panel-width': `min(${panelWidth}px, 56vw)` } as React.CSSProperties}>
      {!collapsed && <div className="resize-handle" role="separator" aria-orientation="vertical" aria-label={text.rightResizeHandle} aria-valuemin={320} aria-valuemax={520} aria-valuenow={width} tabIndex={0} onPointerDown={beginResize} onPointerMove={resize} onPointerUp={() => { dragStart.current = null }} onKeyDown={resizeByKey} />}
      <button className="panel-toggle" onClick={toggle} aria-keyshortcuts="Control+J" aria-label={collapsed ? text.rightPanelOpenDetails : text.rightPanelCollapseDetails} title={`${collapsed ? text.rightPanelOpenDetails : text.rightPanelCollapseDetails} (Ctrl+J)`}>{collapsed ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}</button>
      {!collapsed && <>
        {/* The header names the PANEL, not the machine: device and engine state are the
            Computer workspace's job now, and repeating them here made the agent panel
            look like an automation dashboard. */}
        <header className="panel-header"><div><small>{text.detailsLandmark}</small><strong>{text[activeTab]}</strong></div></header>
        <div className="panel-tabs" role="tablist" aria-label={text.panelTabsLabel} onKeyDown={onTabKeyDown}>
          {tabs.map(({ id, icon: Icon }, index) => <button key={id} ref={(el) => { tabRefs.current[index] = el }} role="tab" aria-selected={activeTab === id} tabIndex={activeTab === id ? 0 : -1} data-active={activeTab === id} onClick={() => setTab(id)} title={text[id]}><Icon size={16} /><span>{text[id]}</span></button>)}
        </div>
        <div key={activeTab} className="panel-content" role="tabpanel" aria-label={text[activeTab]}>
          <PanelContent activeTab={activeTab} text={text} />
        </div>
      </>}
    </aside>
  )
}
