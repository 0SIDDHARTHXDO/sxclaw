/**
 * ComputerWorkspaceView — this machine's automation surface (§M34).
 *
 * Everything the IDE screenshot mixed into project navigation lives here, grouped
 * by what it actually is: the device and its engine, the tools and skills it can
 * run, and remote/cloud access. Each section renders the EXISTING panel through
 * `PanelContent` — no second implementation, no parallel state machine: the panel
 * components, their IPC, their error cards and their empty states are unchanged.
 *
 * The one thing this view adds is ownership: the engine status pill lives in this
 * header, so the IDE no longer reports whether a computer-use engine is online.
 */

import type { GatewayHealth } from '@openassist/shared-contracts'
import { useEffect, useState } from 'react'
import { Blocks, CalendarClock, Cloud, Monitor, Plug, Radio } from 'lucide-react'
import { engineCopy, HomeStatusCard } from './HomeSettingsPanels'
import type { ComputerTab } from '../store'
import { PanelContent } from './PanelContent'
import { CloudPanel } from './CloudPanel'
import type { en } from '../locales/en'
import { useAutoRefresh } from '../useAutoRefresh'

type LocalizedText = Record<keyof typeof en, string>

const navigationIcons = {
  home: Monitor, skills: Blocks, schedules: CalendarClock,
  adapters: Plug, channels: Radio, cloud: Cloud
} satisfies Record<ComputerTab, typeof Monitor>

export interface ComputerSection {
  readonly id: ComputerTab
  readonly label: string
  /** Group heading this row belongs to; the first row of a group renders it. */
  readonly group: string
}

export function computerSections(text: LocalizedText): readonly ComputerSection[] {
  // This section is for THIS MACHINE'S automation: device, its tools, remote access.
  // The code editor and debugger are IDE surfaces (CODE section / right panel) — they
  // were navigation noise here, and the code/debug panels remain reachable there.
  return [
    { id: 'home', label: text.thisDevice, group: text.automationGroupDevice },
    { id: 'skills', label: text.skills, group: text.automationGroupTools },
    { id: 'schedules', label: text.schedules, group: text.automationGroupTools },
    { id: 'adapters', label: text.adapters, group: text.automationGroupTools },
    { id: 'channels', label: text.reachAnywhere, group: text.automationGroupRemote },
    { id: 'cloud', label: text.cloudComputers, group: text.automationGroupRemote }
  ]
}

export function ComputerWorkspaceView(
  { text, active, onSelect }: { text: LocalizedText; active: ComputerTab; onSelect: (tab: ComputerTab) => void }
): React.JSX.Element {
  const [health, setHealth] = useState<GatewayHealth | null>(null)

  useEffect(() => {
    void window.desktopApi.gateway.health().then((result) => {
      if (result.ok) setHealth(result.data)
    })
    return window.desktopApi.gateway.onEvent((event) => {
      if (event.type === 'health') setHealth(event.health)
    })
  }, [])
  useAutoRefresh(() => {
    void window.desktopApi.gateway.health().then((result) => {
      if (result.ok) setHealth(result.data)
    })
  })

  const sections = computerSections(text)
  const current = (sections.find((section) => section.id === active) ?? sections[0]) as ComputerSection
  let lastGroup = ''

  return (
    <main id="stage-main" tabIndex={-1} className="computer-workspace" aria-label={text.computerWorkspaceTitle}>
      <header className="computer-header">
        <div className="computer-header-copy">
          <h1 className="computer-title">{text.computerWorkspaceTitle}</h1>
          <p className="computer-subtitle">{text.computerWorkspaceSubtitle}</p>
        </div>
        <span className="computer-engine" data-online={health?.state === 'running'}>
          <i aria-hidden="true" />
          {engineCopy(health, text)}
        </span>
      </header>
      <div className="computer-body">
        <nav className="computer-nav" aria-label={text.computerWorkspaceTitle}>
          {sections.map((section) => {
            const Icon = navigationIcons[section.id]
            const heading = section.group !== lastGroup ? section.group : null
            lastGroup = section.group
            return (
              <div key={section.id} className="computer-nav-group">
                {heading !== null && <div className="computer-nav-heading">{heading}</div>}
                <button
                  className="computer-nav-item"
                  aria-current={section.id === current.id ? 'true' : undefined}
                  onClick={() => onSelect(section.id)}
                >
                  <Icon size={16} aria-hidden="true" />
                  <span>{section.label}</span>
                </button>
              </div>
            )
          })}
        </nav>
        <div className="computer-stage" role="region" aria-label={current.label}>
          <details key={current.id} className="computer-guide">
            <summary>{text.computerGuide} · {current.label}</summary>
            <p>{({ home: text.deviceGuide, skills: text.skillsGuide, schedules: text.scheduleGuide,
              adapters: text.adaptersGuide, channels: text.channelsGuide, cloud: text.cloudGuide })[current.id]}</p>
          </details>
          {current.id === 'cloud'
            ? <CloudPanel text={text} />
            : current.id === 'home'
              ? <><h2 className="computer-section-title">{text.thisDevice}</h2><HomeStatusCard text={text} /></>
              : <PanelContent activeTab={current.id} text={text} />}
        </div>
      </div>
    </main>
  )
}

