/**
 * CodeBottomPanel — the bottom dock (PRDIDE §5.2).
 *
 * Phase 6 ships three real tabs: Terminal, Problems, Tasks (task runs carry
 * their output inline — a separate Output tab lands when a second output
 * domain exists, per RULE A). Height resizes by dragging the top edge;
 * Ctrl+` toggles (handled by CodeWorkspaceView).
 */

import { AlertCircle, ChevronDown, ChevronUp, FlaskConical, Hammer, ScrollText, TerminalSquare, Zap } from 'lucide-react'
import type { en } from '../locales/en'
import { useCodeStore } from './code-store'
import { CodeProblemsPanel } from './CodeProblemsPanel'
import { CodeTasksPanel } from './CodeTasksPanel'
import { CodeTestsPanel } from './CodeTestsPanel'
import { CodeBuildPanel } from './CodeBuildPanel'
import { CodeTerminalPanel } from './CodeTerminalPanel'
import { CodeOutputPanel } from './CodeOutputPanel'
import type { BottomTab } from './workspace-profile'

type LocalizedText = Record<keyof typeof en, string>

export function CodeBottomPanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const bottomCollapsed = useCodeStore((state) => state.bottomCollapsed)
  const bottomHeight = useCodeStore((state) => state.bottomHeight)
  const bottomTab = useCodeStore((state) => state.bottomTab)
  const toggleBottom = useCodeStore((state) => state.toggleBottom)
  const setBottomHeight = useCodeStore((state) => state.setBottomHeight)
  const setBottomTab = useCodeStore((state) => state.setBottomTab)
  const profile = useCodeStore((state) => state.profile)

  const onResizeStart = (event: React.PointerEvent<HTMLDivElement>): void => {
    event.preventDefault()
    const startY = event.clientY
    const startHeight = useCodeStore.getState().bottomHeight
    const onMove = (moveEvent: PointerEvent): void => {
      setBottomHeight(startHeight + (startY - moveEvent.clientY))
    }
    const onUp = (): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const allTabs: readonly { id: BottomTab; label: string; icon: typeof TerminalSquare }[] = [
    { id: 'terminal', label: text.codeTerminal, icon: TerminalSquare },
    { id: 'problems', label: text.codeProblems, icon: AlertCircle },
    { id: 'tasks', label: text.codeTasks, icon: Zap },
    { id: 'tests', label: text.codeTests, icon: FlaskConical },
    { id: 'build', label: text.codeBuild, icon: Hammer },
    { id: 'output', label: text.codeOutput, icon: ScrollText }
  ]
  // Only the tools the detected projects can actually use; Terminal/Problems stay.
  const tabs = profile === null ? allTabs : allTabs.filter((tab) => profile.bottom.includes(tab.id))
  const effective = tabs.some((tab) => tab.id === bottomTab) ? bottomTab : 'terminal'

  return (
    <div
      className="code-bottom-panel"
      style={bottomCollapsed ? undefined : { height: bottomHeight }}
      data-collapsed={bottomCollapsed}
    >
      {!bottomCollapsed && (
        <div
          className="code-bottom-resizer"
          role="separator"
          aria-orientation="horizontal"
          aria-label={text.codeResizeBottom}
          onPointerDown={onResizeStart}
        />
      )}
      <div className="code-bottom-header">
        <div className="code-bottom-tabs" role="tablist" aria-label={text.codeBottomTabs}>
          {tabs.map((tab) => {
            const Icon = tab.icon
            const active = effective === tab.id && !bottomCollapsed
            return (
              <button
                key={tab.id}
                className="code-bottom-tab"
                role="tab"
                aria-selected={active}
                data-active={active}
                onClick={() => (effective === tab.id ? toggleBottom() : setBottomTab(tab.id))}
              >
                <Icon size={13} />
                <span>{tab.label}</span>
              </button>
            )
          })}
        </div>
        <button
          className="code-icon-button"
          onClick={toggleBottom}
          title={bottomCollapsed ? text.codeExpandBottom : text.codeCollapseBottom}
          aria-label={bottomCollapsed ? text.codeExpandBottom : text.codeCollapseBottom}
          aria-expanded={!bottomCollapsed}
        >
          {bottomCollapsed ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </div>
      {/* The terminal stays mounted while hidden so scrollback and the live
          process survive a tab switch; only visibility changes. */}
      <div className="code-bottom-body" data-collapsed={bottomCollapsed}>
        <div className="code-bottom-page" data-active={effective === 'terminal'}>
          <CodeTerminalPanel text={text} />
        </div>
        <div className="code-bottom-page" data-active={effective === 'problems'}>
          {effective === 'problems' && <CodeProblemsPanel text={text} />}
        </div>
        <div className="code-bottom-page" data-active={effective === 'tasks'}>
          {effective === 'tasks' && <CodeTasksPanel text={text} />}
        </div>
        <div className="code-bottom-page" data-active={effective === 'tests'}>
          {effective === 'tests' && <CodeTestsPanel text={text} />}
        </div>
        <div className="code-bottom-page" data-active={effective === 'build'}>
          {effective === 'build' && <CodeBuildPanel text={text} />}
        </div>
        <div className="code-bottom-page" data-active={effective === 'output'}>
          {effective === 'output' && <CodeOutputPanel text={text} />}
        </div>
      </div>
    </div>
  )
}