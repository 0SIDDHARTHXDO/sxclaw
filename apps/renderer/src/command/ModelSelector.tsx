// Model Selector (PRD §13.8). A trigger chip (provider glyph, short name, residency
// glyph, a status dot only when not connected, chevron) that opens a 400 px popover:
// a search field, the five filter chips, and grouped 44 px options (provider glyph,
// name, context window in mono, a 2 px residency stripe, a 6-tick speed bar, a placement
// word for local models, a status dot, and a check on the current model). Unsuitable
// models dim to 60 % with a reason on the second line but stay selectable. Footer holds
// Manage models and Add endpoint. All list/suitability/aria logic is in
// modelSelectorModel; this file is the view and its keyboard/popover interaction.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Cpu, Search, Server } from 'lucide-react'
import { ResidencyGlyph, StateDot } from '../aperture'
import { useDropdownPresence } from '../primitives/menuPopover'
import type { Estimate } from './estimateModel'
import {
  MODEL_FILTERS,
  SPEED_TICK_COUNT,
  contextWindowLabel,
  groupModels,
  modelMatchesFilter,
  modelMatchesSearch,
  modelOptionAriaLabel,
  modelStatusDotState,
  modelSuitability,
  placementWord,
  speedTickCount,
  type Model,
  type ModelFilterId,
  type ModelProvider,
} from './modelSelectorModel'

export interface ModelSelectorProps {
  models: Model[]
  currentId: string
  onSelect: (id: string) => void
  /** The current estimate drives the Recommended group and per-option suitability. */
  estimate?: Estimate | null
  workspaceDefaultId?: string
  /** Chip height: 24 in the HOW row, 28 elsewhere (§13.8). */
  height?: 24 | 28
  /** Bumping this counter opens the popover (§9.12 Ctrl+M); 0 leaves it closed. */
  openSignal?: number
  className?: string
}

const PROVIDER_MARK: Record<Exclude<ModelProvider, 'local' | 'custom'>, string> = {
  openai: 'O',
  anthropic: 'A',
  google: 'G',
  meta: 'M',
  mistral: 'Mi',
}

// Provider glyph (14 px): a Cpu mark for local models, a Server mark for endpoints, and
// a tinted monogram tile for cloud providers (no brand logos).
function ProviderGlyph({ model, size = 14 }: { model: Model; size?: number }): React.JSX.Element {
  if (model.provider === 'local') {
    return <Cpu size={size} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" className="ap-model-glyph" />
  }
  if (model.provider === 'custom') {
    return <Server size={size} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" className="ap-model-glyph" />
  }
  return (
    <span
      className="ap-model-monogram"
      data-provider={model.provider}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {PROVIDER_MARK[model.provider]}
    </span>
  )
}

// The 6-tick speed bar (§13.20 tick bar semantics, 6 ticks here).
function SpeedBar({ tokensPerSecond }: { tokensPerSecond: number }): React.JSX.Element {
  const lit = speedTickCount(tokensPerSecond)
  return (
    <span className="ap-model-speed" aria-hidden="true">
      {Array.from({ length: SPEED_TICK_COUNT }, (_, i) => (
        <span key={i} className={`ap-model-speedtick${i < lit ? ' is-lit' : ''}`} />
      ))}
    </span>
  )
}

// A status dot shown only when the model is not connected.
function OptionStatusDot({ model }: { model: Model }): React.JSX.Element | null {
  const state = modelStatusDotState(model.status)
  return state ? <StateDot state={state} size={6} /> : null
}

interface ModelOptionProps {
  model: Model
  current: boolean
  estimate: Estimate | null | undefined
  /** Flat position in the visible order, driving the entrance stagger. */
  step: number
  optionRef: (el: HTMLButtonElement | null) => void
  onChoose: (id: string) => void
}
function ModelOption({ model, current, estimate, step, optionRef, onChoose }: ModelOptionProps): React.JSX.Element {
  const suit = modelSuitability(model, estimate)
  return (
    <button
      ref={optionRef}
      type="button"
      role="option"
      aria-selected={current}
      aria-label={modelOptionAriaLabel(model, { current, suitability: suit })}
      tabIndex={-1}
      data-residency={model.residency}
      style={{ '--ap-option-index': Math.min(step, 7) } as React.CSSProperties}
      className={`ap-model-option${current ? ' is-current' : ''}${suit.suitable ? '' : ' is-unsuitable'}`}
      onClick={() => onChoose(model.id)}
    >
      <span className="ap-model-stripe" aria-hidden="true" />
      <span className="ap-model-opt-main">
        <ProviderGlyph model={model} />
        <span className="ap-model-opt-name">{model.name}</span>
        <span className="ap-model-opt-ctx">{contextWindowLabel(model.contextWindow)}</span>
        <SpeedBar tokensPerSecond={model.tokensPerSecond} />
        {model.placement ? <span className="ap-model-opt-place">{placementWord(model.placement)}</span> : null}
        <OptionStatusDot model={model} />
        {current ? (
          <Check size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" className="ap-model-check" />
        ) : null}
      </span>
      <span className="ap-model-opt-sub">
        {suit.suitable ? (
          <>
            <ResidencyGlyph residency={model.residency} size={12} />
            <span className="ap-model-opt-res">{model.providerLabel}</span>
          </>
        ) : (
          <span className="ap-model-opt-reason">{suit.reason}</span>
        )}
      </span>
    </button>
  )
}

