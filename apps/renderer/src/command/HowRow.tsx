// HowRow (PRD §9.3 HOW row, §9.4 items 3-5, §13.5). The Composer's third row (40 px):
// the Mode Switch, an Agent chip, the Model Selector (compact, 24 px), and a Computer chip
// whose custody glyph + state word opens the access popover (Ready / Off / Ask me first).
// Right-aligned sit the Scope Meter and the platform launch-key hint. Mode gating for the
// Autopilot guard is done by the parent Composer, which owns onModeChange.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { CustodyGlyph } from '../aperture'
import type { CustodyState } from '../aperture/custodyModel'
import { useDropdownPresence } from '../primitives/menuPopover'
import { ModeSwitch } from './ModeSwitch'
import { ModelSelector } from './ModelSelector'
import { ScopeMeter } from './ScopeMeter'
import type { Mode } from './modeModel'
import type { Model } from './modelSelectorModel'
import type { Estimate } from './estimateModel'
import {
  COMPUTER_ACCESS_OPTIONS,
  computerAccessLabel,
  computerChipWord,
  launchKeyHint,
  type AgentProfile,
  type ComputerAccess,
  type HowSettings,
} from './composerModel'

// The Computer chip's custody glyph maps directly from the access setting (§9.3/§9.4 item 3).
const CUSTODY_FOR_ACCESS: Record<ComputerAccess, CustodyState> = {
  ready: 'ready',
  off: 'off',
  ask: 'permission',
}

export interface HowRowProps {
  how: HowSettings
  models: Model[]
  agents: readonly AgentProfile[]
  estimate?: Estimate | null
  estimating?: boolean
  mac?: boolean
  readOnly?: boolean
  compactMode?: boolean
  workspaceDefaultModelId?: string
  /** Bumped by Ctrl+M (§9.12) to open the Model Selector. */
  modelOpenSignal?: number
  onModeChange: (mode: Mode) => void
  onModelChange: (id: string) => void
  onOpenAgentPicker?: () => void
  onComputerAccessChange: (access: ComputerAccess) => void
  className?: string
}
export function HowRow(props: HowRowProps): React.JSX.Element {
  const {
    how, models, agents, estimate = null, estimating = false, mac = false, readOnly = false,
    compactMode = false, workspaceDefaultModelId, modelOpenSignal = 0, onModeChange, onModelChange, onOpenAgentPicker,
    onComputerAccessChange, className,
  } = props
  const agent = agents.find((a) => a.id === how.agentProfileId) ?? agents[0]
  const [accessOpen, setAccessOpen] = useState(false)
  const accessRef = useRef<HTMLDivElement>(null)
  const accessTriggerRef = useRef<HTMLButtonElement>(null)
  const accessItemRefs = useRef<Map<ComputerAccess, HTMLButtonElement>>(new Map())
  const accessMenuId = useId()
  const accessPresence = useDropdownPresence(accessOpen)

  useEffect(() => {
    if (!accessOpen) return
    const onDoc = (e: PointerEvent): void => {
      if (!accessRef.current?.contains(e.target as Node)) setAccessOpen(false)
    }
    document.addEventListener('pointerdown', onDoc)
    return () => document.removeEventListener('pointerdown', onDoc)
  }, [accessOpen])

  // Focus lands on the checked option when the menu opens; ArrowUp/Down move
  // between the three options and Escape restores the trigger, mirroring the
  // shared menu keyboard contract.
  useLayoutEffect(() => {
    if (accessOpen) accessItemRefs.current.get(how.computerAccess)?.focus()
  }, [accessOpen, how.computerAccess])
  const onAccessKeyDown = useCallback(
    (e: React.KeyboardEvent, item: ComputerAccess): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setAccessOpen(false)
        accessTriggerRef.current?.focus()
        return
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      e.preventDefault()
      const order = COMPUTER_ACCESS_OPTIONS.map((opt) => opt.value)
      const next: ComputerAccess | undefined = order[(order.indexOf(item) + (e.key === 'ArrowDown' ? 1 : -1) + order.length) % order.length]
      if (next === undefined) return
      accessItemRefs.current.get(next)?.focus()
    },
    [],
  )

  const chooseAccess = useCallback(
    (access: ComputerAccess): void => {
      setAccessOpen(false)
      accessTriggerRef.current?.focus()
      if (access !== how.computerAccess) onComputerAccessChange(access)
    },
    [how.computerAccess, onComputerAccessChange],
  )
  return (
    <div className={`ap-how${className ? ` ${className}` : ''}`}>
      <div className="ap-how-controls">
        <ModeSwitch mode={how.mode} onModeChange={onModeChange} readOnly={readOnly} compact={compactMode} height={24} />
        {agent ? (
          <button type="button" className="ap-how-agent" onClick={onOpenAgentPicker} title="Change agent">
            <span className="ap-how-agent-name">{agent.name}</span>
          </button>
        ) : null}
        <ModelSelector
          models={models}
          currentId={how.modelId}
          onSelect={onModelChange}
          estimate={estimate}
          height={24}
          openSignal={modelOpenSignal}
          {...(workspaceDefaultModelId !== undefined ? { workspaceDefaultId: workspaceDefaultModelId } : {})}
        />
        <div ref={accessRef} className="ap-how-computer-wrap">
          <button
            ref={accessTriggerRef}
            type="button"
            className="ap-how-computer"
            data-access={how.computerAccess}
            aria-haspopup="menu"
            aria-expanded={accessOpen}
            aria-controls={accessOpen ? accessMenuId : undefined}
            title="Computer access"
            onClick={() => setAccessOpen((o) => !o)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setAccessOpen(false)
              else if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                setAccessOpen(true)
              }
            }}
          >
            <CustodyGlyph state={CUSTODY_FOR_ACCESS[how.computerAccess]} size={14} />
            <span className="ap-how-computer-word">{computerChipWord(how.computerAccess)}</span>
          </button>
          {accessPresence.present ? (
            <div id={accessMenuId} role="menu" aria-label="Computer access" className="ap-how-access-menu"
              data-ap-dropdown-popup="true" data-state={accessPresence.phase} style={accessPresence.motionStyle}
              inert={!accessOpen} aria-hidden={!accessOpen || undefined}>
              {COMPUTER_ACCESS_OPTIONS.map((opt, index) => (
                <button
                  key={opt.value}
                  ref={(el) => {
                    if (el) accessItemRefs.current.set(opt.value, el)
                    else accessItemRefs.current.delete(opt.value)
                  }}
                  type="button"
                  role="menuitemradio"
                  aria-checked={opt.value === how.computerAccess}
                  tabIndex={-1}
                  style={{ '--ap-option-index': Math.min(index, 7) } as CSSProperties}
                  className={`ap-how-access-item${opt.value === how.computerAccess ? ' is-active' : ''}`}
                  onClick={() => chooseAccess(opt.value)}
                  onKeyDown={(e) => onAccessKeyDown(e, opt.value)}
                >
                  <CustodyGlyph state={CUSTODY_FOR_ACCESS[opt.value]} size={14} />
                  <span>{computerAccessLabel(opt.value)}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      <div className="ap-how-meta">
        <ScopeMeter estimate={estimate} estimating={estimating} compact={compactMode} />
        <span className="ap-how-keyhint">{launchKeyHint(mac)}</span>
      </div>
    </div>
  )
}
/* @APPEND-HOWROW-2 */
