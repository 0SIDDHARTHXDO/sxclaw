// Mode Switch (PRD §13.7, modes from §9.4). A segmented radiogroup — Ask, Plan, Act,
// Autopilot — with one shared fill that slides between segments (spring.snappy). Below
// 1280 px (or when told to be compact) it collapses to a single chip + chevron that opens a
// menu of the four modes with their one-line definitions. Left/Right move and select;
// Alt+1..4 set the mode from anywhere in the Composer. The Autopilot guard popover (§9.4
// item 7) is owned by the Composer, which can gate onModeChange; this control stays pure.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { MessageSquare, ListChecks, Play, Zap, ChevronDown, type LucideIcon } from 'lucide-react'
import { useReducedMotion } from '../motion/useMotionMode'
import { useDropdownPresence } from '../primitives/menuPopover'
import {
  MODE_ORDER,
  MODE_DEFS,
  availableModes,
  moveMode,
  modeFromAltKey,
  modeShortcutNumber,
  type Mode,
} from './modeModel'

const MODE_GLYPHS: Record<string, LucideIcon> = {
  MessageSquare,
  ListChecks,
  Play,
  Zap,
}

export interface ModeSwitchProps {
  mode: Mode
  onModeChange: (mode: Mode) => void
  /** Read-only workspaces enable only Ask; the rest render disabled with a reason (§13.7). */
  readOnly?: boolean
  /** Collapse to the chip + menu form (below 1280 px or when the HOW row lacks space). */
  compact?: boolean
  /** Segment height: 24 in the HOW row, 28 elsewhere (§13.7). */
  height?: 24 | 28
  /** Tooltip shown on disabled segments (defaults to the read-only reason). */
  disabledReason?: string
  className?: string
}
/* @APPEND-MODESWITCH-1 */

export function ModeSwitch(props: ModeSwitchProps): React.JSX.Element {
  const { mode, onModeChange, readOnly = false, compact = false, height = 24, disabledReason, className } = props
  const enabled = availableModes(readOnly)
  const reason = disabledReason ?? 'This workspace is read-only'

  if (compact) {
    return (
      <CompactModeSwitch
        mode={mode}
        onModeChange={onModeChange}
        enabled={enabled}
        height={height}
        reason={reason}
        {...(className !== undefined ? { className } : {})}
      />
    )
  }

  return (
    <SegmentedModeSwitch
      mode={mode}
      onModeChange={onModeChange}
      enabled={enabled}
      height={height}
      reason={reason}
      {...(className !== undefined ? { className } : {})}
    />
  )
}

interface InnerProps {
  mode: Mode
  onModeChange: (mode: Mode) => void
  enabled: Mode[]
  height: 24 | 28
  reason: string
  className?: string
}

function Glyph({ mode, size = 12 }: { mode: Mode; size?: number }): React.JSX.Element {
  const Icon = MODE_GLYPHS[MODE_DEFS[mode].glyph]
  if (!Icon) return <span aria-hidden="true" />
  return <Icon size={size} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
}
/* @APPEND-MODESWITCH-2 */

function SegmentedModeSwitch(props: InnerProps): React.JSX.Element {
  const { mode, onModeChange, enabled, height, reason, className } = props
  const reduced = useReducedMotion()
  const rootRef = useRef<HTMLDivElement>(null)
  const segRefs = useRef<Map<Mode, HTMLButtonElement>>(new Map())
  const [fill, setFill] = useState<{ left: number; width: number; visible: boolean }>({
    left: 0,
    width: 0,
    visible: false,
  })
  const isReadOnly = enabled.length === 1
  const tabMode = enabled.includes(mode) ? mode : (enabled[0] ?? mode)

  // Slide the single fill element under the active segment (§13.7 Active segment).
  const measureFill = useCallback((): void => {
    const root = rootRef.current
    const el = segRefs.current.get(mode)
    if (!root || !el || !enabled.includes(mode)) {
      setFill((f) => (f.visible ? { ...f, visible: false } : f))
      return
    }
    const r = root.getBoundingClientRect()
    const e = el.getBoundingClientRect()
    setFill({ left: e.left - r.left, width: e.width, visible: true })
  }, [mode, enabled])
  useLayoutEffect(measureFill, [measureFill, height])
  useEffect(() => {
    const root = rootRef.current
    if (!root || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => measureFill())
    ro.observe(root)
    return () => ro.disconnect()
  }, [measureFill])

  const select = useCallback(
    (next: Mode): void => {
      if (!enabled.includes(next)) return
      segRefs.current.get(next)?.focus()
      if (next !== mode) onModeChange(next)
    },
    [enabled, mode, onModeChange],
  )
/* @APPEND-MODESWITCH-3 */

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent): void => {
      const alt = modeFromAltKey(e)
      if (alt) {
        e.preventDefault()
        select(alt)
        return
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault()
        select(moveMode(mode, e.key === 'ArrowRight' ? 1 : -1, isReadOnly))
      }
    },
    [mode, isReadOnly, select],
  )

  const fillStyle: React.CSSProperties = {
    transform: `translateX(${fill.left}px)`,
    width: fill.width,
    opacity: fill.visible ? 1 : 0,
    ...(reduced ? { transition: 'none' } : {}),
  }

  return (
    <div
      ref={rootRef}
      role="radiogroup"
      aria-label="Mode"
      className={`ap-modeswitch ap-modeswitch--h${height}${className ? ` ${className}` : ''}`}
      onKeyDown={onKeyDown}
    >
      <span className="ap-seg-fill" style={fillStyle} aria-hidden="true" />
      {MODE_ORDER.map((m) => {
        const def = MODE_DEFS[m]
        const isEnabled = enabled.includes(m)
        const active = m === mode
        return (
          <button
            key={m}
            ref={(el) => {
              if (el) segRefs.current.set(m, el)
              else segRefs.current.delete(m)
            }}
            type="button"
            role="radio"
            aria-checked={active}
            aria-disabled={!isEnabled}
            tabIndex={m === tabMode ? 0 : -1}
            title={isEnabled ? def.description : reason}
            className={`ap-seg${active ? ' is-active' : ''}${isEnabled ? '' : ' is-disabled'}`}
            onClick={() => select(m)}
          >
            <Glyph mode={m} />
            <span className="ap-seg-label">{def.label}</span>
            {m === 'autopilot' && active ? <span className="ap-seg-dot" aria-hidden="true" /> : null}
          </button>
        )
      })}
    </div>
  )
}
/* @APPEND-MODESWITCH-4 */

