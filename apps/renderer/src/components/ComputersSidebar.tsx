import type { GatewayHealth } from '@openassist/shared-contracts'
import { ChevronRight, Cloud, Laptop, Radio, Search, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { en } from '../locales/en'
import { useAutoRefresh } from '../useAutoRefresh'
import { useCommandMenu } from './command-menu-store'
import { engineCopy } from './HomeSettingsPanels'
import { useShellStore } from '../store'
import type { RightTab } from '../store'

type LocalizedText = Record<keyof typeof en, string>

interface ComputersSidebarProps {
  text: LocalizedText
}

export function ComputersSidebar({ text }: ComputersSidebarProps): React.JSX.Element {
  const setPrimarySection = useShellStore((state) => state.setPrimarySection)
  const setRightTab = useShellStore((state) => state.setRightTab)
  const rightTab = useShellStore((state) => state.rightTab)
  const primarySection = useShellStore((state) => state.primarySection)
  const openCommandMenu = useCommandMenu((state) => state.openMenu)
  const [health, setHealth] = useState<GatewayHealth | null>(null)

  // The sidebar buttons navigate the right panel; mark the one whose tab is
  // actually showing as aria-current so the "current" state is truthful (it was
  // hardcoded on the device card before). Mirrors IconRail's section nav. The
  // right panel is hidden in the CODE section, so nothing is current there.
  const currentTab = (tab: RightTab): 'true' | undefined =>
    primarySection !== 'code' && rightTab === tab ? 'true' : undefined

  useEffect(() => {
    void window.desktopApi.gateway.health().then((result) => {
      if (result.ok) setHealth(result.data)
    })
    return window.desktopApi.gateway.onEvent((event) => {
      if (event.type === 'health') setHealth(event.health)
    })
  }, [])

  // Silent 5s resync in case a health event was missed while backgrounded.
  // Never reloads — just re-reads the current snapshot.
  useAutoRefresh(() => {
    void window.desktopApi.gateway.health().then((result) => {
      if (result.ok) setHealth(result.data)
    })
  })

  return (
    <aside className="computers-sidebar" aria-label={text.computersLandmark} tabIndex={-1}>
      <button
        className="new-chat-button"
        aria-keyshortcuts="Control+N"
        onClick={() => {
          setPrimarySection('agent')
          window.dispatchEvent(new Event('openassist:new-chat'))
        }}
      >
        <Sparkles size={17} />{text.newChat}
      </button>
      {/* Command entry (PRD §P5 / shell §509): a search-field-styled BUTTON that
          opens the Command Line for mouse users and discoverability — the ⌘K menu
          was previously reachable by keyboard only. Gated to non-CODE because the
          shell CommandMenu only mounts outside CODE (CODE owns Ctrl+Shift+P), so
          the button never lands on nothing (RULE B). Keycap is a literal machine
          string (§20 law 9); only the label is localized. */}
      {primarySection !== 'code' && (
        <button
          className="command-entry"
          aria-keyshortcuts="Control+K"
          onClick={() => openCommandMenu()}
        >
          <Search size={15} />
          <span>{text.commandEntryLabel}</span>
          <kbd className="code-palette-kbd">Ctrl+K</kbd>
        </button>
      )}
      <div className="sidebar-section">
        <div className="section-label">{text.localComputer}</div>
        <button className="computer-card" aria-current={currentTab('home')} data-online={health?.state === 'running'} onClick={() => setRightTab('home')}>
          <span className="computer-icon"><Laptop size={19} /></span>
          <span className="computer-copy">
            <strong>{text.thisDevice}</strong>
            <small><i />{engineCopy(health, text)}</small>
          </span>
          <ChevronRight size={16} />
        </button>
        <button className="sidebar-link" aria-current={currentTab('channels')} onClick={() => setRightTab('channels')}>
          <Radio size={17} /><span>{text.reachAnywhere}</span><ChevronRight size={15} />
        </button>
        <button className="sidebar-link" aria-current={currentTab('skills')} onClick={() => setRightTab('skills')}>
          <Sparkles size={17} /><span>{text.skills}</span><ChevronRight size={15} />
        </button>
      </div>
      <div className="sidebar-section cloud-section">
        <div className="section-label">{text.cloudComputers}</div>
        <div className="coming-soon"><Cloud size={18} /><span>{text.comingSoon}</span></div>
      </div>
      <div className="local-first-note"><span>{text.sidebarPrivateTitle}</span><small>{text.sidebarPrivateHint}</small></div>
    </aside>
  )
}