export function ModelSelector(props: ModelSelectorProps): React.JSX.Element {
  const { models, currentId, onSelect, estimate = null, workspaceDefaultId, height = 24, openSignal = 0, className } = props
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<ModelFilterId>('all')
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const optionRefs = useRef<Map<string, HTMLButtonElement>>(new Map())
  const listId = useId()
  const presence = useDropdownPresence(open)

  const current = models.find((m) => m.id === currentId) ?? models[0]
  const filtered = models.filter((m) => modelMatchesFilter(m, filter) && modelMatchesSearch(m, query))
  const groups = groupModels(filtered, {
    estimate,
    ...(workspaceDefaultId !== undefined ? { workspaceDefaultId } : {}),
  })
  const order = groups.flatMap((g) => g.models.map((m) => m.id))

  const close = useCallback((focusTrigger: boolean): void => {
    setOpen(false)
    if (focusTrigger) triggerRef.current?.focus()
  }, [])
  const choose = useCallback(
    (id: string): void => {
      onSelect(id)
      close(true)
    },
    [onSelect, close],
  )

  useLayoutEffect(() => {
    if (open) searchRef.current?.focus()
  }, [open])
  // Ctrl+M (§9.12) drives the popover open from the Command Center via a counter.
  useEffect(() => {
    if (openSignal > 0) setOpen(true)
  }, [openSignal])
  useEffect(() => {
    if (!open) return
    const onDoc = (e: PointerEvent): void => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onDoc)
    return () => document.removeEventListener('pointerdown', onDoc)
  }, [open])

  const focusOptionAt = useCallback(
    (index: number): void => {
      if (order.length === 0) return
      const id = order[(index + order.length) % order.length]
      if (id) optionRefs.current.get(id)?.focus()
    },
    [order],
  )

  // Popover keyboard model: Escape closes (returns focus to the trigger); Arrow keys move
  // roving focus through the flattened option order, wrapping, and stepping in from the
  // search field on the first ArrowDown/Up. Enter is the option button's own activation.
  const onPopoverKeyDown = useCallback(
    (e: React.KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close(true)
        return
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const active = document.activeElement
        const idx = order.findIndex((id) => optionRefs.current.get(id) === active)
        const step = e.key === 'ArrowDown' ? 1 : -1
        if (idx === -1) focusOptionAt(step === 1 ? 0 : -1)
        else focusOptionAt(idx + step)
      }
    },
    [order, close, focusOptionAt],
  )

  const triggerDot = current ? modelStatusDotState(current.status) : null

  return (
    <div ref={rootRef} className={`ap-modelselect${className ? ` ${className}` : ''}`}>
      <button
        ref={triggerRef}
        type="button"
        className={`ap-model-chip ap-model-chip--h${height}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={current ? current.name : 'Select a model'}
        onClick={() => setOpen((o) => !o)}
      >
        {current ? <ProviderGlyph model={current} /> : null}
        <span className="ap-model-chip-name">{current ? current.name : 'Model'}</span>
        {current ? <ResidencyGlyph residency={current.residency} size={12} /> : null}
        {triggerDot ? <StateDot state={triggerDot} size={6} /> : null}
        <ChevronDown size={12} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" className="ap-model-chevron" />
      </button>
      {presence.present ? (
        <div className="ap-model-popover" data-ap-dropdown-popup="true" data-state={presence.phase}
          style={presence.motionStyle} onKeyDown={onPopoverKeyDown} inert={!open} aria-hidden={!open || undefined}>
          <div className="ap-model-search">
            <Search size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" className="ap-model-search-icon" />
            <input
              ref={searchRef}
              type="text"
              role="combobox"
              aria-expanded={open}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-label="Search models"
              placeholder="Search models"
              className="ap-model-search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="ap-model-filters" role="group" aria-label="Filter models">
            {MODEL_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={filter === f.id}
                className={`ap-model-filter${filter === f.id ? ' is-active' : ''}`}
                onClick={() => setFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div id={listId} role="listbox" aria-label="Models" className="ap-model-list">
            {order.length === 0 ? (
              <div className="ap-model-empty">No models match</div>
            ) : (
              groups.map((g) => (
                <div key={g.id} role="group" aria-label={g.title} className="ap-model-group">
                  <div className="ap-model-group-title">{g.title}</div>
                  {g.models.map((m) => (
                    <ModelOption
                      key={m.id}
                      model={m}
                      current={m.id === currentId}
                      estimate={estimate}
                      step={order.indexOf(m.id)}
                      optionRef={(el) => {
                        if (el) optionRefs.current.set(m.id, el)
                        else optionRefs.current.delete(m.id)
                      }}
                      onChoose={choose}
                    />
                  ))}
                </div>
              ))
            )}
          </div>
          <div className="ap-model-footer">
            <button type="button" className="ap-model-footer-btn">
              Manage models
              <span className="ap-model-footer-key">Ctrl+9</span>
            </button>
            <button type="button" className="ap-model-footer-btn">
              Add endpoint
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}