function CompactModeSwitch(props: InnerProps): React.JSX.Element {
  const { mode, onModeChange, enabled, height, reason, className } = props
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const itemRefs = useRef<Map<Mode, HTMLButtonElement>>(new Map())
  const menuId = useId()
  const presence = useDropdownPresence(open)
  const def = MODE_DEFS[mode]

  const close = useCallback((focusTrigger: boolean): void => {
    setOpen(false)
    if (focusTrigger) triggerRef.current?.focus()
  }, [])

  const choose = useCallback(
    (m: Mode): void => {
      if (!enabled.includes(m)) return
      if (m !== mode) onModeChange(m)
      close(true)
    },
    [enabled, mode, onModeChange, close],
  )

  // Close on outside pointer / focus loss.
  useEffect(() => {
    if (!open) return
    const onDoc = (e: PointerEvent): void => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onDoc)
    return () => document.removeEventListener('pointerdown', onDoc)
  }, [open])

  // Focus the active item when the menu opens.
  useLayoutEffect(() => {
    if (open) itemRefs.current.get(mode)?.focus()
  }, [open, mode])
/* @APPEND-MODESWITCH-5 */

  const focusRel = useCallback(
    (from: Mode, dir: 1 | -1): void => {
      const order = MODE_ORDER.filter((m) => enabled.includes(m))
      if (order.length === 0) return
      const i = order.indexOf(from)
      const next = order[(Math.max(0, i) + dir + order.length) % order.length]
      if (next) itemRefs.current.get(next)?.focus()
    },
    [enabled],
  )

  const onMenuKeyDown = useCallback(
    (e: React.KeyboardEvent, item: Mode): void => {
      const alt = modeFromAltKey(e)
      if (alt) {
        e.preventDefault()
        choose(alt)
        return
      }
      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault()
          focusRel(item, 1)
          break
        case 'ArrowUp':
          e.preventDefault()
          focusRel(item, -1)
          break
        case 'Escape':
          e.preventDefault()
          close(true)
          break
      }
    },
    [choose, focusRel, close],
  )

  const onTriggerKeyDown = useCallback(
    (e: React.KeyboardEvent): void => {
      const alt = modeFromAltKey(e)
      if (alt) {
        e.preventDefault()
        choose(alt)
        return
      }
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        setOpen(true)
      }
    },
    [choose],
  )
/* @APPEND-MODESWITCH-6 */

  return (
    <div ref={rootRef} className={`ap-modeswitch-compact${className ? ` ${className}` : ''}`}>
      <button
        ref={triggerRef}
        type="button"
        className={`ap-mode-chip ap-mode-chip--h${height}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        title={def.description}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onTriggerKeyDown}
      >
        <Glyph mode={mode} />
        <span className="ap-seg-label">{def.label}</span>
        {mode === 'autopilot' ? <span className="ap-seg-dot" aria-hidden="true" /> : null}
        <ChevronDown size={12} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" className="ap-mode-chevron" />
      </button>
      {presence.present ? (
        <div id={menuId} role="menu" aria-label="Mode" className="ap-mode-menu" data-ap-dropdown-popup="true"
          data-state={presence.phase} style={presence.motionStyle} inert={!open} aria-hidden={!open || undefined}>
          {MODE_ORDER.map((m, index) => {
            const d = MODE_DEFS[m]
            const isEnabled = enabled.includes(m)
            return (
              <button
                key={m}
                ref={(el) => {
                  if (el) itemRefs.current.set(m, el)
                  else itemRefs.current.delete(m)
                }}
                type="button"
                role="menuitemradio"
                aria-checked={m === mode}
                aria-disabled={!isEnabled}
                tabIndex={-1}
                title={isEnabled ? undefined : reason}
                style={{ '--ap-option-index': Math.min(index, 7) } as CSSProperties}
                className={`ap-mode-menuitem${m === mode ? ' is-active' : ''}${isEnabled ? '' : ' is-disabled'}`}
                onClick={() => choose(m)}
                onKeyDown={(e) => onMenuKeyDown(e, m)}
              >
                <span className="ap-mode-menuitem-head">
                  <Glyph mode={m} />
                  <span className="ap-seg-label">{d.label}</span>
                  {m === 'autopilot' ? <span className="ap-seg-dot" aria-hidden="true" /> : null}
                  <span className="ap-mode-shortcut">Alt+{modeShortcutNumber(m)}</span>
                </span>
                <span className="ap-mode-menuitem-desc">{d.description}</span>
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
