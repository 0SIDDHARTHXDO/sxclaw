/**
 * CodeActivityBar — the IDE's left icon rail.
 *
 * Built-in tools are adaptive per workspace. Enabled extensions add their REAL
 * contributed activity-bar containers here, with icons served securely from the
 * installed package. Every tool (built-in or contributed) can be overridden as
 * always-visible or hidden; pinned containers sort first. A hidden current tool
 * falls back to Explorer rather than an empty sidebar.
 */

import { RuntimeRail, useRuntimePackage } from './WorkspaceTools'
import {
  Bug,
  Files,
  GitBranch,
  Languages,
  LayoutTemplate,
  Package,
  Search,
  Settings,
  SlidersHorizontal,
  Smartphone
} from 'lucide-react'
import type { CodeProjectKind } from '@openassist/shared-contracts'
import { useEffect, useMemo, useRef } from 'react'
import type { en } from '../locales/en'
import { useCodeStore } from './code-store'
import { useCodeSettings } from './code-settings-store'
import { useExtensionsStore } from './extensions-store'
import { useExtensionAsset } from './extension-assets'
import { contributedContainers, type ContributedContainer } from './extension-ui'
import { activityAllowed, supportsVsCodeExtensions, visibleActivityTabs, type ActivityTab } from './workspace-profile'

type LocalizedText = Record<keyof typeof en, string>

function ContainerRailIcon({ container }: { container: ContributedContainer }): React.JSX.Element {
  const source = useExtensionAsset(container.extension.id, container.container.icon)
  if (source !== null) {
    return <img className="code-activity-icon" src={source} width={19} height={19} alt="" draggable={false} data-icon-kind="asset" />
  }
  return <Package size={19} strokeWidth={1.7} aria-hidden="true" />
}

export function CodeActivityBar({ text }: { text: LocalizedText }): React.JSX.Element {
  const sidebarTab = useCodeStore((state) => state.sidebarTab)
  const sidebarCollapsed = useCodeStore((state) => state.sidebarCollapsed)
  const setSidebarTab = useCodeStore((state) => state.setSidebarTab)
  const toggleSidebar = useCodeStore((state) => state.toggleSidebar)
  const profile = useCodeStore((state) => state.profile)
  const toolOverrides = useCodeStore((state) => state.toolOverrides)
  const setToolOverride = useCodeStore((state) => state.setToolOverride)
  const pinnedViewKeys = useCodeStore((state) => state.pinnedViewKeys)
  const extensionsState = useExtensionsStore((state) => state.state)
  const settingsOpen = useCodeSettings((state) => state.panelOpen)
  const toggleSettings = useCodeSettings((state) => state.togglePanel)
  const toolsRef = useRef<HTMLDetailsElement>(null)

  useEffect(() => {
    const close = (event: Event): void => {
      const details = toolsRef.current
      if (details === null || !details.open) return
      if (event instanceof KeyboardEvent) {
        if (event.key === 'Escape') details.open = false
        return
      }
      if (event.target instanceof Node && !details.contains(event.target)) details.open = false
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [])

  const allItems: readonly { id: ActivityTab; label: string; icon: typeof Files }[] = [
    { id: 'explorer', label: text.codeExplorer, icon: Files },
    { id: 'search', label: text.codeSearch, icon: Search },
    { id: 'git', label: text.codeGit, icon: GitBranch },
    { id: 'debug', label: text.codeDebug, icon: Bug },
    { id: 'designer', label: text.codeDesigner, icon: LayoutTemplate },
    { id: 'android', label: text.codeAndroid, icon: Smartphone },
    { id: 'extensions', label: text.codeExtensions, icon: Package },
    { id: 'languages', label: text.codeLanguages, icon: Languages }
  ]
  const items = allItems.filter((item) => activityAllowed(profile, item.id))
  const visible: readonly string[] = visibleActivityTabs(profile, toolOverrides)
  const containers = useMemo(
    () => supportsVsCodeExtensions(profile) ? contributedContainers(extensionsState, pinnedViewKeys) : [],
    [extensionsState, pinnedViewKeys, profile]
  )
  const visibleContainers = containers.filter((container) => (toolOverrides[container.tabId] ?? 'auto') !== 'hide')
  const runtimePackage = useRuntimePackage(sidebarTab)
  const effective = (supportsVsCodeExtensions(profile) && runtimePackage) || visible.includes(sidebarTab) || visibleContainers.some((container) => container.tabId === sidebarTab)
    ? sidebarTab
    : 'explorer'
  const hiddenCount = items.length + containers.length - visible.length - visibleContainers.length
  const kind: CodeProjectKind | null = profile?.primaryKind ?? null

  return (
    <nav className="code-activity-bar" aria-label={text.codeActivityBarLabel} data-workspace-kind={kind ?? 'unknown'}>
      {items.filter((item) => visible.includes(item.id)).map((item) => {
        const Icon = item.icon
        const active = effective === item.id && !sidebarCollapsed
        return (
          <button
            key={item.id}
            className="code-activity-button"
            data-active={active}
            data-tool={item.id}
            title={item.label}
            aria-label={item.label}
            aria-pressed={active}
            onClick={() => (effective === item.id ? toggleSidebar() : setSidebarTab(item.id))}
          >
            <Icon size={19} strokeWidth={1.7} />
          </button>
        )
      })}

      {supportsVsCodeExtensions(profile) && <RuntimeRail />}
      {visibleContainers.map((container) => {
        const active = effective === container.tabId && !sidebarCollapsed
        const label = container.container.title
        return (
          <button
            key={container.tabId}
            className="code-activity-button code-activity-contributed"
            data-active={active}
            data-tool={container.tabId}
            data-container-id={container.container.id}
            data-extension-id={container.extension.id}
            data-pinned={container.pinned}
            title={`${label} — ${container.extension.displayName ?? container.extension.id}`}
            aria-label={label}
            aria-pressed={active}
            onClick={() => (effective === container.tabId ? toggleSidebar() : setSidebarTab(container.tabId))}
          >
            <ContainerRailIcon container={container} />
          </button>
        )
      })}

      <details className="code-tools" ref={toolsRef}>
        <summary
          className="code-activity-button code-activity-button-tools"
          title={text.codeCustomizeTools}
          aria-label={text.codeCustomizeTools}
        >
          <SlidersHorizontal size={17} strokeWidth={1.7} />
          {hiddenCount > 0 && <span className="code-activity-badge" aria-hidden="true">{hiddenCount}</span>}
        </summary>
        <div className="code-tools-popover" role="group" aria-label={text.codeCustomizeTools}>
          <span className="code-section-label">{text.codeToolsAdaptive}</span>
          <p className="code-tools-note">{text.codeToolsAdaptiveNote}</p>
          <ul className="code-tools-list">
            {items.map((item) => {
              const shown = visible.includes(item.id)
              return (
                <li key={item.id}>
                  <label className="code-tools-row">
                    <input
                      type="checkbox"
                      checked={shown}
                      onChange={() => setToolOverride(item.id, shown ? 'hide' : 'show')}
                    />
                    <span>{item.label}</span>
                  </label>
                </li>
              )
            })}
            {containers.map((container) => {
              const shown = (toolOverrides[container.tabId] ?? 'auto') !== 'hide'
              return (
                <li key={container.tabId}>
                  <label className="code-tools-row" data-extension-container={container.container.id}>
                    <input
                      type="checkbox"
                      checked={shown}
                      onChange={() => setToolOverride(container.tabId, shown ? 'hide' : 'show')}
                    />
                    <span>{container.container.title}</span>
                    <em>{container.extension.displayName ?? container.extension.id}</em>
                  </label>
                </li>
              )
            })}
          </ul>
          {containers.length > 0 && <p className="code-tools-footnote">{text.codeToolsExtensionNote}</p>}
          <button
            type="button"
            className="code-text-button code-tools-reset"
            onClick={() => {
              for (const item of items) setToolOverride(item.id, 'auto')
              for (const container of containers) setToolOverride(container.tabId, 'auto')
              if (toolsRef.current !== null) toolsRef.current.open = false
            }}
          >
            {text.codeToolsReset}
          </button>
        </div>
      </details>

      {/* The gear sits at the foot of the rail and opens the settings overlay (§6.12). */}
      <button
        className="code-activity-button code-activity-button-foot"
        data-active={settingsOpen}
        title={text.codeSettingsTitle}
        aria-label={text.codeSettingsTitle}
        aria-pressed={settingsOpen}
        onClick={toggleSettings}
      >
        <Settings size={19} strokeWidth={1.7} />
      </button>
    </nav>
  )
}
